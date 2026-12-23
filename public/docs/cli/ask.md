# `okf ask`

Group: AI & Serving | Canonical URL: https://okfgo.dev/docs/cli/ask/

Selects relevant seed concepts from your OKF bundle, assembles bounded BFS graph context, and answers natural-language questions using Gemini with source citations and freshness metadata.

## Usage

```bash
okf ask "<question>" [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--bundle` | — | `.` | Path to the OKF knowledge bundle directory |
| `--seed` | — | — | Explicit seed concept ID |
| `--depth` | — | `2` | Graph traversal depth |
| `--max-chars` | — | `16000` | Maximum character budget |
| `--model` | — | — | Gemini model name |
| `--api-key` | — | — | Gemini API key |
| `--raw` | — | `false` | Output only raw answer without metadata headers |

## Examples

Ask a grounded question over ./knowledge:

```bash
okf ask "How do we calculate monthly recurring revenue?" --bundle ./knowledge
```

Anchor the answer to a specific seed concept:

```bash
okf ask "Which tables join to orders?" --bundle ./knowledge --seed tables/orders --raw
```
