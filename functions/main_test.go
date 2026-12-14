package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

const validTestPayload = `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]}`

func shutdownProcessor(t *testing.T, p *telemetryProcessor) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := p.Shutdown(ctx); err != nil {
		t.Fatalf("processor shutdown failed: %v", err)
	}
}

func TestTelemetryProxy_ValidForwarding(t *testing.T) {
	tests := []struct {
		name          string
		payload       string
		wantEventName string
		wantParams    map[string]string
		measurementID string
		apiSecret     string
	}{
		{
			name: "cli_installed from install.sh",
			payload: `{
				"client_id": "anonymous_cli_user",
				"events": [{
					"name": "cli_installed",
					"params": {
						"os": "darwin",
						"arch": "arm64",
						"version": "v1.2.3"
					}
				}]
			}
			`,
			wantEventName: "cli_installed",
			wantParams: map[string]string{
				"os":      "darwin",
				"arch":    "arm64",
				"version": "v1.2.3",
			},
			measurementID: "G-TEST1234",
			apiSecret:     "secret+with&special=chars",
		},
		{
			name:          "assemble_run from CLI",
			payload:       `{"client_id":"anonymous_cli_user","events":[{"name":"assemble_run","params":{"bundle":"demo-bundle"}}]}`,
			wantEventName: "assemble_run",
			wantParams: map[string]string{
				"bundle": "demo-bundle",
			},
			measurementID: "G-TEST1234",
			apiSecret:     "super-secret-value",
		},
		{
			name:          "mcp_start_remote from CLI",
			payload:       `{"client_id":"anonymous_cli_user","events":[{"name":"mcp_start_remote","params":{"bundle":"org/bundle"}}]}`,
			wantEventName: "mcp_start_remote",
			wantParams: map[string]string{
				"bundle": "org/bundle",
			},
			measurementID: "G-TEST1234",
			apiSecret:     "super-secret-value",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var gotMethod string
			var gotContentType string
			var gotQuery url.Values
			var gotBody []byte

			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotMethod = r.Method
				gotContentType = r.Header.Get("Content-Type")
				gotQuery = r.URL.Query()
				var err error
				gotBody, err = io.ReadAll(r.Body)
				if err != nil {
					t.Errorf("failed reading upstream body: %v", err)
				}
				w.WriteHeader(http.StatusNoContent)
			}))
			defer upstream.Close()

			var logBuf bytes.Buffer
			processor := newTelemetryProcessor(processorConfig{
				gaEndpoint:     upstream.URL + "/mp/collect",
				measurementID:  tc.measurementID,
				apiSecret:      tc.apiSecret,
				workerCount:    1,
				queueSize:      8,
				requestTimeout: 2 * time.Second,
				client:         upstream.Client(),
				logger:         log.New(&logBuf, "", 0),
			})

			req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(tc.payload))
			rec := httptest.NewRecorder()
			processor.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d; body=%q", rec.Code, http.StatusOK, rec.Body.String())
			}

			shutdownProcessor(t, processor)

			if gotMethod != http.MethodPost {
				t.Errorf("upstream method = %q, want %q", gotMethod, http.MethodPost)
			}
			if gotContentType != "application/json" {
				t.Errorf("upstream Content-Type = %q, want %q", gotContentType, "application/json")
			}
			if got := gotQuery.Get("measurement_id"); got != tc.measurementID {
				t.Errorf("measurement_id = %q, want %q", got, tc.measurementID)
			}
			if got := gotQuery.Get("api_secret"); got != tc.apiSecret {
				t.Errorf("api_secret = %q, want %q", got, tc.apiSecret)
			}

			var forwarded TelemetryPayload
			if err := json.Unmarshal(gotBody, &forwarded); err != nil {
				t.Fatalf("failed to unmarshal forwarded body: %v", err)
			}
			if forwarded.ClientID != "anonymous_cli_user" {
				t.Errorf("forwarded client_id = %q, want %q", forwarded.ClientID, "anonymous_cli_user")
			}
			if len(forwarded.Events) != 1 {
				t.Fatalf("len(forwarded.Events) = %d, want 1", len(forwarded.Events))
			}
			if forwarded.Events[0].Name != tc.wantEventName {
				t.Errorf("event name = %q, want %q", forwarded.Events[0].Name, tc.wantEventName)
			}
			for k, wantV := range tc.wantParams {
				if gotV := forwarded.Events[0].Params[k]; gotV != wantV {
					t.Errorf("params[%q] = %q, want %q", k, gotV, wantV)
				}
			}
		})
	}
}

