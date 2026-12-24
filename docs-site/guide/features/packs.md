# Gas City Packs

A pack is a ready-made addition to a [Gas City](./gas-city.md) city: agents, formulas, orders and commands that others wrote for a certain job. One pack brings a team of agents with a fixed way of working, another connects the city to Slack.

Open **Gas City > Packs**. Without a city, choose **Look at the packs** on the setup page.

![The packs of a city and the registry](../../public/screenshots/gas-city-packs.webp)

## Find a pack

The list comes from the public registry at [registry.gascity.com](https://registry.gascity.com). The search also looks into the packs, so “review” finds a pack that has an agent for reviews. Filters show only packs with agents, commands, background services and so on.

Each entry says what the pack adds, and whether something of it runs without being asked: in the background, on a schedule, or as an agent that is always on.

## Before you add one

The page of a pack lists all its parts, and under **What runs on the computer** every command with the time it runs. Read this part first:

- The programs of a pack run **with your rights and without a sandbox**.
- Agents that are always on use your AI account, also when nobody gives them work.
- A background service starts some seconds after the pack was added, even in a paused city.
- “The files are the ones that the registry lists” means that nobody changed them on the way. It does not say that somebody checked them.

Packs **made by Gas City** come from its own repository. All others are **from the community**.

## In this city

The packs of the open city are above the registry, with their version, the rigs they apply to and newer versions. BeadSpec asks `gc import check` whether their files are complete. This starts nothing, also in a city that is not running.

| What you see | What it means |
|---|---|
| Its downloaded files are missing | The download folder of Gas City was emptied. The city cannot start like this. |
| Its downloaded files were changed | Somebody or a program wrote into them. Every city on this computer that uses the pack is affected. |
| The list of exact versions is missing | `packs.lock` was deleted or never written. |

`gc import install` repairs all three.

## What BeadSpec requests

Only when you open the page, and without any information about you or your projects:

- the list from `registry.gascity.com`, at most once an hour,
- the files of the listed packs from their public repositories, once for each version. BeadSpec reads them and runs nothing. This needs `git`.

Both are kept on your computer, so the page also works without a connection.
