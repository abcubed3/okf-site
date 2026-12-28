# `okf inspect`

Group: Authoring & Validation | Canonical URL: https://okfgo.dev/docs/cli/inspect/

Loads an OKF bundle and outputs structured JSON summary metrics—including counts by type, status, trust tier, staleness, and custom x-* extension keys—or returns matching concepts when --filter is provided.

## Usage

```bash
okf inspect [flags] [path]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--filter` | — | — | Filter concepts (repeatable, combined with AND): type=<v>, status=<stable\|draft\|deprecated>, trust_tier=<unverified\|machine-confirmed\|human-reviewed>, extension_key=<x-...>, stable, draft, deprecated, unverified, superseded, stale, stale_within_30_days |

## Examples

Print bundle summary metrics as JSON:

```bash
okf inspect ./knowledge
```

List stale or unverified Metric concepts:

```bash
okf inspect --filter type=Metric --filter unverified ./knowledge
```

Find concepts expiring within 30 days:

```bash
okf inspect --filter stale_within_30_days ./knowledge
```
