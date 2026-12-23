# `okf lint`

Group: Authoring & Validation | Canonical URL: https://okfgo.dev/docs/cli/lint/

Validates OKF v0.3 frontmatter schemas, provenance, freshness dates, and relative Markdown links across a bundle. Supports optional in-place v0.3 migration and strict warning enforcement for CI.

## Usage

```bash
okf lint [path] [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--strict` | — | `false` | Treat validation warnings as errors |
| `--migrate-v03` | — | `false` | Migrate bundle in-place to OKF v0.3 conformance before linting |
| `--dry-run` | — | `false` | Preview --migrate-v03 changes without writing files to disk |
| `--host` | — | — | OKF Hub host URL for remote resolution (overrides OKF_HUB_HOST and ~/.okf/config.json) |
| `--api-key` | — | — | OKF Hub API Key for remote resolution |

## Examples

Validate a local bundle:

```bash
okf lint ./knowledge
```

Enforce strict validation in CI:

```bash
okf lint ./knowledge --strict
```

Preview OKF v0.3 migration without writing files:

```bash
okf lint ./knowledge --migrate-v03 --dry-run
```
