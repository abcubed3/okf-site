# okf agent

> Configure AI coding agents (install OKF skill and register MCP server)

Automates onboarding for Claude Code, Claude Desktop, Cursor, and Antigravity by installing the OKF Agent Skill and registering the okf mcp server entry in the agent's MCP configuration file.

## Usage

```bash
okf agent setup [flags]
```

## Subcommands

| Subcommand | Description |
| --- | --- |
| `okf agent setup` | Install OKF Agent Skill files and register the MCP server for target agents |

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--agent` | — | `auto` | Target agent(s): claude, claude-desktop, cursor, antigravity, auto (comma-separated or repeated) |
| `--bundle` | — | `.` | Path to local OKF bundle directory, or <org>/<bundle> when --remote is set |
| `--remote` | — | `false` | Register a remote OKF Hub bundle via okf mcp --remote |
| `--scope` | — | `project` | Configuration scope: 'project' or 'global' |
| `--server-name` | — | `okf-knowledge` | Server key name under mcpServers |
| `--dry-run` | — | `false` | Print planned changes without writing to disk |
| `--skill-only` | — | `false` | Only install Agent Skill files; skip MCP configuration |
| `--mcp-only` | — | `false` | Only update MCP configuration; skip Agent Skill installation |
| `--no-backup` | — | `false` | Do not create a .bak backup before modifying existing MCP config files |

## Examples

### Auto-detect agents and configure project skill + MCP

```bash
okf agent setup --bundle ./knowledge
```

### Preview Cursor and Claude setup without modifying files

```bash
okf agent setup --agent claude,cursor --bundle ./knowledge --dry-run
```
