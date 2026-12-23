# `okf search`

Group: OKF Hub | Canonical URL: https://okfgo.dev/docs/cli/search/

Queries the OKF Hub catalog for public and private knowledge bundles by keyword or tag.

## Usage

```bash
okf search [query] [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--tag` | — | — | Filter search by tag |
| `--host` | — | — | OKF Hub host URL (overrides OKF_HUB_HOST and ~/.okf/config.json) |
| `--api-key` | — | — | OKF Hub API Key |

## Examples

Search OKF Hub bundles by keyword:

```bash
okf search billing
```

Filter Hub search by tag:

```bash
okf search --tag analytics
```