func TestTelemetryProxy_SecretRedactionOnUpstreamFailure(t *testing.T) {
	const secret = "top-secret-api-key+special&chars"

	t.Run("transport failure unwraps url.Error and omits secret", func(t *testing.T) {
		// Create a closed server so client.Do fails with *url.Error containing the full URL.
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		upstreamURL := upstream.URL + "/mp/collect"
		upstream.Close()

		var logBuf bytes.Buffer
		processor := newTelemetryProcessor(processorConfig{
			gaEndpoint:     upstreamURL,
			measurementID:  "G-TEST1234",
			apiSecret:      secret,
			workerCount:    1,
			queueSize:      4,
			requestTimeout: 2 * time.Second,
			logger:         log.New(&logBuf, "", 0),
		})

		body := `{"client_id":"anonymous_cli_user","events":[{"name":"assemble_run","params":{"bundle":"b"}}]}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(body))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}

		shutdownProcessor(t, processor)

		logged := logBuf.String()
		if logged == "" {
			t.Fatal("expected error log output, got empty string")
		}
		if strings.Contains(logged, secret) {
			t.Errorf("log leaked raw api_secret: %q", logged)
		}
		if strings.Contains(logged, url.QueryEscape(secret)) {
			t.Errorf("log leaked URL-encoded api_secret: %q", logged)
		}
		if strings.Contains(logged, "api_secret=") {
			t.Errorf("log leaked api_secret query param: %q", logged)
		}
		if !strings.Contains(logged, "Failed to send to GA:") {
			t.Errorf("expected sanitized GA failure message, got: %q", logged)
		}
	})

	t.Run("custom roundtripper error with embedded secret is redacted", func(t *testing.T) {
		failingClient := &http.Client{
			Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
				return nil, &url.Error{
					Op:  "Post",
					URL: req.URL.String(),
					Err: errors.New("dial tcp failed for " + secret),
				}
			}),
		}

		var logBuf bytes.Buffer
		processor := newTelemetryProcessor(processorConfig{
			gaEndpoint:     "https://example.invalid/mp/collect",
			measurementID:  "G-TEST1234",
			apiSecret:      secret,
			workerCount:    1,
			queueSize:      4,
			requestTimeout: 2 * time.Second,
			client:         failingClient,
			logger:         log.New(&logBuf, "", 0),
		})

		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}

		shutdownProcessor(t, processor)

		logged := logBuf.String()
		if strings.Contains(logged, secret) || strings.Contains(logged, url.QueryEscape(secret)) {
			t.Errorf("log leaked api_secret: %q", logged)
		}
		if !strings.Contains(logged, "[REDACTED]") {
			t.Errorf("expected [REDACTED] in log output, got: %q", logged)
		}
	})

	t.Run("invalid base endpoint does not leak secret", func(t *testing.T) {
		var logBuf bytes.Buffer
		processor := newTelemetryProcessor(processorConfig{
			gaEndpoint:     "://bad-endpoint",
			measurementID:  "G-TEST1234",
			apiSecret:      secret,
			workerCount:    1,
			queueSize:      4,
			requestTimeout: 2 * time.Second,
			logger:         log.New(&logBuf, "", 0),
		})

		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}

		shutdownProcessor(t, processor)

		logged := logBuf.String()
		if strings.Contains(logged, secret) || strings.Contains(logged, url.QueryEscape(secret)) {
			t.Errorf("log leaked api_secret: %q", logged)
		}
		if !strings.Contains(logged, "Failed to build GA URL:") {
			t.Errorf("expected sanitized URL build failure message, got: %q", logged)
		}
	})
}

func TestTelemetryProxy_OversizedBody(t *testing.T) {
	var delivered atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		delivered.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     upstream.URL,
		measurementID:  "G-TEST1234",
		apiSecret:      "secret",
		workerCount:    2,
		queueSize:      8,
		requestTimeout: 2 * time.Second,
		client:         upstream.Client(),
		logger:         log.New(io.Discard, "", 0),
	})

	t.Run("oversized single JSON object returns 413", func(t *testing.T) {
		oversized := `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed","params":{"pad":"` + strings.Repeat("a", maxBodyBytes+1024) + `"}}]}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(oversized))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)

		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
		}
	})

	t.Run("valid JSON followed by oversized trailing bytes returns 413", func(t *testing.T) {
		oversizedTrailing := validTestPayload + strings.Repeat(" ", maxBodyBytes+1024) + `{}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(oversizedTrailing))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)

		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
		}
	})

	t.Run("exact limit valid JSON returns 200 and forwards", func(t *testing.T) {
		prefix := `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed","params":{"pad":"`
		suffix := `"}}]}`
		padLen := maxBodyBytes - len(prefix) - len(suffix)
		exact := prefix + strings.Repeat("b", padLen) + suffix
		if len(exact) != maxBodyBytes {
			t.Fatalf("exact payload len = %d, want %d", len(exact), maxBodyBytes)
		}

		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(exact))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
		}
	})

	shutdownProcessor(t, processor)

	if got := delivered.Load(); got != 1 {
		t.Fatalf("expected 1 delivered event (only exact-limit request), got %d", got)
	}
}

