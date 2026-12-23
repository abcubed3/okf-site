# okf doc

> Compile or locally preview an OKF documentation portal with live reload

Compiles an OKF bundle into a standalone interactive HTML documentation portal with an embedded concept graph visualizer. Use 'okf doc serve' or '--serve' for a local preview server with file watching and live reload.

## Usage

```bash
okf doc [serve] [flags]
```

## Subcommands

| Subcommand | Description |
| --- | --- |
| `okf doc serve` | Build and serve the documentation portal locally with live reload |

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--bundle` | — | `.` | Path to the OKF knowledge bundle directory |
| `--output` | — | `docs` | Output directory for generated documentation portal (temporary directory for 'doc serve') |
| `--serve` | — | `false` | Start a local preview server with live reload after building |
| `--host` | — | `127.0.0.1` | Host or IP address to bind the preview server |
| `--port` | — | `8080` | Port for the preview server |
| `--no-open` | — | `false` | Do not automatically open the browser when serving |
| `--no-watch` | — | `false` | Disable file watching and live reload when serving |

## Examples

### Compile static HTML graph docs

```bash
okf doc --bundle ./knowledge --output ./docs-out
```

### Preview docs locally with live reload

```bash
okf doc serve --bundle ./knowledge --port 8080
```
