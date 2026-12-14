package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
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
	maxBodyBytes           = 64 << 10 // 64 KiB
	maxErrorBodyLogBytes   = 4 << 10  // 4 KiB
)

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
	measurementID string
	apiSecret     string
	body          []byte
}

type processorConfig struct {
	gaEndpoint     string
	workerCount    int
	queueSize      int
	requestTimeout time.Duration
	client         *http.Client
}

type telemetryProcessor struct {
	gaEndpoint     string
	requestTimeout time.Duration
	client         *http.Client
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

	workerCtx, cancelWorkers := context.WithCancel(context.Background())
	p := &telemetryProcessor{
		gaEndpoint:     cfg.gaEndpoint,
		requestTimeout: cfg.requestTimeout,
		client:         cfg.client,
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
	gaURL := fmt.Sprintf(
		"%s?measurement_id=%s&api_secret=%s",
		p.gaEndpoint,
		url.QueryEscape(event.measurementID),
		url.QueryEscape(event.apiSecret),
	)

	reqCtx, cancel := context.WithTimeout(p.workerCtx, p.requestTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, gaURL, bytes.NewReader(event.body))
	if err != nil {
		log.Printf("Failed to create GA request: %v", err)
		return
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := p.client.Do(req)
	if err != nil {
		log.Printf("Failed to send to GA: %v", err)
		return
	}
	defer func() {
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
	}()

	if resp.StatusCode >= 400 {
		gaResp, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodyLogBytes))
		log.Printf("GA rejected telemetry request (Status %d): %s", resp.StatusCode, string(gaResp))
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

func (p *telemetryProcessor) telemetryHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}

	measurementID := os.Getenv("GA_MEASUREMENT_ID")
	apiSecret := os.Getenv("GA_API_SECRET")

	if measurementID == "" || apiSecret == "" {
		log.Printf("Warning: GA_MEASUREMENT_ID or GA_API_SECRET not set. Skipping telemetry.")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("OK (Skipped - missing secrets)"))
		return
	}

	// Bound the request body size before reading to protect worker queue memory.
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	defer r.Body.Close()

	body, err := io.ReadAll(r.Body)
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			http.Error(w, "Request Entity Too Large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "Failed to read request body", http.StatusBadRequest)
		return
	}

	enqueued, closed := p.enqueue(telemetryEvent{
		measurementID: measurementID,
		apiSecret:     apiSecret,
		body:          body,
	})
	if !enqueued {
		if closed {
			log.Printf("Warning: Telemetry processor shutting down, dropping event.")
		} else {
			log.Printf("Warning: Telemetry queue full (capacity %d), dropping event.", cap(p.queue))
		}
	}

	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("OK"))
}

func newServer(addr string, processor *telemetryProcessor) *http.Server {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/telemetry", processor.telemetryHandler)

	return &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
}

func run(ctx context.Context, addr string, processor *telemetryProcessor, shutdownTimeout time.Duration) error {
	srv := newServer(addr, processor)

	errCh := make(chan error, 1)
	go func() {
		log.Printf("Listening on %s", addr)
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
		log.Printf("Shutdown signal received, draining server and telemetry queue...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()

		var shutdownErr error
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("HTTP server shutdown error: %v", err)
			shutdownErr = err
		}
		if err := processor.Shutdown(shutdownCtx); err != nil {
			log.Printf("Telemetry worker flush error: %v", err)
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

	processor := newTelemetryProcessor(processorConfig{})
	sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()

	if err := run(sigCtx, ":"+port, processor, defaultShutdownTimeout); err != nil {
		log.Fatal(err)
	}
}
