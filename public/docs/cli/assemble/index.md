# okf assemble

> Assemble dynamic context from a concept ID via BFS within token budgets

Builds the directed knowledge graph for an OKF bundle and performs deterministic Breadth-First Search (BFS) starting from <concept-id>, respecting depth, token, and character budgets. Outputs structured XML or Markdown ready for LLM prompts.

## Usage

```bash
okf assemble <concept-id> [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--bundle` | — | `.` | Path to the OKF knowledge bundle directory |
| `--depth` | — | `2` | Maximum depth of link traversal |
| `--max-tokens` | — | `4000` | Maximum token budget for assembled context (0 for unlimited) |
| `--token-encoding` | — | `o200k_base` | Tokenizer encoding: 'o200k_base', 'cl100k_base', or 'heuristic' |
| `--max-chars` | — | `16000` | Maximum character budget for assembled context (0 for unlimited) |
| `--direction` | — | `bidirectional` | Link traversal direction: 'outbound', 'inbound', or 'bidirectional' |
| `--format` | — | `xml` | Output format: 'xml' or 'markdown' |
| `--monitor` | — | `false` | Display visual feedback showing context window consumption |
| `--output` | `-o` | — | Write assembled context to a file path (use '-' for stdout) |
| `--copy` | — | `false` | Copy assembled context to the system clipboard |
| `--remote` | — | `false` | Run assemble in remote tracking mode |

## Examples

### Assemble XML context within a 4,000-token budget

```bash
okf assemble tables/orders --bundle ./knowledge --max-tokens 4000
```

### Assemble Markdown context and copy to clipboard

```bash
okf assemble metrics/mrr --bundle ./knowledge --format markdown --copy
```

### Write outbound context to a file with budget monitor

```bash
okf assemble tables/orders --direction outbound --depth 3 --monitor -o context.xml
```
