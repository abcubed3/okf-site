/* global Go, importScripts, okfParseAndAssemble, okfWasmInfo */

'use strict';

let isReady = false;
let initPromise = null;

async function initWasm(wasmUrl, execUrl) {
    if (isReady) return;
    if (initPromise) return initPromise;

    initPromise = (async () => {
        if (typeof WebAssembly === 'undefined') {
            throw new Error('WebAssembly is not supported in this browser.');
        }

        importScripts(execUrl || './wasm/wasm_exec.js');
        const go = new Go();
        const url = wasmUrl || './wasm/okf-playground.wasm';

        let instance;
        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                const resp = await fetch(url);
                if (!resp.ok) {
                    throw new Error(`Failed to fetch WASM binary (${resp.status} ${resp.statusText})`);
                }
                const result = await WebAssembly.instantiateStreaming(resp, go.importObject);
                instance = result.instance;
            } catch (_) {
                // Fallback when local dev servers serve .wasm without application/wasm MIME type
                const resp = await fetch(url);
                if (!resp.ok) {
                    throw new Error(`Failed to fetch WASM binary (${resp.status} ${resp.statusText})`);
                }
                const bytes = await resp.arrayBuffer();
                const result = await WebAssembly.instantiate(bytes, go.importObject);
                instance = result.instance;
            }
        } else {
            const resp = await fetch(url);
            if (!resp.ok) {
                throw new Error(`Failed to fetch WASM binary (${resp.status} ${resp.statusText})`);
            }
            const bytes = await resp.arrayBuffer();
            const result = await WebAssembly.instantiate(bytes, go.importObject);
            instance = result.instance;
        }

        // Start the Go runtime (it blocks on select{} so do not await go.run).
        go.run(instance).catch((err) => {
            isReady = false;
            self.postMessage({ type: 'fatal', error: err ? String(err) : 'WASM runtime exited unexpectedly' });
        });

        // Wait briefly for Go main() to register global bridge functions.
        const start = Date.now();
        while (typeof globalThis.okfParseAndAssemble !== 'function') {
            if (Date.now() - start > 3000) {
                throw new Error('Timed out waiting for okfParseAndAssemble WASM bridge registration.');
            }
            await new Promise((resolve) => setTimeout(resolve, 10));
        }

        isReady = true;
        let info = { version: '0.3.0' };
        if (typeof globalThis.okfWasmInfo === 'function') {
            try {
                info = JSON.parse(globalThis.okfWasmInfo());
            } catch (_) {
                // ignore
            }
        }
        self.postMessage({ type: 'ready', info });
    })();

    return initPromise;
}

self.addEventListener('message', async (event) => {
    const msg = event.data || {};

    if (msg.type === 'init') {
        try {
            await initWasm(msg.wasmUrl, msg.execUrl);
        } catch (err) {
            self.postMessage({
                type: 'init-error',
                error: err && err.message ? err.message : String(err),
            });
        }
        return;
    }

    if (msg.type === 'parse') {
        const id = msg.id;
        try {
            if (!isReady) {
                await initWasm(msg.wasmUrl, msg.execUrl);
            }
            const rawResult = globalThis.okfParseAndAssemble(JSON.stringify(msg.payload || {}));
            const parsed = JSON.parse(rawResult);
            self.postMessage({ type: 'result', id, data: parsed });
        } catch (err) {
            self.postMessage({
                type: 'parse-error',
                id,
                error: err && err.message ? err.message : String(err),
            });
        }
    }
});
