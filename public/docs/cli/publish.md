# `okf publish`

Group: OKF Hub | Canonical URL: https://okfgo.dev/docs/cli/publish/

Packages and publishes a validated OKF knowledge bundle to the OKF Hub under a canonical <org>/<bundle> identifier.

## Usage

```bash
okf publish [path] [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--id` | — | — | Canonical Hub bundle ID (<org>/<bundle>) |
| `--host` | — | — | OKF Hub host URL (overrides OKF_HUB_HOST and ~/.okf/config.json) |
| `--api-key` | — | — | OKF Hub API Key (overrides env and config) |

## Examples

Publish ./knowledge to OKF Hub:

```bash
okf publish ./knowledge --id acme/warehouse
```
