# `okf auth`

Group: OKF Hub | Canonical URL: https://okfgo.dev/docs/cli/auth/

Authenticates the CLI with the OKF Hub and saves credentials locally in ~/.okf/config.json for publish, push, pull, search, and remote MCP operations.

## Usage

```bash
okf auth login [flags]
```

## Subcommands

| Subcommand | Description |
| --- | --- |
| `okf auth login` | Save an OKF Hub API key via interactive prompt or --token flag |

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--token` | — | — | [login] OKF Hub API Key (if you prefer not to use the interactive prompt) |

## Examples

Authenticate interactively:

```bash
okf auth login
```

Authenticate non-interactively in CI:

```bash
okf auth login --token "$OKF_HUB_API_KEY"
```
