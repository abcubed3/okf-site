# `okf sync`

Group: Bundle Operations | Canonical URL: https://okfgo.dev/docs/cli/sync/

Synchronizes OKF concepts with external knowledge sources defined in okf.yaml. Can run once, preview changes with --dry-run, or run continuously as a background daemon.

## Usage

```bash
okf sync [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--bundle` | — | `.` | Path to the OKF knowledge bundle directory |
| `--config` | — | `okf.yaml` | Path to the sync configuration file |
| `--daemon` | — | `false` | Run continuously as a daemon |
| `--interval` | — | `300` | Sync interval in seconds (when running as daemon) |
| `--dry-run` | — | `false` | Preview sync actions without writing to remote APIs or local files |

## Examples

Preview a one-shot sync:

```bash
okf sync --bundle ./knowledge --config okf.yaml --dry-run
```

Run sync continuously every 5 minutes:

```bash
okf sync --bundle ./knowledge --daemon --interval 300
```
