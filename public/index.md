# OKF-go

> Turn databases, APIs, and docs into verified Markdown knowledge graphs for AI agents via MCP and Agent Skills. Fast, single-binary Go CLI for the Open Knowledge Format (OKF v0.3).

- Website: https://okfgo.dev/
- LLM Index: https://okfgo.dev/llms.txt
- Full Documentation: https://okfgo.dev/llms-full.txt
- Documentation Hub: https://okfgo.dev/docs/index.md
- CLI Command Reference (20 commands): https://okfgo.dev/docs/cli/index.md
- GitHub: https://github.com/abcubed3/okf

## Quickstart Installation

```bash
curl -sSfL https://okfgo.dev/install.sh | sh
```

Alternative installation via Go (requires Go 1.27+):

```bash
go install github.com/abcubed3/okf/cmd/okf@latest
```

## Core Workflow

1. **Harvest or author**: Run `okf init ./knowledge` or `okf harvest db|openapi|proto|git|web` to generate OKF v0.3 Markdown concepts.
2. **Validate links & trust**: Run `okf lint ./knowledge --strict` to verify frontmatter schemas, provenance, freshness, and relative links.
3. **Serve AI agents**: Run `okf mcp --bundle ./knowledge`, `okf agent setup`, `okf skill export`, or `okf assemble <id>`.

## Site Overview

- **Quickstart — Adopt in 3 commands**: Harvest or author, validate links and trust, and connect OKF to AI agents in 60 seconds.
- **How OKF Works — Plain Markdown & BFS Graph**: Git-native Markdown concepts connected by standard links with deterministic BFS context assembly.
- **CLI Preview — Interactive Terminal**: Preview okf harvest, okf lint, okf skill, okf mcp, and okf ask in the browser.
- **Integrations — MCP, Skills, CI & Docker**: Copy-paste configuration for mcp.json, Agent Skills, GitHub Actions CI, and Docker HTTP MCP.
- **Interactive Concept Parser Playground**: Edit YAML frontmatter and Markdown live to test OKF v0.3 validation, trust tiers, and links.

## User Guides

- [Harvesting Data Guide](https://okfgo.dev/docs/guides/harvesting.md): Extract metadata from Postgres, MySQL, BigQuery, Spanner, OpenAPI, Protobuf, Git, and web docs.
- [Context Assembly Guide](https://okfgo.dev/docs/guides/assembly.md): Assemble deterministic BFS context and configure token-budget controls for AI agents.
- [Model Context Protocol (MCP) Guide](https://okfgo.dev/docs/guides/mcp.md): Serve your OKF bundle to MCP clients over Standard I/O or Streamable HTTP.
- [Inspecting Bundles Guide](https://okfgo.dev/docs/guides/inspect.md): CLI reference for okf inspect summary metrics, trust tiers, and metadata filtering.
- [Authentication Guide](https://okfgo.dev/docs/guides/authentication.md): Authenticate with Google Cloud services like BigQuery and Cloud Spanner.
- [Marketplace Publishing Guide](https://okfgo.dev/docs/guides/marketplace-publishing.md): Publish okf lint to GitHub Marketplace and GitLab CI/CD Catalog.
