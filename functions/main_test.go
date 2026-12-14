package main

import (
	"bytes"
	"context"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestTelemetryHandlerNonBlocking200AndDelivery(t *testing.T) {
	t.Setenv("GA_MEASUREMENT_ID", "G-TEST12345")
	t.Setenv("GA_API_SECRET", "secret-xyz")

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
		workerCount:    2,
		queueSize:      16,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
	})

	payload := `{"client_id":"test-client","events":[{"name":"cli_installed"}]}`
	req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(payload))
	rec := httptest.NewRecorder()

	start := time.Now()
	processor.telemetryHandler(rec, req)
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

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := processor.Shutdown(shutdownCtx); err != nil {
		t.Fatalf("processor shutdown failed: %v", err)
	}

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
		if got.body != payload {
			t.Errorf("expected body %q, got %q", payload, got.body)
		}
	default:
		t.Fatal("expected delayed GA server to receive telemetry payload")
	}
}

func TestTelemetryHandlerEarlyClientDisconnect(t *testing.T) {
	t.Setenv("GA_MEASUREMENT_ID", "G-DISCONNECT")
	t.Setenv("GA_API_SECRET", "secret-disconnect")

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
		workerCount:    4,
		queueSize:      32,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
	})

	const totalEvents = 10
	for i := 0; i < totalEvents; i++ {
		reqCtx, cancelReq := context.WithCancel(context.Background())
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{"client_id":"early"}`)).WithContext(reqCtx)
		rec := httptest.NewRecorder()
		processor.telemetryHandler(rec, req)
		// Immediately cancel the incoming request context to simulate client disconnect.
		cancelReq()

		if rec.Code != http.StatusOK {
			t.Fatalf("request %d: expected status 200, got %d", i, rec.Code)
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := processor.Shutdown(shutdownCtx); err != nil {
		t.Fatalf("processor shutdown failed: %v", err)
	}

	if got := delivered.Load(); got != totalEvents {
		t.Fatalf("expected %d delivered events despite early client disconnects, got %d", totalEvents, got)
	}
}

func TestTelemetryHandlerQueueFull(t *testing.T) {
	t.Setenv("GA_MEASUREMENT_ID", "G-FULL")
	t.Setenv("GA_API_SECRET", "secret-full")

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
		workerCount:    1,
		queueSize:      1,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
	})

	send := func() (int, time.Duration) {
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{"client_id":"burst"}`))
		rec := httptest.NewRecorder()
		start := time.Now()
		processor.telemetryHandler(rec, req)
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

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := processor.Shutdown(shutdownCtx); err != nil {
		t.Fatalf("processor shutdown failed: %v", err)
	}

	if got := delivered.Load(); got != 2 {
		t.Fatalf("expected 2 delivered events (1 active + 1 queued), got %d", got)
	}
}

func TestTelemetryHandlerBodySizeLimit(t *testing.T) {
	t.Setenv("GA_MEASUREMENT_ID", "G-LIMIT")
	t.Setenv("GA_API_SECRET", "secret-limit")

	var delivered atomic.Int32
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		delivered.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		workerCount:    2,
		queueSize:      8,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
	})

	// Oversized payload: maxBodyBytes + 1 -> 413 Request Entity Too Large.
	oversized := bytes.Repeat([]byte("a"), maxBodyBytes+1)
	reqOver := httptest.NewRequest(http.MethodPost, "/api/telemetry", bytes.NewReader(oversized))
	recOver := httptest.NewRecorder()
	processor.telemetryHandler(recOver, reqOver)

	if recOver.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected status 413 for oversized body, got %d", recOver.Code)
	}

	// Exact limit payload: maxBodyBytes -> 200 OK.
	exact := bytes.Repeat([]byte("b"), maxBodyBytes)
	reqExact := httptest.NewRequest(http.MethodPost, "/api/telemetry", bytes.NewReader(exact))
	recExact := httptest.NewRecorder()
	processor.telemetryHandler(recExact, reqExact)

	if recExact.Code != http.StatusOK {
		t.Fatalf("expected status 200 for exact-limit body, got %d", recExact.Code)
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := processor.Shutdown(shutdownCtx); err != nil {
		t.Fatalf("processor shutdown failed: %v", err)
	}

	if got := delivered.Load(); got != 1 {
		t.Fatalf("expected 1 delivered event (only exact-limit request), got %d", got)
	}
}

