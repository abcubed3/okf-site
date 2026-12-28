# AGENTS.md

Instructions for developers and coding agents working in `abcubed3/okf-site`.

## Repository Layout

- Root static site files (`index.html`, `style.css`, `app.js`, `okf-parser.js`, `playground-worker.js`, images, icons) are synced into `public/` for Firebase Hosting via `task sync`.
- `functions/` contains the Go Cloud Run telemetry proxy (`module okfgo-telemetry`, rewritten from `/api/telemetry` in `firebase.json`).
- `scripts/` contains site build and installer fetch scripts (`build-docs.mjs`, `fetch-install.sh`, `test-fetch-install.sh`).
- `.github/workflows/ci.yml` is the reusable CI workflow that validates Go functions, frontend assets, docs builds, Node regression tests, and installer tests on pull requests, pushes to `main`, and prior to Cloud Run / Firebase Hosting deployments.

## Validation Commands (Local & CI Parity)

Run the full validation suite from the repository root before opening or updating a pull request:

```sh
task check
```

`task check` runs the exact `Taskfile.yml` validation tasks executed by `.github/workflows/ci.yml`:

| Taskfile Command | Underlying Command | CI Job |
| --- | --- | --- |
| `task functions:vet` | `cd functions && go vet ./...` | `validate-functions` |
| `task functions:test` | `cd functions && go test ./...` | `validate-functions` |
| `task functions:build` | `cd functions && go build -o /dev/null ./...` | `validate-functions` |
| `task assets:check` | `node --check app.js`, `node --check okf-parser.js`, `node --check playground-worker.js`, `node --check scripts/build-docs.mjs`, and strict byte-for-byte root/WASM-to-`public/` sync check | `validate-assets` |
| `task docs:build` | `node scripts/build-docs.mjs` | `validate-assets` |
| `task site:test` | `node --test` | `validate-assets` |
| `task installer:test` | `bash ./scripts/test-fetch-install.sh` | `validate-assets` |

If `task` (go-task) is not installed in your environment, run each underlying command above directly.

## Other Common Tasks

- `task sync` — sync root site assets and WASM files into `public/`, update `public/install.sh`, and build docs (`node scripts/build-docs.mjs`).
- `task test` — sync assets and run Node regression tests (`node --test`).
- `task serve` — serve the site locally from the repository root.
- `task functions:run` — run the Go telemetry proxy locally on `FUNCTIONS_PORT` (default `9501`).

## Version Control (`jj`)

- `abcubed3/okf-site` uses **colocated Jujutsu (`jj`) + Git** (`.jj/` alongside `.git/`).
- Prefer `jj` over raw `git` (`jj status`, `jj diff`, `jj log`, `jj new`, `jj describe`, `jj commit`, `jj bookmark`, `jj git fetch`, `jj git push`), and always pass `--no-pager` in non-interactive or agent shells.
- Keep `.git/` colocated (do not delete `.git/`); `jj` keeps it synchronized for GitHub Actions and Firebase Hosting workflows.

## Guardrails

- Do not add runtime npm dependencies; keep the static site lightweight with zero external Node packages.
- After modifying root static assets (`index.html`, `style.css`, `app.js`, `okf-parser.js`, `playground-worker.js`, images, or `wasm/`), run `task sync` (or mirror the changes into `public/`) so `task assets:check` passes.
- Keep validation checks strict; do not mask failures with `|| true`.
