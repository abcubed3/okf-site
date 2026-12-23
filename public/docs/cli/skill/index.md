# okf skill

> Manage AI Agent Skills (export bundle to SKILL.md, install official skill)

Compiles an OKF knowledge bundle into a portable SKILL.md for coding agents or installs the official OKF authoring skill into your workspace for Claude Code, Cursor, Antigravity, or generic .agents/ directories.

## Usage

```bash
okf skill <subcommand> [flags]
```

## Subcommands

| Subcommand | Description |
| --- | --- |
| `okf skill export` | Compile an OKF bundle into a domain-specific SKILL.md file |
| `okf skill install` | Install the official OKF authoring skill into your workspace (alias: init) |

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--bundle` | — | `.` | [export] Path to the OKF knowledge bundle directory |
| `--output` | — | `SKILL.md` | [export] Output path for the generated SKILL.md file |
| `--name` | — | — | [export] Name of the skill (default inferred from bundle directory) |
| `--desc` | — | — | [export] Description for agent skill activation |
| `--tags` | — | — | [export] Comma-separated tag filter |
| `--types` | — | — | [export] Comma-separated type filter |
| `--no-attestations` | — | `false` | [export] Exclude attested computations section |
| `--dir` | — | — | [install] Explicit target directory to install skill |
| `--platform` | — | `agents` | [install] Target agent platform: 'agents', 'antigravity', 'claude', or 'cursor' |

## Examples

### Install the official OKF skill for your workspace

```bash
okf skill install
```

### Compile a bundle into a domain SKILL.md

```bash
okf skill export --bundle ./knowledge --output .agents/skills/warehouse/SKILL.md --name warehouse
```
