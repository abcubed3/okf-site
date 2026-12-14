package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	defaultGAEndpoint      = "https://www.google-analytics.com/mp/collect"
	defaultWorkerCount     = 8
	defaultQueueSize       = 256
	defaultRequestTimeout  = 2 * time.Second
	defaultShutdownTimeout = 8 * time.Second
	maxBodyBytes           = 16 << 10 // 16 KiB
	maxErrorRespBytes      = 4 << 10  // 4 KiB
	maxDrainBytes          = 64 << 10 // 64 KiB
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

var defaultHTTPClient = newDefaultHTTPClient()

func newDefaultHTTPClient() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.MaxIdleConns = 100
	transport.MaxIdleConnsPerHost = 32
	transport.MaxConnsPerHost = 32
	transport.IdleConnTimeout = 90 * time.Second

	return &http.Client{
		Timeout:   defaultRequestTimeout,
		Transport: transport,
	}
}

type telemetryEvent struct {
	body []byte
}

type processorConfig struct {
	gaEndpoint     string
	measurementID  string
	apiSecret      string
	workerCount    int
	queueSize      int
	requestTimeout time.Duration
	client         *http.Client
	logger         *log.Logger
}

type telemetryProcessor struct {
	gaEndpoint     string
	measurementID  string
	apiSecret      string
	requestTimeout time.Duration
	client         *http.Client
	logger         *log.Logger
	queue          chan telemetryEvent

	workerCtx     context.Context
	cancelWorkers context.CancelFunc
	wg            sync.WaitGroup

	mu     sync.RWMutex
	closed bool
}

func newTelemetryProcessor(cfg processorConfig) *telemetryProcessor {
	if cfg.gaEndpoint == "" {
		cfg.gaEndpoint = defaultGAEndpoint
	}
	if cfg.workerCount <= 0 {
		cfg.workerCount = defaultWorkerCount
	}
	if cfg.queueSize <= 0 {
		cfg.queueSize = defaultQueueSize
	}
	if cfg.requestTimeout <= 0 {
		cfg.requestTimeout = defaultRequestTimeout
	}
	if cfg.client == nil {
		cfg.client = defaultHTTPClient
	}
	if cfg.logger == nil {
		cfg.logger = log.Default()
	}

	workerCtx, cancelWorkers := context.WithCancel(context.Background())
	p := &telemetryProcessor{
		gaEndpoint:     cfg.gaEndpoint,
		measurementID:  cfg.measurementID,
		apiSecret:      cfg.apiSecret,
		requestTimeout: cfg.requestTimeout,
		client:         cfg.client,
		logger:         cfg.logger,
		queue:          make(chan telemetryEvent, cfg.queueSize),
		workerCtx:      workerCtx,
		cancelWorkers:  cancelWorkers,
	}

	for i := 0; i < cfg.workerCount; i++ {
		p.wg.Add(1)
		go p.worker()
	}

	return p
}

func (p *telemetryProcessor) worker() {
	defer p.wg.Done()
	for event := range p.queue {
		p.forward(event)
	}
}

func (p *telemetryProcessor) forward(event telemetryEvent) {
	gaURL, err := buildGAURL(p.gaEndpoint, p.measurementID, p.apiSecret)
	if err != nil {
		p.logger.Printf("Failed to build GA URL: %s", sanitizeError(err, p.apiSecret))
		return
	}

	reqCtx, cancel := context.WithTimeout(p.workerCtx, p.requestTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, gaURL, bytes.NewReader(event.body))
	if err != nil {
		p.logger.Printf("Failed to create GA request: %s", sanitizeError(err, p.apiSecret))
		return
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := p.client.Do(req)
	if err != nil {
		p.logger.Printf("Failed to send to GA: %s", sanitizeError(err, p.apiSecret))
		return
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, maxDrainBytes))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode >= 400 {
		gaResp, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorRespBytes))
		p.logger.Printf("GA rejected telemetry request (Status %d): %s", resp.StatusCode, string(gaResp))
	}
}

func (p *telemetryProcessor) enqueue(event telemetryEvent) (enqueued bool, closed bool) {
	p.mu.RLock()
	defer p.mu.RUnlock()

	if p.closed {
		return false, true
	}

	select {
	case p.queue <- event:
		return true, false
	default:
		return false, false
	}
}

func (p *telemetryProcessor) Shutdown(ctx context.Context) error {
	p.mu.Lock()
	if !p.closed {
		p.closed = true
		close(p.queue)
	}
	p.mu.Unlock()

	done := make(chan struct{})
	go func() {
		p.wg.Wait()
		close(done)
	}()

	select {
	case <-done:
		p.cancelWorkers()
		return nil
	case <-ctx.Done():
		p.cancelWorkers()
		<-done
		return ctx.Err()
	}
}

func (p *telemetryProcessor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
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

	// Bound the request body size before reading to protect worker queue memory.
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

	enqueued, closed := p.enqueue(telemetryEvent{
		body: forwardBody,
	})
	if !enqueued {
		if closed {
			p.logger.Printf("Warning: Telemetry processor shutting down, dropping event.")
		} else {
			p.logger.Printf("Warning: Telemetry queue full (capacity %d), dropping event.", cap(p.queue))
		}
	}

	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("OK"))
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

func run(ctx context.Context, addr string, processor *telemetryProcessor, shutdownTimeout time.Duration) error {
	srv := newServer(addr, processor)

	errCh := make(chan error, 1)
	go func() {
		processor.logger.Printf("Listening on %s", addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
			return
		}
		errCh <- nil
	}()

	select {
	case err := <-errCh:
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()
		_ = processor.Shutdown(shutdownCtx)
		return err
	case <-ctx.Done():
		processor.logger.Printf("Shutdown signal received, draining server and telemetry queue...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()

		var shutdownErr error
		if err := srv.Shutdown(shutdownCtx); err != nil {
			processor.logger.Printf("HTTP server shutdown error: %v", err)
			shutdownErr = err
		}
		if err := processor.Shutdown(shutdownCtx); err != nil {
			processor.logger.Printf("Telemetry worker flush error: %v", err)
			if shutdownErr == nil {
				shutdownErr = err
			}
		}
		if serveErr := <-errCh; serveErr != nil && shutdownErr == nil {
			shutdownErr = serveErr
		}
		return shutdownErr
	}
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
		log.Printf("Defaulting to port %s", port)
	}

	processor := newTelemetryProcessor(processorConfig{
		measurementID: os.Getenv("GA_MEASUREMENT_ID"),
		apiSecret:     os.Getenv("GA_API_SECRET"),
	})
	sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()

	if err := run(sigCtx, ":"+port, processor, defaultShutdownTimeout); err != nil {
		log.Fatal(err)
	}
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
