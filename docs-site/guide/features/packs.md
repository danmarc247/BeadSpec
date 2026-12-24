# Gas City Packs

A pack is a ready-made addition to a [Gas City](./gas-city.md) city: agents, formulas, orders and commands that others wrote for a certain job. One pack brings a team of agents with a fixed way of working, another connects the city to Slack.

Open **Gas City > Packs**. Without a city, choose **Look at the packs** on the setup page.

![The packs of a city and the registry](../../public/screenshots/gas-city-packs.webp)

## Find a pack

The list comes from the public registry at [registry.gascity.com](https://registry.gascity.com). The search also looks into the packs, so “review” finds a pack that has an agent for reviews. Filters show only packs with agents, commands, background services and so on.

The list also contains the packs of your own registries. Open **Registries** to add one with an HTTPS address, a folder or a `registry.toml`. BeadSpec+ lets Gas City read the list before it is saved. Each pack names its registry, and the filter **Registry** shows only the packs of one of them.

Each entry says what the pack adds, and whether something of it runs without being asked: in the background, on a schedule, or as an agent that is always on.

## Before you add one

The page of a pack lists all its parts, and under **What runs on the computer** every command with the time it runs. Read this part first:

- The programs of a pack run **with your rights and without a sandbox**.
- Agents that are always on use your AI account, also when nobody gives them work.
- A background service starts some seconds after the pack was added, even in a paused city.
- “The files are the ones that the registry lists” means that nobody changed them on the way. It does not say that somebody checked them.

Packs **made by Gas City** come from its own repository. All others are **from the community**.

## Packs that no registry lists

**Add from an address or folder…** takes what `gc import add` takes: a repository with https, http, ssh or file, an address such as `git@git.example.org:team/packs.git//review`, or a folder with a `pack.toml`. The change is tried and shown like any other. A folder outside a repository has no versions, and changes in it apply to the city at once. For packs that no registry lists, **Look for an update** asks their repository for something newer.

For a private repository, open **Access to private repositories** and choose **Add access…**. Gas City can use a token, a file with a token, an environment variable, an SSH key or a program. BeadSpec+ writes a token into a file below `~/.gc/pack-tokens` that only your account can read, and gives Gas City the name of the file. The token is never part of a command.

## In this city

The packs of the open city are above the registry, with their version, the rigs they apply to and newer versions. BeadSpec+ asks `gc import check` whether their files are complete. This starts nothing, also in a city that is not running.

| What you see | What it means |
|---|---|
| Its downloaded files are missing | The download folder of Gas City was emptied. The city cannot start like this. |
| Its downloaded files were changed | Somebody or a program wrote into them. Every city on this computer that uses the pack is affected. |
| The list of exact versions is missing | `packs.lock` was deleted or never written. |

**Repair** runs `gc import install`, which downloads the files again and writes the list of versions.

## Add, update and remove

BeadSpec+ changes packs in cities on this computer. For a city on another computer, the page shows the command to copy.

1. When you add a pack, choose whether it applies to the whole city or to one rig, and the version. Packs with a background service are only possible for the whole city.
2. BeadSpec+ copies the settings of the city to a temporary folder, runs the real command there and lets Gas City check the result. The city is not touched. Gas City may download the files of the pack into its own folder for this.
3. You see the command, the differences in `pack.toml`, `city.toml` and `packs.lock`, other packs that change, and everything that starts without being asked. If the city could not start with the change, you see the reason, and the change is not offered.
4. After you confirm, the same command runs in the city, and Gas City checks it again. If something fails, BeadSpec+ puts the three files back.

A running city uses the change after some seconds. If the settings were changed between the preview and your confirmation, nothing runs.

**Undo** puts the three files back as they were, including your comments, which Gas City drops when it writes a file. It is offered for the last change, also after a restart of BeadSpec+, until the files are changed by something else.

After you remove a pack with a background service, its data stays in `.gc/services` in the folder of the city. This can include access keys. Delete it there if you no longer need it.

## Publish a pack

**Publish a pack** makes a publish request for a pack in a local Git checkout. You can set its name, version, label, description and registry. The preview submits nothing. The request is sent after you confirm it.

**Show account and requests** asks the registry who is signed in, and lists your publish requests with their next step, the result of the check and the comments. **Sign in…** opens the sign-in of Gas City in a terminal. Below it are the commands that write and check the `registry.toml` of a team.

::: info What this is based on
The commands were checked with Gas City 1.5.3 on Linux. BeadSpec+'s own changes were tested with a stand-in for `gc` that behaves as recorded, not with a real city.
:::

## Set up GitHub

With the pack `github`, people mention an address such as `@mayor` in a comment on GitHub, and an agent of the city gets the request. After you added the pack, its page shows the remaining steps:

1. **Start the services** shows whether the two services of the pack run, and restarts them. They need `python3` and `openssl`.
2. **Give the city a public address.** GitHub has to reach the service `github-webhook`. The address comes from the platform that hosts Gas City. A city on your own computer has none, and BeadSpec+ does not open one.
3. **Create the GitHub App** opens the setup page of the pack. You confirm the App at GitHub and install it in your repositories.
4. **Connect repositories** takes the repository, the agent, its address in comments and the GitHub names of the people who may give it work. BeadSpec+ writes them to `config/github-intake/rules.toml` of the city and keeps everything else in this file. The agent has to belong to a rig, and all agents of a repository to the same one.

To use an App that exists already, run `gc github import-app` in a terminal. The command takes the webhook secret as an argument, which other programs on the computer can read, so BeadSpec+ does not run it.

::: info What this is based on
Written in December 2026 from the README of the pack 0.1.0 and tested with a stand-in for `gc`. It was not tried with GitHub or with the pack itself.
:::

## What BeadSpec+ requests

Only when you open the page, and without any information about you or your projects:

- the list from `registry.gascity.com` and the lists of your own registries, at most once an hour,
- the files of the listed packs from their public repositories, once for each version. BeadSpec+ reads them and runs nothing. This needs `git`.

Both are kept on your computer, so the page also works without a connection.
