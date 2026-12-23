# `okf merge`

Group: Bundle Operations | Canonical URL: https://okfgo.dev/docs/cli/merge/

Combines two OKF knowledge bundles into a single output directory using a deterministic conflict resolution strategy (union, ours, or theirs).

## Usage

```bash
okf merge <bundle-path-source> <bundle-path-target> [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--strategy` | — | `union` | Merge strategy: 'union', 'ours', or 'theirs' |
| `--output` | — | — | Output directory for the merged bundle (defaults to source bundle path) |

## Examples

Merge two bundles into a combined directory:

```bash
okf merge ./knowledge-core ./knowledge-finance --strategy union --output ./knowledge-merged
```
