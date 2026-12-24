# The lists of commands

`src-tauri/src/cli/gc.json` and `openspec.json` hold every command of both programs. They are generated from the help of the installed programs and from `scripts/cli-catalogue/policy/*.json`, which is written by hand.

```bash
node scripts/cli-catalogue/cli.ts          # write the lists
node scripts/cli-catalogue/cli.ts --check  # fail when they do not match the installed programs
```

## After a new version of gc or OpenSpec

1. Install the version and run the script. It stops with a list of everything that does not fit: commands without an entry, entries without a command, flags that are gone, and usage lines it cannot read.
2. Add an entry for each new command. The fields are explained in `parse.ts`. Use the source of the program for the risk, because the help does not always name every effect.
3. Set `needs` for values that the program insists on, although its usage line calls them optional. Run the command without them and without a terminal to find out. `gc <command> --json-schema` tells whether `--json` is supported.
4. Run the live test with a throwaway city:

```bash
BEADSPEC_TEST_CLI_CITY=/path/to/city cargo test --lib real_city_lists -- --ignored
```

It also takes an address such as `ssh://host/path/to/city`.

## Rules

- Only commands in the lists can run. The window sends names and values, and Rust builds the arguments.
- A flag that takes a secret is listed in `secretFlags` and never offered, because arguments are visible to other programs.
- Commands of packs depend on the city. `packs.rs` reads them from the help of its `gc` and checks each one again before it runs.
