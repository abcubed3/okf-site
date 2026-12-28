# `okf mcp`

Group: AI & Serving | Aliases: `okf server` | Canonical URL: https://okfgo.dev/docs/cli/mcp/

Serves your OKF knowledge bundle to AI coding agents and MCP clients over Standard I/O or Streamable HTTP. Exposes list_concepts, search_concepts, get_concept, assemble_context, export_agent_skill, and ask_knowledge_base tools. Also invokable as 'okf server'.

## Usage

```bash
okf mcp [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--bundle` | — | `.` | Path to the OKF knowledge bundle directory (or <org>/<bundle> with --remote) |
| `--transport` | — | `stdio` | Transport mode: 'stdio' or 'http' |
| `--bind` | — | `127.0.0.1` | Host or IP address to bind the HTTP transport server |
| `--port` | — | `8080` | Port for HTTP transport server |
| `--token` | — | — | Bearer token for HTTP transport authentication (overrides OKF_MCP_TOKEN) |
| `--remote` | — | `false` | Proxy requests to the hosted MCP server on the OKF Hub |
| `--host` | — | — | OKF Hub host URL (overrides OKF_HUB_HOST and ~/.okf/config.json) |
| `--api-key` | — | — | OKF Hub API Key (overrides OKF_HUB_API_KEY and ~/.okf/config.json) |
| `--otel-endpoint` | — | — | OTLP endpoint URL or host:port for OpenTelemetry traces and metrics |
| `--otel-protocol` | — | — | OTLP transport protocol: 'http/protobuf' or 'grpc' |
| `--otel-service-name` | — | — | OpenTelemetry service.name resource attribute |
| `--otel-insecure` | — | `false` | Allow insecure (non-TLS) OTLP connections |

## Examples

Start local MCP server over stdio:

```bash
okf mcp --bundle ./knowledge --transport stdio
```

Start authenticated HTTP MCP server:

```bash
OKF_MCP_TOKEN=secret okf mcp --bundle ./knowledge --transport http --port 8080
```

Proxy a remote OKF Hub bundle:

```bash
okf mcp --remote --bundle acme/warehouse
```
