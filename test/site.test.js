import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import {
    evaluateTrust,
    parseConceptMarkdown,
    parseOKFTimestamp
} from '../okf-parser.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const publicDir = resolve(rootDir, 'public');

const indexHtml = readFileSync(resolve(rootDir, 'index.html'), 'utf8');
const appJs = readFileSync(resolve(rootDir, 'app.js'), 'utf8');

test('parseOKFTimestamp accepts RFC3339, RFC3339Nano, and YYYY-MM-DD and rejects malformed inputs', () => {
    assert.ok(!Number.isNaN(parseOKFTimestamp('2026-08-01T12:00:00Z')));
    assert.ok(!Number.isNaN(parseOKFTimestamp('2026-08-01T12:00:00.123456Z')));
    assert.ok(!Number.isNaN(parseOKFTimestamp('2026-08-01T12:00:00+02:00')));
    assert.ok(!Number.isNaN(parseOKFTimestamp('2026-08-01')));

    assert.ok(Number.isNaN(parseOKFTimestamp('not-a-timestamp')));
    assert.ok(Number.isNaN(parseOKFTimestamp('')));
    assert.ok(Number.isNaN(parseOKFTimestamp('   ')));
    assert.ok(Number.isNaN(parseOKFTimestamp(null)));
    assert.ok(Number.isNaN(parseOKFTimestamp('2026-02-30')));
    assert.ok(Number.isNaN(parseOKFTimestamp('2026-13-01T00:00:00Z')));
});

test('trust-tier evaluation fails closed on malformed generated.at without reporting outdated', () => {
    const md = `---
type: "Metric"
title: "Monthly Recurring Revenue"
description: "Normalized monthly subscription revenue."
generated:
  by: "agent/v1"
  at: "not-a-timestamp"
verified:
  - by: "human:alice"
    at: "2026-11-18T12:00:00Z"
---
# MRR
`;
    const parsed = parseConceptMarkdown(md);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.trust.trustTier, 'unverified');
    assert.equal(parsed.trust.hasOutdatedVerifications, false);
    assert.equal(parsed.trust.invalidGeneratedAt, true);
    assert.equal(parsed.trust.currentEntries.length, 0);
    assert.ok(parsed.trust.displayText.startsWith('unverified'));
    assert.ok(parsed.trust.displayText.includes('generated.at'));
    assert.ok(!parsed.trust.displayText.includes('outdated: verified.at < generated.at'));
});

test('trust-tier evaluation fails closed on inline malformed generated.at', () => {
    const md = `---
type: "Metric"
title: "MRR"
description: "Revenue"
generated: { by: "agent/v1", at: "not a timestamp" }
verified:
  - by: "human:alice"
    at: "2026-11-18T12:00:00Z"
---
Body
`;
    const parsed = parseConceptMarkdown(md);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.trust.trustTier, 'unverified');
    assert.equal(parsed.trust.hasOutdatedVerifications, false);
    assert.equal(parsed.trust.invalidGeneratedAt, true);
    assert.ok(!parsed.trust.displayText.includes('outdated: verified.at < generated.at'));
});

test('trust-tier evaluation preserves valid, boundary, outdated, and absent generated.at cases', () => {
    // Absent generated.at: all non-empty verified entries are current
    const absentGen = evaluateTrust([{ by: 'human:alice', at: null }], null);
    assert.equal(absentGen.trustTier, 'human-reviewed');
    assert.equal(absentGen.hasOutdatedVerifications, false);
    assert.equal(absentGen.displayText, 'human-reviewed (human:alice)');

    // Non-human actor -> machine-confirmed
    const machine = evaluateTrust(
        [{ by: 'process:ci-bot', at: '2026-08-01T12:15:00Z' }],
        '2026-08-01T12:00:00Z'
    );
    assert.equal(machine.trustTier, 'machine-confirmed');
    assert.equal(machine.hasOutdatedVerifications, false);

    // Exact boundary: verified.at == generated.at -> current
    const equalBoundary = evaluateTrust(
        [{ by: 'human:alice', at: '2026-08-01T12:00:00Z' }],
        '2026-08-01T12:00:00Z'
    );
    assert.equal(equalBoundary.trustTier, 'human-reviewed');
    assert.equal(equalBoundary.hasOutdatedVerifications, false);

    // Outdated: verified.at < generated.at
    const outdated = evaluateTrust(
        [{ by: 'human:alice', at: '2026-08-01T11:00:00Z' }],
        '2026-08-01T12:00:00Z'
    );
    assert.equal(outdated.trustTier, 'unverified');
    assert.equal(outdated.hasOutdatedVerifications, true);
    assert.equal(outdated.displayText, 'unverified (outdated: verified.at < generated.at)');

    // Valid generated.at but missing verified.at -> unverified, not outdated
    const missingVerAt = evaluateTrust(
        [{ by: 'human:alice', at: null }],
        '2026-08-01T12:00:00Z'
    );
    assert.equal(missingVerAt.trustTier, 'unverified');
    assert.equal(missingVerAt.hasOutdatedVerifications, false);
    assert.ok(!missingVerAt.displayText.includes('outdated: verified.at < generated.at'));

    // No verified entries -> plain unverified
    const none = evaluateTrust([], '2026-08-01T12:00:00Z');
    assert.equal(none.trustTier, 'unverified');
    assert.equal(none.displayText, 'unverified');
});

test('default playground example in index.html parses as valid human-reviewed OKF v0.3', () => {
    const match = indexHtml.match(/<textarea[^>]*id="playground-textarea"[^>]*>([\s\S]*?)<\/textarea>/);
    assert.ok(match, 'playground textarea should exist in index.html');
    const parsed = parseConceptMarkdown(match[1]);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.statusType, 'success');
    assert.equal(parsed.trust.trustTier, 'human-reviewed');
    assert.equal(parsed.inferredId, 'metrics/monthly_recurring_revenue_mrr');
});

test('missing frontmatter and missing type return error states', () => {
    const noFm = parseConceptMarkdown('# Just markdown');
    assert.equal(noFm.ok, false);
    assert.equal(noFm.statusType, 'error');

    const noType = parseConceptMarkdown('---\ntitle: "No Type"\n---\nBody');
    assert.equal(noType.ok, false);
    assert.equal(noType.statusType, 'error');
});

