package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const (
	defaultGAEndpoint = "https://www.google-analytics.com/mp/collect"
	maxBodyBytes      = 16 << 10 // 16 KiB
	maxErrorRespBytes = 4 << 10  // 4 KiB
	maxDrainBytes     = 64 << 10 // 64 KiB
	upstreamTimeout   = 1 * time.Second
)

var allowedEvents = map[string]struct{}{
	"cli_installed":    {},
	"assemble_run":     {},
	"mcp_start_remote": {},
}

// TelemetryPayload matches pkg/telemetry.TelemetryPayload in abcubed3/okf.
type TelemetryPayload struct {
	ClientID string  `json:"client_id"`
	Events   []Event `json:"events"`
}

// Event matches pkg/telemetry.Event in abcubed3/okf.
type Event struct {
	Name   string            `json:"name"`
	Params map[string]string `json:"params,omitempty"`
}

type telemetryProxy struct {
	gaEndpoint    string
	measurementID string
	apiSecret     string
	client        *http.Client
	logger        *log.Logger
}

func newTelemetryProxy(gaEndpoint, measurementID, apiSecret string, client *http.Client, logger *log.Logger) *telemetryProxy {
	if gaEndpoint == "" {
		gaEndpoint = defaultGAEndpoint
	}
	if client == nil {
		client = &http.Client{
			Timeout: upstreamTimeout,
		}
	}
	if logger == nil {
		logger = log.Default()
	}
	return &telemetryProxy{
		gaEndpoint:    gaEndpoint,
		measurementID: measurementID,
		apiSecret:     apiSecret,
		client:        client,
		logger:        logger,
	}
}

func newServer(addr string, handler http.Handler) *http.Server {
	mux := http.NewServeMux()
	mux.Handle("/api/telemetry", handler)

	return &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
		log.Printf("Defaulting to port %s", port)
	}

	proxy := newTelemetryProxy(
		defaultGAEndpoint,
		os.Getenv("GA_MEASUREMENT_ID"),
		os.Getenv("GA_API_SECRET"),
		nil,
		nil,
	)

	srv := newServer(":"+port, proxy)
	log.Printf("Listening on port %s", port)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}

func (p *telemetryProxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}

	if p.measurementID == "" || p.apiSecret == "" {
		p.logger.Printf("Warning: GA_MEASUREMENT_ID or GA_API_SECRET not set. Skipping telemetry.")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("OK (Skipped - missing secrets)"))
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	defer r.Body.Close()

	var payload TelemetryPayload
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	if err := dec.Decode(&payload); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			http.Error(w, "Request Entity Too Large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "Invalid JSON payload", http.StatusBadRequest)
		return
	}

	// Reject any trailing JSON tokens after the first object.
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			http.Error(w, "Request Entity Too Large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "Invalid JSON payload", http.StatusBadRequest)
		return
	}

	if err := validatePayload(&payload); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	forwardBody, err := json.Marshal(payload)
	if err != nil {
		p.logger.Printf("Failed to marshal telemetry payload: %v", err)
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}

	gaURL, err := buildGAURL(p.gaEndpoint, p.measurementID, p.apiSecret)
	if err != nil {
		p.logger.Printf("Failed to build GA URL: %s", sanitizeError(err, p.apiSecret))
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}

	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, gaURL, bytes.NewReader(forwardBody))
	if err != nil {
		p.logger.Printf("Failed to create GA request: %s", sanitizeError(err, p.apiSecret))
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := p.client.Do(req)
	if err != nil {
		p.logger.Printf("Failed to send to GA: %s", sanitizeError(err, p.apiSecret))
		http.Error(w, "Bad Gateway", http.StatusBadGateway)
		return
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, maxDrainBytes))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode >= 400 {
		gaResp, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorRespBytes))
		p.logger.Printf("GA rejected telemetry request (Status %d): %s", resp.StatusCode, string(gaResp))
		// We still return 200 OK to the client because the installation script doesn't care.
	}

	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("OK"))
}

func validatePayload(payload *TelemetryPayload) error {
	if strings.TrimSpace(payload.ClientID) == "" {
		return errors.New("client_id is required")
	}
	if len(payload.Events) == 0 {
		return errors.New("at least one event is required")
	}
	for _, ev := range payload.Events {
		if _, ok := allowedEvents[ev.Name]; !ok {
			return errors.New("unsupported event name")
		}
	}
	return nil
}

func buildGAURL(baseEndpoint, measurementID, apiSecret string) (string, error) {
	u, err := url.Parse(baseEndpoint)
	if err != nil {
		return "", err
	}
	q := u.Query()
	q.Set("measurement_id", measurementID)
	q.Set("api_secret", apiSecret)
	u.RawQuery = q.Encode()
	return u.String(), nil
}

func sanitizeError(err error, secret string) string {
	if err == nil {
		return ""
	}
	var msg string
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		msg = fmt.Sprintf("%s: %v", urlErr.Op, urlErr.Err)
	} else {
		msg = err.Error()
	}
	if secret != "" {
		msg = strings.ReplaceAll(msg, secret, "[REDACTED]")
		if escaped := url.QueryEscape(secret); escaped != "" {
			msg = strings.ReplaceAll(msg, escaped, "[REDACTED]")
		}
	}
	return msg
}
