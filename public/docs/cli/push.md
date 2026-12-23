# `okf push`

Group: OKF Hub | Canonical URL: https://okfgo.dev/docs/cli/push/

Pushes incremental changes from a local OKF bundle directory to an existing bundle on the OKF Hub.

## Usage

```bash
okf push [path] [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--id` | — | — | Canonical Hub bundle ID (<org>/<bundle>) |
| `--host` | — | — | OKF Hub host URL (overrides OKF_HUB_HOST and ~/.okf/config.json) |
| `--api-key` | — | — | OKF Hub API Key (overrides env and config) |

## Examples

Push updates to an existing Hub bundle:

```bash
okf push ./knowledge --id acme/warehouse
```