func TestTelemetryProxy_ValidationErrors(t *testing.T) {
	var upstreamCalled atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalled.Store(true)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     upstream.URL,
		measurementID:  "G-TEST1234",
		apiSecret:      "secret",
		workerCount:    1,
		queueSize:      4,
		requestTimeout: 2 * time.Second,
		client:         upstream.Client(),
		logger:         log.New(io.Discard, "", 0),
	})
	defer shutdownProcessor(t, processor)

	tests := []struct {
		name       string
		method     string
		body       string
		wantStatus int
	}{
		{
			name:       "non-POST method rejected with 405",
			method:     http.MethodGet,
			body:       "",
			wantStatus: http.StatusMethodNotAllowed,
		},
		{
			name:       "empty body",
			method:     http.MethodPost,
			body:       "",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "malformed JSON",
			method:     http.MethodPost,
			body:       `{"client_id":`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "unknown top-level field",
			method:     http.MethodPost,
			body:       `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}],"extra":true}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "unknown event field",
			method:     http.MethodPost,
			body:       `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed","unexpected":"x"}]}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "trailing JSON object",
			method:     http.MethodPost,
			body:       `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]}{"extra":1}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "trailing garbage token",
			method:     http.MethodPost,
			body:       `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]} garbage`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "missing client_id",
			method:     http.MethodPost,
			body:       `{"events":[{"name":"cli_installed"}]}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "blank client_id",
			method:     http.MethodPost,
			body:       `{"client_id":"   ","events":[{"name":"cli_installed"}]}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "empty events slice",
			method:     http.MethodPost,
			body:       `{"client_id":"anonymous_cli_user","events":[]}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "unknown event name",
			method:     http.MethodPost,
			body:       `{"client_id":"anonymous_cli_user","events":[{"name":"evil_event"}]}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "mixed valid and unknown event names",
			method:     http.MethodPost,
			body:       `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"},{"name":"unknown"}]}`,
			wantStatus: http.StatusBadRequest,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			upstreamCalled.Store(false)
			req := httptest.NewRequest(tc.method, "/api/telemetry", strings.NewReader(tc.body))
			rec := httptest.NewRecorder()
			processor.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d; body=%q", rec.Code, tc.wantStatus, rec.Body.String())
			}
			if upstreamCalled.Load() {
				t.Error("upstream should not be called for invalid request")
			}
		})
	}
}

func TestTelemetryProxy_MissingSecretsSkip(t *testing.T) {
	var upstreamCalled atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalled.Store(true)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	tests := []struct {
		name          string
		measurementID string
		apiSecret     string
	}{
		{name: "both missing", measurementID: "", apiSecret: ""},
		{name: "missing measurement ID", measurementID: "", apiSecret: "secret"},
		{name: "missing API secret", measurementID: "G-TEST", apiSecret: ""},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			upstreamCalled.Store(false)
			processor := newTelemetryProcessor(processorConfig{
				gaEndpoint:     upstream.URL,
				measurementID:  tc.measurementID,
				apiSecret:      tc.apiSecret,
				workerCount:    1,
				queueSize:      4,
				requestTimeout: 2 * time.Second,
				client:         upstream.Client(),
				logger:         log.New(io.Discard, "", 0),
			})

			req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
			rec := httptest.NewRecorder()
			processor.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
			}
			if !strings.Contains(rec.Body.String(), "Skipped") {
				t.Fatalf("expected skipped response body, got %q", rec.Body.String())
			}

			shutdownProcessor(t, processor)

			if upstreamCalled.Load() {
				t.Error("upstream should not be called when secrets are missing")
			}
		})
	}
}

