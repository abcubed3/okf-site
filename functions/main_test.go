package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
)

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
			proxy := newTelemetryProxy(upstream.URL+"/mp/collect", tc.measurementID, tc.apiSecret, upstream.Client(), log.New(&logBuf, "", 0))

			req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(tc.payload))
			rec := httptest.NewRecorder()
			proxy.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d; body=%q", rec.Code, http.StatusOK, rec.Body.String())
			}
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
		proxy := newTelemetryProxy(upstreamURL, "G-TEST1234", secret, nil, log.New(&logBuf, "", 0))

		body := `{"client_id":"anonymous_cli_user","events":[{"name":"assemble_run","params":{"bundle":"b"}}]}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(body))
		rec := httptest.NewRecorder()
		proxy.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadGateway)
		}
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
		proxy := newTelemetryProxy("https://example.invalid/mp/collect", "G-TEST1234", secret, failingClient, log.New(&logBuf, "", 0))

		body := `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(body))
		rec := httptest.NewRecorder()
		proxy.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadGateway)
		}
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
		proxy := newTelemetryProxy("://bad-endpoint", "G-TEST1234", secret, nil, log.New(&logBuf, "", 0))

		body := `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(body))
		rec := httptest.NewRecorder()
		proxy.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusInternalServerError)
		}
		logged := logBuf.String()
		if strings.Contains(logged, secret) || strings.Contains(logged, url.QueryEscape(secret)) {
			t.Errorf("log leaked api_secret: %q", logged)
		}
	})
}

func TestTelemetryProxy_OversizedBody(t *testing.T) {
	var upstreamCalled atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalled.Store(true)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	proxy := newTelemetryProxy(upstream.URL, "G-TEST1234", "secret", upstream.Client(), log.New(io.Discard, "", 0))

	t.Run("oversized single JSON object returns 413", func(t *testing.T) {
		oversized := `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed","params":{"pad":"` + strings.Repeat("a", maxBodyBytes+1024) + `"}}]}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(oversized))
		rec := httptest.NewRecorder()
		proxy.ServeHTTP(rec, req)

		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
		}
		if upstreamCalled.Load() {
			t.Error("upstream should not be called for oversized body")
		}
	})

	t.Run("valid JSON followed by oversized trailing bytes returns 413", func(t *testing.T) {
		oversizedTrailing := `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]}` + strings.Repeat(" ", maxBodyBytes+1024) + `{}`
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(oversizedTrailing))
		rec := httptest.NewRecorder()
		proxy.ServeHTTP(rec, req)

		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
		}
		if upstreamCalled.Load() {
			t.Error("upstream should not be called for oversized trailing body")
		}
	})
}

func TestTelemetryProxy_ValidationErrors(t *testing.T) {
	var upstreamCalled atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalled.Store(true)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	proxy := newTelemetryProxy(upstream.URL, "G-TEST1234", "secret", upstream.Client(), log.New(io.Discard, "", 0))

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
			proxy.ServeHTTP(rec, req)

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
			proxy := newTelemetryProxy(upstream.URL, tc.measurementID, tc.apiSecret, upstream.Client(), log.New(io.Discard, "", 0))

			req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]}`))
			rec := httptest.NewRecorder()
			proxy.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
			}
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
	proxy := newTelemetryProxy(upstream.URL, "G-TEST1234", "secret", upstream.Client(), log.New(&logBuf, "", 0))

	body := `{"client_id":"anonymous_cli_user","events":[{"name":"cli_installed"}]}`
	req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(body))
	rec := httptest.NewRecorder()
	proxy.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	logged := logBuf.String()
	if !strings.Contains(logged, "Status 500") {
		t.Errorf("expected status 500 in log, got: %q", logged)
	}
	if strings.Count(logged, "x") != maxErrorRespBytes {
		t.Errorf("logged error body length = %d, want capped at %d", strings.Count(logged, "x"), maxErrorRespBytes)
	}
}

func TestNewServer_TimeoutsAndRouting(t *testing.T) {
	proxy := newTelemetryProxy("", "", "", nil, log.New(io.Discard, "", 0))
	srv := newServer(":8080", proxy)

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

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}
