# `okf pull`

Group: OKF Hub | Canonical URL: https://okfgo.dev/docs/cli/pull/

Downloads a published OKF bundle from the OKF Hub into your local workspace.

## Usage

```bash
okf pull <uri> [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--host` | — | — | OKF Hub host URL (overrides OKF_HUB_HOST and ~/.okf/config.json) |
| `--api-key` | — | — | OKF Hub API Key (overrides env and config) |

## Examples

Pull a bundle from OKF Hub:

```bash
okf pull acme/warehouse
```