func TestTelemetryHandlerMethodAndMissingSecrets(t *testing.T) {
	var delivered atomic.Int32
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		delivered.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		workerCount:    1,
		queueSize:      4,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
	})
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		_ = processor.Shutdown(ctx)
	}()

	// Non-POST -> 405.
	reqGet := httptest.NewRequest(http.MethodGet, "/api/telemetry", nil)
	recGet := httptest.NewRecorder()
	processor.telemetryHandler(recGet, reqGet)
	if recGet.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 for GET, got %d", recGet.Code)
	}

	// Missing secrets -> 200 OK (Skipped - missing secrets).
	t.Setenv("GA_MEASUREMENT_ID", "")
	t.Setenv("GA_API_SECRET", "")
	reqPost := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{}`))
	recPost := httptest.NewRecorder()
	processor.telemetryHandler(recPost, reqPost)
	if recPost.Code != http.StatusOK {
		t.Fatalf("expected 200 when secrets are missing, got %d", recPost.Code)
	}
	if !strings.Contains(recPost.Body.String(), "Skipped") {
		t.Fatalf("expected skipped response body, got %q", recPost.Body.String())
	}
	if delivered.Load() != 0 {
		t.Fatalf("expected 0 forwarded requests, got %d", delivered.Load())
	}
}

func TestTelemetryHandlerKeepAliveReuse(t *testing.T) {
	t.Setenv("GA_MEASUREMENT_ID", "G-KEEPALIVE")
	t.Setenv("GA_API_SECRET", "secret-keepalive")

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
		workerCount:    1,
		queueSize:      16,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
	})

	for i := 0; i < 10; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{"client_id":"ka"}`))
		rec := httptest.NewRecorder()
		processor.telemetryHandler(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("request %d: expected 200, got %d", i, rec.Code)
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := processor.Shutdown(shutdownCtx); err != nil {
		t.Fatalf("processor shutdown failed: %v", err)
	}

	mu.Lock()
	connCount := len(remoteAddrs)
	mu.Unlock()
	if connCount != 1 {
		t.Fatalf("expected HTTP/1.1 keep-alive to reuse 1 connection across 10 requests, observed %d connections", connCount)
	}
}

func TestGracefulShutdownFlushesQueue(t *testing.T) {
	t.Setenv("GA_MEASUREMENT_ID", "G-SHUTDOWN")
	t.Setenv("GA_API_SECRET", "secret-shutdown")

	var delivered atomic.Int32
	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(40 * time.Millisecond)
		delivered.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		workerCount:    2,
		queueSize:      32,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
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
		resp, err := client.Post("http://"+addr+"/api/telemetry", "application/json", strings.NewReader(`{"client_id":"shutdown"}`))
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
	t.Setenv("GA_MEASUREMENT_ID", "G-TIMEOUT")
	t.Setenv("GA_API_SECRET", "secret-timeout")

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
		workerCount:    1,
		queueSize:      4,
		requestTimeout: 5 * time.Second,
		client:         newDefaultHTTPClient(),
	})

	req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{"client_id":"stuck"}`))
	rec := httptest.NewRecorder()
	processor.telemetryHandler(rec, req)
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
	t.Setenv("GA_MEASUREMENT_ID", "G-LATENCY")
	t.Setenv("GA_API_SECRET", "secret-latency")

	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(500 * time.Millisecond)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		workerCount:    8,
		queueSize:      256,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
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
	payload := `{"client_id":"bench","events":[{"name":"cli_installed"}]}`

	for i := 0; i < samples; i++ {
		start := time.Now()
		resp, err := client.Post(proxyServer.URL+"/api/telemetry", "application/json", strings.NewReader(payload))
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
	b.Setenv("GA_MEASUREMENT_ID", "G-BENCH")
	b.Setenv("GA_API_SECRET", "secret-bench")

	origOutput := log.Writer()
	log.SetOutput(io.Discard)
	defer log.SetOutput(origOutput)

	gaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(50 * time.Millisecond)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer gaServer.Close()

	processor := newTelemetryProcessor(processorConfig{
		gaEndpoint:     gaServer.URL,
		workerCount:    8,
		queueSize:      256,
		requestTimeout: 2 * time.Second,
		client:         newDefaultHTTPClient(),
	})
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
		defer cancel()
		_ = processor.Shutdown(ctx)
	}()

	payload := []byte(`{"client_id":"bench","events":[{"name":"cli_installed"}]}`)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/telemetry", bytes.NewReader(payload))
		rec := httptest.NewRecorder()
		processor.telemetryHandler(rec, req)
		if rec.Code != http.StatusOK {
			b.Fatalf("expected 200, got %d", rec.Code)
		}
	}
	b.StopTimer()
}