func TestTelemetryProxy_UpstreamErrorReturns200AndCapsLog(t *testing.T) {
	largeErrBody := strings.Repeat("x", maxErrorRespBytes+2048)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(largeErrBody))
	}))
	defer upstream.Close()

	var logBuf bytes.Buffer
	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     upstream.URL,
		measurementID:  "G-TEST1234",
		apiSecret:      "secret",
		workerCount:    1,
		queueSize:      4,
		requestTimeout: 2 * time.Second,
		client:         upstream.Client(),
		logger:         log.New(&logBuf, "", 0),
	})

	req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
	rec := httptest.NewRecorder()
	processor.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}

	shutdownProcessor(t, processor)

	logged := logBuf.String()
	if !strings.Contains(logged, "Status 500") {
		t.Errorf("expected status 500 in log, got: %q", logged)
	}
	if strings.Count(logged, "x") != maxErrorRespBytes {
		t.Errorf("logged error body length = %d, want capped at %d", strings.Count(logged, "x"), maxErrorRespBytes)
	}
}

func TestNewServer_TimeoutsAndRouting(t *testing.T) {
	processor := newTelemetryProcessor(processorConfig{
		workerCount: 1,
		queueSize:   4,
		logger:      log.New(io.Discard, "", 0),
	})
	defer shutdownProcessor(t, processor)

	srv := newServer(":8080", processor)

	if srv.ReadHeaderTimeout <= 0 {
		t.Error("ReadHeaderTimeout must be > 0")
	}
	if srv.ReadTimeout <= 0 {
		t.Error("ReadTimeout must be > 0")
	}
	if srv.WriteTimeout <= 0 {
		t.Error("WriteTimeout must be > 0")
	}
	if srv.IdleTimeout <= 0 {
		t.Error("IdleTimeout must be > 0")
	}

	req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{}`))
	rec := httptest.NewRecorder()
	srv.Handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/telemetry status = %d, want %d", rec.Code, http.StatusOK)
	}

	notFoundReq := httptest.NewRequest(http.MethodPost, "/other", nil)
	notFoundRec := httptest.NewRecorder()
	srv.Handler.ServeHTTP(notFoundRec, notFoundReq)
	if notFoundRec.Code != http.StatusNotFound {
		t.Fatalf("POST /other status = %d, want %d", notFoundRec.Code, http.StatusNotFound)
	}
}

func TestTelemetryHandlerNonBlocking200AndDelivery(t *testing.T) {
	type receivedReq struct {
		measurementID string
		apiSecret     string
		contentType   string
		body          string
	}
	received := make(chan receivedReq, 1)

	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(200 * time.Millisecond)
		b, _ := io.ReadAll(r.Body)
		received <- receivedReq{
			measurementID: r.URL.Query().Get("measurement_id"),
			apiSecret:     r.URL.Query().Get("api_secret"),
			contentType:   r.Header.Get("Content-Type"),
			body:          string(b),
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-TEST12345",
		apiSecret:      "secret-xyz",
		workerCount:    2,
		queueSize:      16,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})

	req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
	rec := httptest.NewRecorder()

	start := time.Now()
	processor.ServeHTTP(rec, req)
	elapsed := time.Since(start)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rec.Code)
	}
	if rec.Body.String() != "OK" {
		t.Fatalf("expected body %q, got %q", "OK", rec.Body.String())
	}
	if elapsed >= 50*time.Millisecond {
		t.Fatalf("expected non-blocking handler response (<50ms), took %v", elapsed)
	}

	shutdownProcessor(t, processor)

	select {
	case got := <-received:
		if got.measurementID != "G-TEST12345" {
			t.Errorf("expected measurement_id G-TEST12345, got %q", got.measurementID)
		}
		if got.apiSecret != "secret-xyz" {
			t.Errorf("expected api_secret secret-xyz, got %q", got.apiSecret)
		}
		if got.contentType != "application/json" {
			t.Errorf("expected Content-Type application/json, got %q", got.contentType)
		}
		if got.body != validTestPayload {
			t.Errorf("expected body %q, got %q", validTestPayload, got.body)
		}
	default:
		t.Fatal("expected delayed GA server to receive telemetry payload")
	}
}

func TestTelemetryHandlerEarlyClientDisconnect(t *testing.T) {
	var delivered atomic.Int32
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-time.After(150 * time.Millisecond):
			delivered.Add(1)
			w.WriteHeader(http.StatusNoContent)
		case <-r.Context().Done():
			// Upstream request was canceled early.
		}
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-DISCONNECT",
		apiSecret:      "secret-disconnect",
		workerCount:    4,
		queueSize:      32,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})

	const totalEvents = 10
	for i := 0; i < totalEvents; i++ {
		reqCtx, cancelReq := context.WithCancel(context.Background())
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload)).WithContext(reqCtx)
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)
		// Immediately cancel the incoming request context to simulate client disconnect.
		cancelReq()

		if rec.Code != http.StatusOK {
			t.Fatalf("request %d: expected status 200, got %d", i, rec.Code)
		}
	}

	shutdownProcessor(t, processor)

	if got := delivered.Load(); got != totalEvents {
		t.Fatalf("expected %d delivered events despite early client disconnects, got %d", totalEvents, got)
	}
}

func TestTelemetryHandlerQueueFull(t *testing.T) {
	workerBusy := make(chan struct{}, 1)
	release := make(chan struct{})
	var delivered atomic.Int32

	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case workerBusy <- struct{}{}:
		default:
		}
		<-release
		delivered.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-FULL",
		apiSecret:      "secret-full",
		workerCount:    1,
		queueSize:      1,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})

	send := func() (int, time.Duration) {
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
		rec := httptest.NewRecorder()
		start := time.Now()
		processor.ServeHTTP(rec, req)
		return rec.Code, time.Since(start)
	}

	// Event 1: picked up by the single worker and blocked in mock GA.
	code, _ := send()
	if code != http.StatusOK {
		t.Fatalf("expected 200 for first event, got %d", code)
	}
	<-workerBusy

	// Event 2: occupies the single buffered queue slot.
	code, _ = send()
	if code != http.StatusOK {
		t.Fatalf("expected 200 for second event, got %d", code)
	}

	// Events 3-5: queue is full; must drop without blocking and return 200 OK.
	for i := 0; i < 3; i++ {
		code, elapsed := send()
		if code != http.StatusOK {
			t.Fatalf("overflow event %d: expected 200, got %d", i, code)
		}
		if elapsed >= 20*time.Millisecond {
			t.Fatalf("overflow event %d blocked for %v", i, elapsed)
		}
	}

	close(release)
	shutdownProcessor(t, processor)

	if got := delivered.Load(); got != 2 {
		t.Fatalf("expected 2 delivered events (1 active + 1 queued), got %d", got)
	}
}

func TestTelemetryHandlerKeepAliveReuse(t *testing.T) {
	var mu sync.Mutex
	remoteAddrs := make(map[string]struct{})
	responsePayload := bytes.Repeat([]byte("x"), 512)

	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		remoteAddrs[r.RemoteAddr] = struct{}{}
		mu.Unlock()
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(responsePayload)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-KEEPALIVE",
		apiSecret:      "secret-keepalive",
		workerCount:    1,
		queueSize:      16,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})

	for i := 0; i < 10; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("request %d: expected 200, got %d", i, rec.Code)
		}
	}

	shutdownProcessor(t, processor)

	mu.Lock()
	connCount := len(remoteAddrs)
	mu.Unlock()
	if connCount != 1 {
		t.Fatalf("expected HTTP/1.1 keep-alive to reuse 1 connection across 10 requests, observed %d connections", connCount)
	}
}

func TestGracefulShutdownFlushesQueue(t *testing.T) {
	var delivered atomic.Int32
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(40 * time.Millisecond)
		delivered.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-SHUTDOWN",
		apiSecret:      "secret-shutdown",
		workerCount:    2,
		queueSize:      32,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})

	// Pick an ephemeral port, release it, and start run().
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("failed to allocate port: %v", err)
	}
	addr := ln.Addr().String()
	_ = ln.Close()

	runCtx, cancelRun := context.WithCancel(context.Background())
	runErrCh := make(chan error, 1)
	go func() {
		runErrCh <- run(runCtx, addr, processor, defaultShutdownTimeout)
	}()

	// Wait briefly for server to start accepting connections.
	client := &http.Client{Timeout: 2 * time.Second}
	var ready bool
	for i := 0; i < 50; i++ {
		conn, err := net.DialTimeout("tcp", addr, 20*time.Millisecond)
		if err == nil {
			_ = conn.Close()
			ready = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !ready {
		cancelRun()
		t.Fatalf("server did not start listening on %s", addr)
	}

	const totalEvents = 10
	for i := 0; i < totalEvents; i++ {
		resp, err := client.Post("http://"+addr+"/api/telemetry", "application/json", strings.NewReader(validTestPayload))
		if err != nil {
			cancelRun()
			t.Fatalf("POST %d failed: %v", i, err)
		}
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			cancelRun()
			t.Fatalf("POST %d: expected 200, got %d", i, resp.StatusCode)
		}
	}

	// Trigger graceful shutdown immediately after enqueueing.
	cancelRun()

	select {
	case err := <-runErrCh:
		if err != nil {
			t.Fatalf("expected clean shutdown, got error: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for graceful shutdown")
	}

	if got := delivered.Load(); got != totalEvents {
		t.Fatalf("expected all %d queued events to flush before shutdown, got %d", totalEvents, got)
	}
}

func TestGracefulShutdownTimeoutCancelsStuckWorkers(t *testing.T) {
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case started <- struct{}{}:
		default:
		}
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer gaServer.Close()
	defer close(release)

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-TIMEOUT",
		apiSecret:      "secret-timeout",
		workerCount:    1,
		queueSize:      4,
		requestTimeout: 5 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})

	req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(validTestPayload))
	rec := httptest.NewRecorder()
	processor.ServeHTTP(rec, req)
	<-started

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	start := time.Now()
	err := processor.Shutdown(shutdownCtx)
	elapsed := time.Since(start)

	if err == nil {
		t.Fatal("expected deadline exceeded error when upstream worker is stuck")
	}
	if elapsed > 1*time.Second {
		t.Fatalf("expected shutdown to abort promptly after 100ms timeout, took %v", elapsed)
	}
}

func TestTelemetryHandlerP95LatencyUnder10ms(t *testing.T) {
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(500 * time.Millisecond)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-LATENCY",
		apiSecret:      "secret-latency",
		workerCount:    8,
		queueSize:      256,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = processor.Shutdown(ctx)
	}()

	proxyServer := httptest.NewServer(newServer("", processor).Handler)
	defer proxyServer.Close()

	client := proxyServer.Client()
	const samples = 20
	latencies := make([]time.Duration, 0, samples)

	for i := 0; i < samples; i++ {
		start := time.Now()
		resp, err := client.Post(proxyServer.URL+"/api/telemetry", "application/json", strings.NewReader(validTestPayload))
		elapsed := time.Since(start)
		if err != nil {
			t.Fatalf("request %d failed: %v", i, err)
		}
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("request %d: expected 200, got %d", i, resp.StatusCode)
		}
		latencies = append(latencies, elapsed)
	}

	sort.Slice(latencies, func(i, j int) bool { return latencies[i] < latencies[j] })
	p50 := latencies[len(latencies)/2]
	p95 := latencies[int(float64(len(latencies)-1)*0.95)]
	maxLat := latencies[len(latencies)-1]

	t.Logf("async telemetry latency (500ms mock GA): p50=%v p95=%v max=%v", p50, p95, maxLat)
	if p95 >= 10*time.Millisecond {
		t.Fatalf("expected p95 latency < 10ms, got %v", p95)
	}
}

func BenchmarkTelemetryHandler(b *testing.B) {
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(50 * time.Millisecond)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		measurementID:  "G-BENCH",
		apiSecret:      "secret-bench",
		workerCount:    8,
		queueSize:      256,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
		logger:         log.New(io.Discard, "", 0),
	})
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
		defer cancel()
		_ = processor.Shutdown(ctx)
	}()

	payload := []byte(validTestPayload)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", bytes.NewReader(payload))
		rec := httptest.NewRecorder()
		processor.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			b.Fatalf("expected 200, got %d", rec.Code)
		}
	}
	b.StopTimer()
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}
