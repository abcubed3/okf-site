# `okf harvest`

Group: Core Workflow | Canonical URL: https://okfgo.dev/docs/cli/harvest/

Extracts schemas, APIs, Protobuf definitions, Git repository structures, or web documentation into linked OKF v0.3 Markdown concept files. Supports optional Gemini AI enrichment to draft business descriptions.

## Usage

```bash
okf harvest <type> [flags]
```

## Subcommands

| Subcommand | Description |
| --- | --- |
| `okf harvest db` | Harvest table and column metadata from PostgreSQL, MySQL, BigQuery, or Cloud Spanner |
| `okf harvest openapi` | Harvest endpoints and schemas from an OpenAPI YAML/JSON specification |
| `okf harvest proto` | Harvest services and messages from .proto files |
| `okf harvest git` | Harvest concepts from a local Git repository |
| `okf harvest web` | Crawl and harvest documentation pages from a starting URL |

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--output` | — | `concepts` | Output directory for generated concepts (all harvest subcommands) |
| `--dry-run` | — | `false` | Preview harvest file actions without creating directories or writing files |
| `--force` | — | `false` | Overwrite existing concept files without skipping |
| `--ai-enrich` | — | `false` | Use AI (Gemini) to generate business descriptions or extract frontmatter |
| `--model` | — | `gemini-2.5-flash` | Gemini model to use for curation |
| `--api-key` | — | — | Gemini API key (overrides GEMINI_API_KEY env var) |
| `--driver` | — | — | [db] Database driver: 'postgres', 'spanner', 'bigquery', or 'mysql' |
| `--conn` | — | — | [db] Database connection string or GCP project ID |
| `--dataset` | — | — | [db] BigQuery dataset qualifier (required for bigquery) |
| `--schema` | — | — | [db] Database schema or database name (defaults to 'public' for postgres) |
| `--spec` | — | — | [openapi] Path to OpenAPI specification file (YAML/JSON) |
| `--path` | — | — | [proto] Path to .proto file or directory containing .proto files |
| `--repo` | — | `.` | [git] Path to the local git repository |
| `--url` | — | — | [web] Starting URL to crawl (e.g., https://docs.example.com) |
| `--depth` | — | `1` | [web] Maximum crawl depth |

## Examples

Harvest tables from PostgreSQL:

```bash
okf harvest db --driver postgres --conn "$DATABASE_URL" --output ./knowledge/tables
```

Harvest an OpenAPI spec with AI descriptions:

```bash
okf harvest openapi --spec ./openapi.yaml --output ./knowledge/apis --ai-enrich
```

Harvest a local Git repository:

```bash
okf harvest git --repo . --output ./knowledge
```

Harvest web docs up to depth 2:

```bash
okf harvest web --url https://docs.example.com --depth 2 --output ./knowledge/web
```
