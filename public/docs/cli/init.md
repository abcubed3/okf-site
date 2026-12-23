# `okf init`

Group: Authoring & Validation | Canonical URL: https://okfgo.dev/docs/cli/init/

Initializes a new Open Knowledge Format (OKF v0.3) directory structure with a root index.md, starter concept files, and optional okf.yaml and .gitignore files.

## Usage

```bash
okf init [path] [flags]
```

## Flags

| Flag | Shorthand | Default | Description |
| --- | --- | --- | --- |
| `--template` | — | `minimal` | Starter template (minimal, analytics, service) |
| `--title` | — | — | Bundle title for root index.md |
| `--description` | — | — | Bundle description for root index.md |
| `--license` | — | `Apache-2.0` | Bundle license for root index.md |
| `--with-config` | — | `false` | Generate a commented okf.yaml configuration file |
| `--config-only` | — | `false` | Generate only okf.yaml without overwriting bundle Markdown files |
| `--with-gitignore` | — | `false` | Generate a .gitignore file for .okf/, .env, and docs/ |
| `--force` | — | `false` | Overwrite existing files |

## Examples

Create a minimal bundle in ./knowledge:

```bash
okf init ./knowledge
```

Scaffold an analytics bundle with okf.yaml and .gitignore:

```bash
okf init ./knowledge --template analytics --with-config --with-gitignore
```