test('Docker Compose MCP snippet includes --bind 0.0.0.0, --transport http, --port 8080, and OKF_MCP_TOKEN placeholder', () => {
    const integrationSnippetsMatch = appJs.match(/const\s+integrationSnippets\s*=\s*\{([\s\S]*?)\n\s*\};/);
    assert.ok(integrationSnippetsMatch, 'integrationSnippets should exist in app.js');
    const dockerBlockMatch = integrationSnippetsMatch[1].match(/docker:\s*\{[\s\S]*?code:\s*`([\s\S]*?)`\s*\}/);
    assert.ok(dockerBlockMatch, 'docker integration snippet should exist in app.js');
    const snippet = dockerBlockMatch[1];

    assert.match(snippet, /--transport(?:["']?,\s*["']?|\s+)http/, 'snippet must include --transport http');
    assert.match(snippet, /--bind(?:["']?,\s*["']?|\s+)0\.0\.0\.0/, 'snippet must include --bind 0.0.0.0');
    assert.match(snippet, /--port(?:["']?,\s*["']?|\s+)8080/, 'snippet must include --port 8080');
    assert.match(snippet, /environment:\s*\n\s+(?:-\s*)?OKF_MCP_TOKEN/, 'snippet must configure OKF_MCP_TOKEN under environment');
    assert.match(snippet, /\$\{OKF_MCP_TOKEN(?::-change-me)?\}|change-me/, 'OKF_MCP_TOKEN must use a placeholder rather than a hardcoded secret');
});

test('Go install hint states requires Go 1.27+', () => {
    assert.ok(appJs.includes('requires Go 1.27+'), 'app.js must state requires Go 1.27+');
    assert.ok(!appJs.includes('Go 1.24+'), 'app.js must not reference outdated Go 1.24+');
});

test('all local assets referenced by index.html and app.js exist in root and public/', () => {
    const localAssets = new Set();
    const localRoutes = new Set();

    // Local href/src attributes in index.html
    for (const match of indexHtml.matchAll(/(?:href|src)="([^"]+)"/g)) {
        const ref = match[1];
        if (ref.startsWith('#') || ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('mailto:')) {
            continue;
        }
        const normalized = ref.replace(/^\.?\//, '');
        if (!normalized) {
            continue;
        }
        if (normalized.endsWith('/')) {
            localRoutes.add(normalized);
            continue;
        }
        localAssets.add(normalized);
    }

    // Same-origin og:image / meta URLs pointing to https://okfgo.dev/<asset>
    for (const match of indexHtml.matchAll(/content="https:\/\/okfgo\.dev\/([^"]+)"/g)) {
        localAssets.add(match[1]);
    }

    // Local ES module imports in app.js
    for (const match of appJs.matchAll(/import\s+[\s\S]*?\s+from\s+["'](\.\/[^"']+)["']/g)) {
        localAssets.add(match[1].replace(/^\.\//, ''));
    }

    assert.ok(localAssets.has('okf_concept_visual.jpg'), 'index.html should reference okf_concept_visual.jpg');
    assert.ok(localAssets.has('okf-parser.js'), 'app.js should import okf-parser.js');

    for (const route of localRoutes) {
        const routeIndexPath = resolve(publicDir, route, 'index.html');
        assert.ok(existsSync(routeIndexPath), `Missing public/ route index: ${route}index.html`);
    }

    for (const asset of localAssets) {
        const rootPath = resolve(rootDir, asset);
        const publicPath = resolve(publicDir, asset);
        assert.ok(existsSync(rootPath), `Missing root asset: ${asset}`);
        assert.ok(existsSync(publicPath), `Missing public/ asset: ${asset}`);
        assert.deepEqual(
            readFileSync(publicPath),
            readFileSync(rootPath),
            `public/${asset} is out of sync with root ${asset}`
        );
    }

    // Verify okf_concept_visual.jpg is a valid JPEG header
    const jpgBytes = readFileSync(resolve(publicDir, 'okf_concept_visual.jpg'));
    assert.ok(jpgBytes.length > 1000, 'okf_concept_visual.jpg should be non-empty');
    assert.equal(jpgBytes[0], 0xff);
    assert.equal(jpgBytes[1], 0xd8);
    assert.equal(jpgBytes[2], 0xff);
});

const localWorkflowUsesRe = /^\.\/\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/;
const pinnedUsesRe = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*@[0-9a-f]{40}\s+#\s+v\d+/;

function validateWorkflowUsesSpec(spec, baseDir = rootDir) {
    if (spec.startsWith('./')) {
        const segments = spec.split('/');
        if (segments.includes('..') || !localWorkflowUsesRe.test(spec)) {
            return {
                ok: false,
                reason: `invalid local workflow reference: ${spec}`
            };
        }
        const workflowsDir = resolve(baseDir, '.github/workflows');
        const targetPath = resolve(baseDir, spec);
        if (dirname(targetPath) !== workflowsDir || !existsSync(targetPath) || !statSync(targetPath).isFile()) {
            return {
                ok: false,
                reason: `local workflow target does not exist: ${spec}`
            };
        }
        return { ok: true };
    }

    const refPath = spec.split('@')[0];
    if (refPath.split('/').includes('..') || !pinnedUsesRe.test(spec)) {
        return {
            ok: false,
            reason: `unpinned action reference: ${spec}`
        };
    }

    return { ok: true };
}

test('validateWorkflowUsesSpec accepts pinned actions and existing local workflows and rejects unsafe references', () => {
    // Valid pinned external actions and external reusable workflows
    assert.equal(
        validateWorkflowUsesSpec('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1').ok,
        true
    );
    assert.equal(
        validateWorkflowUsesSpec('owner/repo/.github/workflows/ci.yml@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v1.0.0').ok,
        true
    );

    // Valid local reusable workflow that exists in .github/workflows/
    assert.equal(
        validateWorkflowUsesSpec('./.github/workflows/ci.yml').ok,
        true
    );

    // Floating tags (external actions and external reusable workflows)
    assert.equal(
        validateWorkflowUsesSpec('actions/setup-node@v4').ok,
        false
    );
    assert.equal(
        validateWorkflowUsesSpec('owner/repo/.github/workflows/ci.yml@main').ok,
        false
    );

    // Missing version comments
    assert.equal(
        validateWorkflowUsesSpec('actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce').ok,
        false
    );

    // Missing local workflow file
    assert.equal(
        validateWorkflowUsesSpec('./.github/workflows/does-not-exist.yml').ok,
        false
    );

    // Traversal paths and paths outside .github/workflows/
    assert.equal(
        validateWorkflowUsesSpec('./.github/workflows/../dependabot.yml').ok,
        false
    );
    assert.equal(
        validateWorkflowUsesSpec('../.github/workflows/ci.yml').ok,
        false
    );
    assert.equal(
        validateWorkflowUsesSpec('./scripts/ci.yml').ok,
        false
    );
    assert.equal(
        validateWorkflowUsesSpec('./.github/workflows/sub/ci.yml').ok,
        false
    );
});

test('all GitHub Actions in workflows are pinned to 40-char commit SHAs with version comments or call existing local workflows', () => {
    const workflowsDir = resolve(rootDir, '.github/workflows');
    const workflowFiles = readdirSync(workflowsDir)
        .filter((name) => /\.ya?ml$/i.test(name))
        .sort()
        .map((name) => `.github/workflows/${name}`);

    assert.ok(workflowFiles.length > 0, '.github/workflows/ should contain at least one workflow file');
    assert.ok(workflowFiles.includes('.github/workflows/ci.yml'), '.github/workflows/ci.yml should be audited');

    for (const relPath of workflowFiles) {
        const content = readFileSync(resolve(rootDir, relPath), 'utf8');
        const usesLines = content
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => /^(?:-\s+)?uses:\s+/.test(line));

        assert.ok(usesLines.length > 0, `${relPath} should contain at least one uses: step`);
        for (const line of usesLines) {
            const spec = line.replace(/^(?:-\s+)?uses:\s+/, '').trim();
            const result = validateWorkflowUsesSpec(spec, rootDir);
            assert.ok(
                result.ok,
                `${relPath} has ${result.reason}`
            );
        }
        assert.ok(
            !content.includes('raw.githubusercontent.com/abcubed3/okf/main/install.sh'),
            `${relPath} must not curl install.sh from floating main branch`
        );
    }
});

test('installer.lock pins a 40-char commit SHA and 64-char SHA-256 digest', () => {
    const manifestPath = resolve(rootDir, 'installer.lock');
    assert.ok(existsSync(manifestPath), 'installer.lock must exist');
    const content = readFileSync(manifestPath, 'utf8');
    const entries = Object.fromEntries(
        content
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line && !line.startsWith('#'))
            .map((line) => {
                const idx = line.indexOf('=');
                assert.ok(idx > 0, `Malformed line in installer.lock: ${line}`);
                return [line.slice(0, idx), line.slice(idx + 1)];
            })
    );

    assert.equal(entries.OKF_REPO, 'abcubed3/okf');
    assert.match(entries.OKF_SHA, /^[0-9a-f]{40}$/, 'OKF_SHA must be a 40-char lowercase hex commit SHA');
    assert.match(entries.OKF_SHA256, /^[0-9a-f]{64}$/, 'OKF_SHA256 must be a 64-char lowercase hex SHA-256 digest');
});

test('.github/dependabot.yml monitors github-actions on a weekly schedule', () => {
    const dependabotPath = resolve(rootDir, '.github/dependabot.yml');
    assert.ok(existsSync(dependabotPath), '.github/dependabot.yml must exist');
    const content = readFileSync(dependabotPath, 'utf8');
    assert.match(content, /^version:\s*2\b/m);
    assert.match(content, /package-ecosystem:\s*["']?github-actions["']?/);
    assert.match(content, /directory:\s*["']?\/["']?/);
    assert.match(content, /interval:\s*["']?weekly["']?/);
});

test('index.html retains the https://okfgo.dev/install.sh install command', () => {
    assert.ok(
        indexHtml.includes('curl -sSfL https://okfgo.dev/install.sh | sh'),
        'index.html must keep the hosted https://okfgo.dev/install.sh install command'
    );
});

test('all 30 HTML pages in public/ use native <dialog> overlays, ARIA combobox, live result count, and label-in-name close button', async () => {
    const { readdirSync } = await import('node:fs');
    const { join } = await import('node:path');

    function collectHtmlFiles(dir) {
        const out = [];
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const fullPath = join(dir, entry.name);
            if (entry.isDirectory()) {
                out.push(...collectHtmlFiles(fullPath));
            } else if (entry.isFile() && entry.name.endsWith('.html')) {
                out.push(fullPath);
            }
        }
        return out;
    }

    const htmlFiles = collectHtmlFiles(publicDir);
    assert.equal(htmlFiles.length, 30, `Expected 30 HTML pages in public/, found ${htmlFiles.length}`);

    for (const filePath of htmlFiles) {
        const html = readFileSync(filePath, 'utf8');
        assert.match(
            html,
            /<dialog[^>]*id="search-modal"[^>]*aria-label="Search OKFgo documentation"[^>]*>/,
            `${filePath} must use native <dialog id="search-modal">`
        );
        assert.doesNotMatch(
            html,
            /<div[^>]*id="search-modal"/,
            `${filePath} must not use div#search-modal`
        );
        assert.match(
            html,
            /<dialog[^>]*id="mobile-drawer"[^>]*aria-label="Mobile Navigation"[^>]*>/,
            `${filePath} must use native <dialog id="mobile-drawer">`
        );
        assert.doesNotMatch(
            html,
            /id="mobile-drawer-backdrop"|<aside[^>]*id="mobile-drawer"/,
            `${filePath} must not use legacy mobile-drawer-backdrop or aside#mobile-drawer`
        );
        assert.match(
            html,
            /<input[^>]*id="search-modal-input"[^>]*role="combobox"[^>]*aria-autocomplete="list"[^>]*aria-controls="search-results"[^>]*aria-expanded="true"[^>]*>/,
            `${filePath} must configure #search-modal-input as an ARIA combobox`
        );
        assert.match(
            html,
            /<button[^>]*id="search-esc-btn"[^>]*><span>Close<\/span><kbd aria-hidden="true">Esc<\/kbd><\/button>/,
            `${filePath} must include visible Close text with hidden Esc keycap on #search-esc-btn`
        );
        assert.match(
            html,
            /<span[^>]*id="search-result-count"[^>]*aria-live="polite"[^>]*aria-atomic="true"[^>]*>/,
            `${filePath} must configure #search-result-count as a polite atomic live region`
        );
    }
});

test('app.js and style.css implement native dialog lifecycle, valid listbox option ownership, and visible search input focus', () => {
    const styleCss = readFileSync(resolve(rootDir, 'style.css'), 'utf8');

    assert.match(appJs, /searchModal\.showModal\(/, 'app.js must open search modal via showModal()');
    assert.match(appJs, /searchModal\.close\(/, 'app.js must close search modal via close()');
    assert.match(appJs, /mobileDrawer\.showModal\(/, 'app.js must open mobile drawer via showModal()');
    assert.match(appJs, /mobileDrawer\.close\(/, 'app.js must close mobile drawer via close()');
    assert.match(appJs, /setAttribute\('aria-activedescendant'/, 'app.js must update aria-activedescendant');
    assert.match(appJs, /groupEl\.setAttribute\('role',\s*'group'\)/, 'app.js must render search groups with role="group"');
    assert.match(appJs, /link\.setAttribute\('role',\s*'option'\)/, 'app.js must render direct option links');
    assert.match(appJs, /link\.setAttribute\('tabindex',\s*'-1'\)/, 'app.js must set tabindex="-1" on search options');
    assert.doesNotMatch(appJs, /search-group-list/, 'app.js must not wrap listbox options in ul.search-group-list');

    const searchInputRule = styleCss.match(/\.search-input\s*\{[^}]*\}/);
    assert.ok(searchInputRule, 'style.css must define .search-input');
    assert.doesNotMatch(searchInputRule[0], /outline:\s*none/, '.search-input must not set outline: none');
    assert.match(styleCss, /\.search-input-row:has\(\.search-input:focus-visible\)/, 'style.css must style focused .search-input-row');
    assert.match(styleCss, /\.search-input:focus-visible/, 'style.css must define .search-input:focus-visible fallback');
    assert.match(styleCss, /dialog\.search-modal-dialog::backdrop/, 'style.css must style search modal ::backdrop');
    assert.match(styleCss, /dialog\.mobile-drawer-dialog::backdrop/, 'style.css must style mobile drawer ::backdrop');
});

test('app.js auto-loads WASM for #playground hash, #playground= permalink, hashchange, scroll, and interaction', () => {
    const restoreBlockMatch = appJs.match(/restoreFromUrlHash\(\)\.then\(\(restoredFromHash\)\s*=>\s*\{([\s\S]*?)\n\s*\}\);/);
    assert.ok(restoreBlockMatch, 'restoreFromUrlHash().then block should exist in app.js');
    const restoreBlock = restoreBlockMatch[1];

    assert.ok(appJs.includes("const playgroundSection = document.getElementById('playground');"), 'app.js must query #playground section for scroll observation');
    assert.match(
        appJs,
        /function\s+shouldAutoLoadWasmForHash\s*\(\)\s*\{[\s\S]*?hash\s*===\s*'#playground'\s*\|\|\s*hash\.startsWith\('#playground='\)/,
        'shouldAutoLoadWasmForHash must check both #playground and #playground='
    );
    assert.match(
        restoreBlock,
        /if\s*\(\s*restoredFromHash\s*\|\|\s*shouldAutoLoadWasmForHash\(\)\s*\)\s*\{\s*ensureWasmWorker\(\);/,
        'restoreFromUrlHash block must call ensureWasmWorker() for restoredFromHash or shouldAutoLoadWasmForHash()'
    );
    assert.match(
        restoreBlock,
        /else\s+if\s*\(\s*playgroundSection\s*&&\s*'IntersectionObserver'\s+in\s+window\s*\)\s*\{[\s\S]*?new\s+IntersectionObserver\([\s\S]*?rootMargin:\s*'250px 0px'[\s\S]*?observe\(playgroundSection\)/,
        'restoreFromUrlHash block must observe playgroundSection with IntersectionObserver (250px rootMargin)'
    );
    assert.match(
        appJs,
        /window\.addEventListener\('hashchange',\s*\(\)\s*=>\s*\{[\s\S]*?hash\.startsWith\('#playground='\)[\s\S]*?ensureWasmWorker\(\)[\s\S]*?hash\s*===\s*'#playground'[\s\S]*?ensureWasmWorker\(\)/,
        'hashchange listener must trigger ensureWasmWorker() for #playground and #playground='
    );
    assert.ok(appJs.includes("playgroundTextarea.addEventListener('focus', ensureWasmWorker)"), 'playground textarea focus must trigger ensureWasmWorker');
    assert.match(appJs, /playgroundTextarea\.addEventListener\('input',\s*\(\)\s*=>\s*\{\s*ensureWasmWorker\(\);/, 'playground textarea input must trigger ensureWasmWorker');
});

test('app.js splits WASM init and parse timeouts and allows retrying after transient timeout', () => {
    const initTimeoutMatch = appJs.match(/const\s+WASM_INIT_TIMEOUT_MS\s*=\s*(\d+);/);
    const parseTimeoutMatch = appJs.match(/const\s+WASM_PARSE_TIMEOUT_MS\s*=\s*(\d+);/);
    assert.ok(initTimeoutMatch, 'WASM_INIT_TIMEOUT_MS must be defined in app.js');
    assert.ok(parseTimeoutMatch, 'WASM_PARSE_TIMEOUT_MS must be defined in app.js');
    assert.ok(Number(initTimeoutMatch[1]) >= 20000, 'WASM_INIT_TIMEOUT_MS must be >= 20000ms for slow links');
    assert.equal(Number(parseTimeoutMatch[1]), 5000, 'WASM_PARSE_TIMEOUT_MS must remain 5000ms');
    assert.ok(!appJs.includes('const WASM_TIMEOUT_MS'), 'legacy combined WASM_TIMEOUT_MS should be replaced');
    assert.match(appJs, /if\s*\(\(state\.engineMode\s*===\s*'fallback'\s*&&\s*!state\.wasmCanRetry\)/, 'ensureWasmWorker should allow retrying when wasmCanRetry is true');
    assert.match(appJs, /WASM_INIT_TIMEOUT_MS[\s\S]*?retryable:\s*true/, 'init timeout fallback must be retryable');
});

async function runWorkerInitWithContentType(contentType) {
    const workerSrc = readFileSync(resolve(rootDir, 'playground-worker.js'), 'utf8');
    let messageHandler = null;
    const postedMessages = [];
    let fetchCalls = 0;
    let instantiateStreamingCalls = 0;
    let instantiateCalls = 0;
    let arrayBufferCalls = 0;

    const sandbox = {
        console,
        setTimeout,
        clearTimeout,
        Date,
        Promise,
        JSON,
        Error,
        ArrayBuffer,
        Uint8Array,
        importScripts: () => {
            sandbox.Go = class MockGo {
                constructor() {
                    this.importObject = { env: {} };
                }
                run() {
                    sandbox.okfParseAndAssemble = () => JSON.stringify({ ok: true });
                    sandbox.okfWasmInfo = () => JSON.stringify({ version: '0.3.0-test' });
                    return new Promise(() => {});
                }
            };
        },
        fetch: async () => {
            fetchCalls += 1;
            return {
                ok: true,
                status: 200,
                statusText: 'OK',
                headers: {
                    get(name) {
                        return name.toLowerCase() === 'content-type' ? contentType : null;
                    },
                },
                async arrayBuffer() {
                    arrayBufferCalls += 1;
                    return new Uint8Array([0x00, 0x61, 0x73, 0x6d]).buffer;
                },
            };
        },
        WebAssembly: {
            async instantiateStreaming(resp, importObject) {
                instantiateStreamingCalls += 1;
                assert.ok(resp);
                assert.ok(importObject);
                return { instance: { mock: 'streaming' } };
            },
            async instantiate(bytes, importObject) {
                instantiateCalls += 1;
                assert.ok(bytes instanceof ArrayBuffer);
                assert.ok(importObject);
                return { instance: { mock: 'buffered' } };
            },
        },
        self: {
            addEventListener(event, handler) {
                if (event === 'message') {
                    messageHandler = handler;
                }
            },
            postMessage(msg) {
                postedMessages.push(msg);
            },
        },
    };
    sandbox.globalThis = sandbox;

    vm.runInNewContext(workerSrc, sandbox, { filename: 'playground-worker.js' });
    assert.equal(typeof messageHandler, 'function', 'worker must register a message listener');

    await messageHandler({
        data: {
            type: 'init',
            wasmUrl: './wasm/okf-playground.wasm',
            execUrl: './wasm/wasm_exec.js',
        },
    });

    return {
        postedMessages,
        fetchCalls,
        instantiateStreamingCalls,
        instantiateCalls,
        arrayBufferCalls,
    };
}

test('playground-worker.js issues a single fetch and uses arrayBuffer + instantiate when content-type is application/octet-stream', async () => {
    const res = await runWorkerInitWithContentType('application/octet-stream');
    assert.equal(res.fetchCalls, 1, 'must issue at most 1 fetch request');
    assert.equal(res.instantiateStreamingCalls, 0, 'must not call instantiateStreaming without application/wasm MIME type');
    assert.equal(res.arrayBufferCalls, 1, 'must read response via arrayBuffer()');
    assert.equal(res.instantiateCalls, 1, 'must call WebAssembly.instantiate()');
    assert.ok(res.postedMessages.some((m) => m.type === 'ready'), 'worker must post ready message');
});

test('playground-worker.js issues a single fetch and uses instantiateStreaming when content-type includes application/wasm', async () => {
    const res = await runWorkerInitWithContentType('application/wasm; charset=utf-8');
    assert.equal(res.fetchCalls, 1, 'must issue exactly 1 fetch request');
    assert.equal(res.instantiateStreamingCalls, 1, 'must call instantiateStreaming for application/wasm');
    assert.equal(res.arrayBufferCalls, 0, 'must not call arrayBuffer() when streaming');
    assert.equal(res.instantiateCalls, 0, 'must not call WebAssembly.instantiate() when streaming');
    assert.ok(res.postedMessages.some((m) => m.type === 'ready'), 'worker must post ready message');
});

test('public/app.js and public/playground-worker.js stay byte-for-byte synced with root files', () => {
    for (const file of ['app.js', 'playground-worker.js']) {
        assert.deepEqual(
            readFileSync(resolve(publicDir, file)),
            readFileSync(resolve(rootDir, file)),
            `public/${file} must match root ${file}`
        );
    }
});

test('app.js has no static external URL imports and loads Firebase dynamically in initFirebaseAnalytics', () => {
    const staticExternalImports = appJs.match(/^\s*import\b(?!\s*\()[^;]*?["']https?:\/\/[^"']+["']/gm) || [];
    assert.deepEqual(
        staticExternalImports,
        [],
        `app.js must not contain static http(s) imports: ${staticExternalImports.join(', ')}`
    );

    const initFnMatch = appJs.match(/async\s+function\s+initFirebaseAnalytics\s*\(\)\s*\{[\s\S]*?\n\s*\}/);
    assert.ok(initFnMatch, 'initFirebaseAnalytics() should exist in app.js');
    const initFnBody = initFnMatch[0];
    assert.match(
        initFnBody,
        /import\(\s*["']https:\/\/www\.gstatic\.com\/firebasejs\/[^"']+\/firebase-app\.js["']\s*\)/,
        'initFirebaseAnalytics() must dynamically import firebase-app.js'
    );
    assert.match(
        initFnBody,
        /import\(\s*["']https:\/\/www\.gstatic\.com\/firebasejs\/[^"']+\/firebase-analytics\.js["']\s*\)/,
        'initFirebaseAnalytics() must dynamically import firebase-analytics.js'
    );
});

test('build-docs.mjs generates public/index.md and all 29 docs Markdown mirrors', async () => {
    const { readdirSync } = await import('node:fs');
    const { join } = await import('node:path');

    const commands = JSON.parse(readFileSync(resolve(rootDir, 'content', 'cli-commands.json'), 'utf8'));
    const expectedGuideSlugs = [
        'harvesting',
        'assembly',
        'mcp',
        'inspect',
        'authentication',
        'marketplace-publishing',
        'mcp-apps-plan'
    ];

    const rootIndexMdPath = resolve(publicDir, 'index.md');
    assert.ok(existsSync(rootIndexMdPath), 'public/index.md must exist');
    const rootIndexMd = readFileSync(rootIndexMdPath, 'utf8');
    assert.match(rootIndexMd, /^# OKF-go/m, 'public/index.md must start with # OKF-go heading');
    assert.ok(rootIndexMd.includes('https://okfgo.dev/llms.txt'), 'public/index.md must link to llms.txt');
    assert.ok(rootIndexMd.includes('curl -sSfL https://okfgo.dev/install.sh | sh'), 'public/index.md must include quickstart install command');

    function collectMdFiles(dir) {
        const out = [];
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const fullPath = join(dir, entry.name);
            if (entry.isDirectory()) {
                out.push(...collectMdFiles(fullPath));
            } else if (entry.isFile() && entry.name.endsWith('.md')) {
                out.push(fullPath);
            }
        }
        return out;
    }

    const docsMdFiles = collectMdFiles(resolve(publicDir, 'docs'));
    const expectedTotalDocsMd = 29 + commands.length + expectedGuideSlugs.length;
    assert.equal(
        docsMdFiles.length,
        expectedTotalDocsMd,
        `Expected ${expectedTotalDocsMd} .md files under public/docs/ (29 mirrors + ${commands.length + expectedGuideSlugs.length} companion index.md files), found ${docsMdFiles.length}`
    );

    assert.ok(existsSync(resolve(publicDir, 'docs', 'index.md')), 'public/docs/index.md must exist');
    assert.ok(existsSync(resolve(publicDir, 'docs', 'cli', 'index.md')), 'public/docs/cli/index.md must exist');

    for (const cmd of commands) {
        const mdPath = resolve(publicDir, 'docs', 'cli', `${cmd.name}.md`);
        assert.ok(existsSync(mdPath), `Missing CLI Markdown mirror: public/docs/cli/${cmd.name}.md`);
        const content = readFileSync(mdPath, 'utf8');
        assert.ok(content.includes(`# \`okf ${cmd.name}\``), `${mdPath} must include command heading`);
        assert.ok(content.includes(cmd.usage), `${mdPath} must include command usage`);
    }

    for (const slug of expectedGuideSlugs) {
        const mdPath = resolve(publicDir, 'docs', 'guides', `${slug}.md`);
        assert.ok(existsSync(mdPath), `Missing guide Markdown mirror: public/docs/guides/${slug}.md`);
        const content = readFileSync(mdPath, 'utf8');
        assert.ok(content.trim().length > 100, `${mdPath} must contain non-empty Markdown content`);
    }
});

test('public/llms.txt and public/llms-full.txt follow discovery requirements and size budget', () => {
    const commands = JSON.parse(readFileSync(resolve(rootDir, 'content', 'cli-commands.json'), 'utf8'));
    const llmsPath = resolve(publicDir, 'llms.txt');
    const llmsFullPath = resolve(publicDir, 'llms-full.txt');

    assert.ok(existsSync(llmsPath), 'public/llms.txt must exist');
    assert.ok(existsSync(llmsFullPath), 'public/llms-full.txt must exist');

    const llmsTxt = readFileSync(llmsPath, 'utf8');
    assert.match(llmsTxt, /^# OKF-go\n/, 'llms.txt must start with H1 title');
    assert.match(llmsTxt, /^> .+/m, 'llms.txt must include blockquote project summary');
    assert.ok(llmsTxt.includes('curl -sSfL https://okfgo.dev/install.sh | sh'), 'llms.txt must include quickstart install command');
    assert.ok(llmsTxt.includes('https://okfgo.dev/llms-full.txt'), 'llms.txt must link to /llms-full.txt');
    assert.ok(llmsTxt.includes('https://okfgo.dev/index.md'), 'llms.txt must link to /index.md');
    assert.ok(llmsTxt.includes('https://okfgo.dev/docs/index.md'), 'llms.txt must link to /docs/index.md');
    assert.ok(llmsTxt.includes('https://okfgo.dev/docs/cli/index.md'), 'llms.txt must link to /docs/cli/index.md');

    for (const cmd of commands) {
        assert.ok(
            llmsTxt.includes(`https://okfgo.dev/docs/cli/${cmd.name}.md`),
            `llms.txt must link to /docs/cli/${cmd.name}.md`
        );
    }

    const publicGuides = ['harvesting', 'assembly', 'mcp', 'inspect', 'authentication', 'marketplace-publishing'];
    for (const slug of publicGuides) {
        assert.ok(
            llmsTxt.includes(`https://okfgo.dev/docs/guides/${slug}.md`),
            `llms.txt must link to /docs/guides/${slug}.md`
        );
    }

    const optionalIdx = llmsTxt.indexOf('## Optional');
    const planIdx = llmsTxt.indexOf('https://okfgo.dev/docs/guides/mcp-apps-plan.md');
    assert.ok(optionalIdx > 0, 'llms.txt must include an ## Optional section');
    assert.ok(planIdx > optionalIdx, 'mcp-apps-plan.md must be placed under ## Optional in llms.txt');

    const llmsFullTxt = readFileSync(llmsFullPath, 'utf8');
    const llmsFullBytes = Buffer.byteLength(llmsFullTxt, 'utf8');
    assert.ok(llmsFullBytes > 10 * 1024, 'llms-full.txt should contain substantial documentation');
    assert.ok(llmsFullBytes < 150 * 1024, `llms-full.txt must stay under 150 KB (got ${llmsFullBytes} bytes)`);

    for (const cmd of commands) {
        assert.ok(llmsFullTxt.includes(`## \`okf ${cmd.name}\``), `llms-full.txt must include okf ${cmd.name}`);
    }
    for (const slug of publicGuides) {
        assert.ok(
            llmsFullTxt.includes(`https://okfgo.dev/docs/guides/${slug}.md`),
            `llms-full.txt must include public guide ${slug}`
        );
    }
    assert.ok(
        !llmsFullTxt.includes('docs/guides/mcp-apps-plan.md'),
        'llms-full.txt must exclude internal planning document mcp-apps-plan.md'
    );
});

test('public/sitemap.xml and robots.txt expose all 30 canonical HTML URLs', () => {
    const commands = JSON.parse(readFileSync(resolve(rootDir, 'content', 'cli-commands.json'), 'utf8'));
    const robotsRoot = readFileSync(resolve(rootDir, 'robots.txt'), 'utf8');
    const robotsPublic = readFileSync(resolve(publicDir, 'robots.txt'), 'utf8');
    assert.equal(robotsPublic, robotsRoot, 'public/robots.txt must match root robots.txt');
    assert.match(robotsRoot, /^Sitemap:\s*https:\/\/okfgo\.dev\/sitemap\.xml$/m, 'robots.txt must declare Sitemap URL');

    const sitemapPath = resolve(publicDir, 'sitemap.xml');
    assert.ok(existsSync(sitemapPath), 'public/sitemap.xml must exist');
    const xml = readFileSync(sitemapPath, 'utf8');

    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'sitemap.xml must start with XML declaration');
    assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), 'sitemap.xml must use sitemaps.org schema');
    assert.ok(xml.trim().endsWith('</urlset>'), 'sitemap.xml must close </urlset>');

    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.equal(locs.length, 30, `sitemap.xml must list 30 URLs, found ${locs.length}`);
    assert.equal(new Set(locs).size, 30, 'sitemap.xml URLs must be unique');

    const expectedLocs = [
        'https://okfgo.dev/',
        'https://okfgo.dev/docs/',
        'https://okfgo.dev/docs/cli/',
        ...commands.map((c) => `https://okfgo.dev/docs/cli/${c.name}/`),
        'https://okfgo.dev/docs/guides/harvesting/',
        'https://okfgo.dev/docs/guides/assembly/',
        'https://okfgo.dev/docs/guides/mcp/',
        'https://okfgo.dev/docs/guides/inspect/',
        'https://okfgo.dev/docs/guides/authentication/',
        'https://okfgo.dev/docs/guides/marketplace-publishing/',
        'https://okfgo.dev/docs/guides/mcp-apps-plan/'
    ];
    for (const url of expectedLocs) {
        assert.ok(locs.includes(url), `sitemap.xml must include ${url}`);
    }
});

test('index.html and all 29 generated docs HTML pages emit canonical and alternate markdown <link> tags', async () => {
    const { readdirSync } = await import('node:fs');
    const { join, relative } = await import('node:path');

    assert.match(
        indexHtml,
        /<link\s+rel="canonical"\s+href="https:\/\/okfgo\.dev\/"\s*>/,
        'index.html must include canonical link for https://okfgo.dev/'
    );
    assert.match(
        indexHtml,
        /<link\s+rel="alternate"\s+type="text\/markdown"\s+title="OKF-go LLM index"\s+href="https:\/\/okfgo\.dev\/llms\.txt"\s*>/,
        'index.html must include alternate text/markdown link to https://okfgo.dev/llms.txt'
    );

    function collectHtmlFiles(dir) {
        const out = [];
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const fullPath = join(dir, entry.name);
            if (entry.isDirectory()) {
                out.push(...collectHtmlFiles(fullPath));
            } else if (entry.isFile() && entry.name.endsWith('.html')) {
                out.push(fullPath);
            }
        }
        return out;
    }

    const docsHtmlFiles = collectHtmlFiles(resolve(publicDir, 'docs'));
    assert.equal(docsHtmlFiles.length, 29, `Expected 29 HTML pages under public/docs/, found ${docsHtmlFiles.length}`);

    for (const filePath of docsHtmlFiles) {
        const html = readFileSync(filePath, 'utf8');
        const rel = relative(publicDir, filePath).replace(/\\/g, '/');
        const expectedCanonical = `https://okfgo.dev/${rel.replace(/index\.html$/, '')}`;
        assert.ok(
            html.includes(`<link rel="canonical" href="${expectedCanonical}">`),
            `${rel} must emit canonical link ${expectedCanonical}`
        );

        const altMatch = html.match(/<link rel="alternate" type="text\/markdown" title="[^"]+" href="https:\/\/okfgo\.dev(\/docs\/[^"]+\.md)">/);
        assert.ok(altMatch, `${rel} must emit alternate text/markdown link`);
        const mdTargetPath = resolve(publicDir, altMatch[1].replace(/^\//, ''));
        assert.ok(existsSync(mdTargetPath), `${rel} alternate markdown target ${altMatch[1]} must exist`);
    }
});

test('firebase.json configures discovery headers and MIME types while preserving existing rules', () => {
    const firebaseConfig = JSON.parse(readFileSync(resolve(rootDir, 'firebase.json'), 'utf8'));
    const hosting = firebaseConfig.hosting;
    assert.equal(hosting.public, 'public');
    assert.equal(hosting.cleanUrls, true);

    const headerMap = new Map(
        hosting.headers.map((entry) => [
            entry.source,
            Object.fromEntries(entry.headers.map((h) => [h.key, h.value]))
        ])
    );

    // Preserved rules
    assert.equal(headerMap.get('/install.sh')?.['Content-Type'], 'text/plain; charset=utf-8');
    assert.equal(headerMap.get('**/*.wasm')?.['Content-Type'], 'application/wasm');
    assert.ok(headerMap.get('**/wasm_exec.js')?.['Cache-Control']);
    assert.ok(
        hosting.rewrites.some((r) => r.source === '/api/telemetry' && r.run?.serviceId === 'telemetry'),
        'firebase.json must preserve /api/telemetry Cloud Run rewrite'
    );

    // Discovery headers on / and /docs/**
    for (const source of ['/', '/docs/**']) {
        const headers = headerMap.get(source);
        assert.ok(headers, `firebase.json must configure headers for ${source}`);
        assert.equal(headers['X-Llms-Txt'], 'https://okfgo.dev/llms.txt');
        assert.ok(headers.Link.includes('<https://okfgo.dev/llms.txt>; rel="llms-txt"'));
        assert.ok(headers.Link.includes('rel="alternate"; type="text/markdown"'));
    }

    // Content-Type rules for discovery files
    assert.equal(headerMap.get('/llms.txt')?.['Content-Type'], 'text/plain; charset=utf-8');
    assert.equal(headerMap.get('/llms-full.txt')?.['Content-Type'], 'text/plain; charset=utf-8');
    assert.equal(headerMap.get('**/*.md')?.['Content-Type'], 'text/markdown; charset=utf-8');
    assert.equal(headerMap.get('/sitemap.xml')?.['Content-Type'], 'application/xml; charset=utf-8');
});

test('all 7 guides and 20 CLI pages include TOC, Copy as Markdown, pagination, GitHub edit links, and companion index.md files', () => {
    const guides = [
        { file: 'harvesting.md', slug: 'harvesting', shortTitle: 'Harvesting Data' },
        { file: 'assembly.md', slug: 'assembly', shortTitle: 'Context Assembly' },
        { file: 'mcp.md', slug: 'mcp', shortTitle: 'Model Context Protocol (MCP)' },
        { file: 'inspect.md', slug: 'inspect', shortTitle: 'Inspecting Bundles' },
        { file: 'authentication.md', slug: 'authentication', shortTitle: 'Authentication' },
        { file: 'MARKETPLACE_PUBLISHING.md', slug: 'marketplace-publishing', shortTitle: 'Marketplace Publishing' },
        { file: 'mcp-apps-plan.md', slug: 'mcp-apps-plan', shortTitle: 'MCP Apps Interactive UI Plan' }
    ];

    for (let i = 0; i < guides.length; i++) {
        const g = guides[i];
        const htmlPath = resolve(publicDir, 'docs', 'guides', g.slug, 'index.html');
        const mdPath = resolve(publicDir, 'docs', 'guides', g.slug, 'index.md');
        const srcMdPath = resolve(rootDir, 'content', 'guides', g.file);

        assert.ok(existsSync(htmlPath), `Missing guide HTML: ${htmlPath}`);
        assert.ok(existsSync(mdPath), `Missing companion guide Markdown: ${mdPath}`);
        assert.equal(
            readFileSync(mdPath, 'utf8'),
            readFileSync(srcMdPath, 'utf8'),
            `Companion index.md for ${g.slug} must match content/guides/${g.file}`
        );

        const html = readFileSync(htmlPath, 'utf8');
        assert.match(html, /class="docs-layout docs-layout--with-toc"/, `${g.slug} must use 3-column TOC layout`);
        assert.match(html, /<aside class="docs-toc" aria-label="On this page">/, `${g.slug} must render desktop right-rail TOC`);
        assert.match(html, /<details class="docs-toc-mobile">/, `${g.slug} must render collapsible mobile TOC drawer`);
        assert.ok(
            html.includes(`data-markdown-url="/docs/guides/${g.slug}/index.md"`),
            `${g.slug} must include Copy as Markdown button pointing to its index.md`
        );
        assert.ok(html.includes('Copy as Markdown'), `${g.slug} must display Copy as Markdown label`);

        const expectedEditUrl = `https://github.com/abcubed3/okf/blob/main/docs/${g.file}`;
        assert.ok(html.includes(`href="${expectedEditUrl}"`), `${g.slug} must link to ${expectedEditUrl}`);
        assert.ok(html.includes('Edit this page on GitHub'), `${g.slug} must include Edit this page on GitHub label`);

        // Verify unique heading IDs on the page
        const headingIds = Array.from(html.matchAll(/<h[1-4]\s+id="([^"]+)"/g), (m) => m[1]);
        assert.equal(new Set(headingIds).size, headingIds.length, `${g.slug} must deduplicate repeated heading IDs`);

        // Verify sequential pagination
        if (i === 0) {
            assert.doesNotMatch(html, /class="docs-pagination-card docs-pagination-prev"/, 'first guide must omit Previous');
        } else {
            const prev = guides[i - 1];
            assert.ok(
                html.includes(`href="/docs/guides/${prev.slug}/" class="docs-pagination-card docs-pagination-prev"`),
                `${g.slug} must link Previous to ${prev.slug}`
            );
        }
        if (i === guides.length - 1) {
            assert.doesNotMatch(html, /class="docs-pagination-card docs-pagination-next"/, 'last guide must omit Next');
        } else {
            const next = guides[i + 1];
            assert.ok(
                html.includes(`href="/docs/guides/${next.slug}/" class="docs-pagination-card docs-pagination-next"`),
                `${g.slug} must link Next to ${next.slug}`
            );
        }
    }

    const commands = JSON.parse(readFileSync(resolve(rootDir, 'content', 'cli-commands.json'), 'utf8'));
    assert.equal(commands.length, 20, 'Expected 20 CLI commands');
    const cliEditUrl = 'https://github.com/abcubed3/okf-site/blob/main/content/cli-commands.json';

    for (let i = 0; i < commands.length; i++) {
        const cmd = commands[i];
        const htmlPath = resolve(publicDir, 'docs', 'cli', cmd.name, 'index.html');
        const mdPath = resolve(publicDir, 'docs', 'cli', cmd.name, 'index.md');

        assert.ok(existsSync(htmlPath), `Missing CLI HTML: ${htmlPath}`);
        assert.ok(existsSync(mdPath), `Missing companion CLI Markdown: ${mdPath}`);

        const md = readFileSync(mdPath, 'utf8');
        assert.ok(md.startsWith(`# okf ${cmd.name}\n`), `${cmd.name}/index.md must start with # okf ${cmd.name}`);
        assert.ok(md.includes('## Usage'), `${cmd.name}/index.md must include ## Usage`);
        assert.ok(md.includes('## Flags'), `${cmd.name}/index.md must include ## Flags`);
        assert.ok(md.includes(cmd.usage), `${cmd.name}/index.md must include command usage`);
        if (cmd.subcommands && cmd.subcommands.length) {
            assert.ok(md.includes('## Subcommands'), `${cmd.name}/index.md must include ## Subcommands`);
        }
        if (cmd.examples && cmd.examples.length) {
            assert.ok(md.includes('## Examples'), `${cmd.name}/index.md must include ## Examples`);
        }

        const html = readFileSync(htmlPath, 'utf8');
        assert.match(html, /class="docs-layout docs-layout--with-toc"/, `okf ${cmd.name} must use 3-column TOC layout`);
        assert.match(html, /<aside class="docs-toc" aria-label="On this page">/, `okf ${cmd.name} must render desktop right-rail TOC`);
        assert.match(html, /<details class="docs-toc-mobile">/, `okf ${cmd.name} must render collapsible mobile TOC drawer`);
        assert.ok(
            html.includes(`data-markdown-url="/docs/cli/${cmd.name}/index.md"`),
            `okf ${cmd.name} must include Copy as Markdown button pointing to its index.md`
        );
        assert.ok(html.includes(`href="${cliEditUrl}"`), `okf ${cmd.name} must link to ${cliEditUrl}`);

        if (i === 0) {
            assert.doesNotMatch(html, /class="docs-pagination-card docs-pagination-prev"/, 'first CLI command must omit Previous');
        } else {
            const prev = commands[i - 1];
            assert.ok(
                html.includes(`href="/docs/cli/${prev.name}/" class="docs-pagination-card docs-pagination-prev"`),
                `okf ${cmd.name} must link Previous to okf ${prev.name}`
            );
        }
        if (i === commands.length - 1) {
            assert.doesNotMatch(html, /class="docs-pagination-card docs-pagination-next"/, 'last CLI command must omit Next');
        } else {
            const next = commands[i + 1];
            assert.ok(
                html.includes(`href="/docs/cli/${next.name}/" class="docs-pagination-card docs-pagination-next"`),
                `okf ${cmd.name} must link Next to okf ${next.name}`
            );
        }
    }

    const searchIndexBytes = readFileSync(resolve(publicDir, 'search-index.json')).length;
    assert.ok(searchIndexBytes < 150 * 1024, `public/search-index.json must stay under 150 KB (got ${searchIndexBytes} bytes)`);
});

test('app.js implements Copy as Markdown caching/fallback and TOC IntersectionObserver scroll-spy', () => {
    assert.match(appJs, /const\s+markdownCache\s*=\s*new\s+Map\(\)/, 'app.js must cache fetched Markdown in memory');
    assert.match(appJs, /\.btn-copy-markdown/, 'app.js must bind Copy as Markdown buttons');
    assert.match(appJs, /Copied!/, 'app.js must show Copied! feedback');
    assert.match(appJs, /Copy failed/, 'app.js must show fallback error feedback when fetch fails');
    assert.match(appJs, /Clipboard blocked/, 'app.js must show fallback error feedback when clipboard is blocked');
    assert.match(appJs, /new\s+IntersectionObserver\(/, 'app.js must register IntersectionObserver for TOC scroll-spy');
    assert.match(appJs, /\.docs-toc-link\[data-toc-target\]/, 'app.js must track docs TOC links');
});

