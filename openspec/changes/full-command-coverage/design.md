## Context
`tools/exec.rs` already runs a confirmed command here, in WSL or over SSH, without a terminal, and ends everything it started. The window must not be able to send a command line.

## Decisions
1. **Generate from help, review by hand.** `scripts/cli-catalogue` reads the help of each program and joins it with `policy.json`. A command without a policy, a policy without a command, and an unknown value stop the generator. The result is committed, so the app needs neither program to list the commands.
2. **The window sends names and values.** Rust finds the command in the catalogue, checks every flag and value and builds the arguments. A value goes behind `--flag=`, and a positional value that starts with `-` is refused, so a value cannot become a flag.
3. **Two steps for everything but reading.** The preview returns the exact command, where it runs and its risk with a token for these arguments. A flag can raise the risk. It lowers the risk only with an entry of its own (`saferFlags`), as for `gc reload --soft`. The token works once.
4. **Secrets stay out.** A flag that takes a secret is not offered, because other programs on the computer can read arguments. The form says how to enter the secret in the terminal instead.
5. **Terminal commands.** A command that asks questions, opens an editor or never ends is started in the user's terminal, in the same folder. If no terminal is found, the command can be copied.
6. **Versions.** The catalogue names the version it was made from. A different installed version is shown, and the help of the installed program can be read for each command.

## Risks
- Help texts change. The generator has tests for both formats, and the integration check compares the catalogue with the installed programs.
- A generated form is less helpful than a view. Commands that have a view link to it.
