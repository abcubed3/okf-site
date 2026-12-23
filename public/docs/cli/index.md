# OKF CLI Commands (20)

> Every subcommand shipped in the single-binary `okf` Go CLI, grouped by workflow.

Canonical URL: https://okfgo.dev/docs/cli/

## Core Workflow

- [`okf harvest`](https://okfgo.dev/docs/cli/harvest.md): Harvest metadata from db, openapi, proto, git, or web
- [`okf assemble`](https://okfgo.dev/docs/cli/assemble.md): Assemble dynamic context from a concept ID via BFS within token budgets
- [`okf doc`](https://okfgo.dev/docs/cli/doc.md): Compile or locally preview an OKF documentation portal with live reload

## Authoring & Validation

- [`okf init`](https://okfgo.dev/docs/cli/init.md): Scaffold a new OKF v0.3 knowledge bundle from embedded templates
- [`okf lint`](https://okfgo.dev/docs/cli/lint.md): Validate an OKF knowledge bundle directory (defaults to '.')
- [`okf inspect`](https://okfgo.dev/docs/cli/inspect.md): Inspect bundle summary metrics or filter concepts as JSON
- [`okf lsp`](https://okfgo.dev/docs/cli/lsp.md): Start the OKF Language Server Protocol implementation

## AI & Serving

- [`okf mcp`](https://okfgo.dev/docs/cli/mcp.md) (aliases: `okf server`): Start the OKF MCP (Model Context Protocol) Server
- [`okf skill`](https://okfgo.dev/docs/cli/skill.md): Manage AI Agent Skills (export bundle to SKILL.md, install official skill)
- [`okf agent`](https://okfgo.dev/docs/cli/agent.md): Configure AI coding agents (install OKF skill and register MCP server)
- [`okf ask`](https://okfgo.dev/docs/cli/ask.md): Ask grounded questions over the OKF knowledge graph

## Bundle Operations

- [`okf sync`](https://okfgo.dev/docs/cli/sync.md): Start the bi-directional knowledge sync daemon
- [`okf export`](https://okfgo.dev/docs/cli/export.md): Export OKF bundles to other structured metadata formats
- [`okf diff`](https://okfgo.dev/docs/cli/diff.md): Compare two OKF bundles for drift
- [`okf merge`](https://okfgo.dev/docs/cli/merge.md): Merge two OKF bundles together

## OKF Hub

- [`okf auth`](https://okfgo.dev/docs/cli/auth.md): Login to the OKF Hub and save API Key locally
- [`okf publish`](https://okfgo.dev/docs/cli/publish.md): Publish an OKF bundle to the Hub
- [`okf push`](https://okfgo.dev/docs/cli/push.md): Push incremental updates to an OKF bundle
- [`okf pull`](https://okfgo.dev/docs/cli/pull.md): Pull an OKF bundle from the Hub
- [`okf search`](https://okfgo.dev/docs/cli/search.md): Search public and private OKF bundles on the Hub
