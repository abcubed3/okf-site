# `okf diff`

Group: Bundle Operations | Canonical URL: https://okfgo.dev/docs/cli/diff/

Compares two OKF bundle directories and reports added, removed, and modified concepts so teams can review metadata drift across environments or branches.

## Usage

```bash
okf diff <bundle-path-a> <bundle-path-b>
```

## Flags

This command takes no command-specific flags. Pass `--help` for usage details.

## Examples

Compare two local bundle snapshots:

```bash
okf diff ./knowledge-prev ./knowledge-next
```
