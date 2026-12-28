# `okf export`

Group: Bundle Operations | Canonical URL: https://okfgo.dev/docs/cli/export/

Converts an OKF knowledge bundle into JSON-LD (Schema.org / Linked Data) or delegates to Agent Skill export (SKILL.md).

## Usage

```bash
okf export <type> [flags]
```

## Subcommands

| Subcommand | Description |
| --- | --- |
| `okf export jsonld` | Export bundle concepts and relationships as a JSON-LD file |
| `okf export skill` | Export bundle as an Agent Skill SKILL.md (alias: agent-skill) |

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--bundle` | — | `.` | [jsonld] Path to the OKF knowledge bundle directory |
| `--output` | — | `schema.jsonld` | [jsonld] Output path for the generated JSON-LD schema file |

## Examples

Export a bundle to JSON-LD:

```bash
okf export jsonld --bundle ./knowledge --output schema.jsonld
```

Export a bundle to SKILL.md:

```bash
okf export skill --bundle ./knowledge --output SKILL.md
```
