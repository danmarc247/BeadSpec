# Chat from Slack and Discord

People can write to the agents of a Gas City from Slack or Discord, and the agents can answer there. BeadSpec+ explains what it is good for and sets up Slack step by step. For Discord, it shows the way and leaves the commands to you.

It is optional and off at first. Switch it on in **Settings → Your view → Chat from Slack and Discord**, below Gas City. The city then has the tab **Chat**.

![The chat of a city, with Slack connected](../../public/screenshots/gas-city-chat.webp)

## What it is good for

| Use | What it takes |
|---|---|
| **Ask how the work is going**, also from a phone | Mention the bot in a channel it was invited to. The default agent answers. |
| **Answer an agent that waits** | The instructions of the agent have to tell it to ask in the channel. Questions in [Needs you](./needs-you.md) stay as they are. |
| **Give a channel its own agent** | One agent per channel. It gets every message there. |
| **Let others follow the progress** | An agent has to be told what to post and when, for example with an order. |
| **Start a fix with a command** | Discord only, and it needs a public address. |

If you work alone at the computer of the city, you do not need it. **Needs you** shows the same questions, and chat adds a service, two tokens and a way for others to give work to the agents.

## Who can write to the agents

- **Everyone in a connected channel**, also guests. Every message there goes to the agent of the channel.
- **Everyone who can mention the bot** in another channel it is in. The mention goes to the default agent.

The Slack pack has no list of allowed people, so the members of the channels decide. Start with a private channel that has few members. Agents act on what they read: they can change code, close issues and use up paid tokens. The provider of the AI model gets the text of the messages.

## Slack

BeadSpec+ uses the pack [Slack Channel](https://github.com/gastownhall/gascity-packs/tree/main/slack-channel) in version 0.1.2, by the makers of Gas City, under the MIT licence. It connects with Socket Mode: the computer of the city opens the connection, so it needs no public address.

### What you need

- A city on Linux, on macOS or in WSL that was started at least once, with systemd or launchd running for your user.
- An agent with a fixed name, a `[[named_session]]`. Gas City delivers chat messages only to those.
- Go, `jq`, `curl` and Git on the computer of the city. The setup links to those that are missing.
- The right to add an app to the Slack workspace, or an administrator who approves it.

### The steps

1. **Create the app.** The setup has a text (a manifest) to paste at Slack. It sets the name of the bot, its permissions and Socket Mode.
2. **Enter the tokens:** the bot token (`xoxb-`), the app-level token (`xapp-`) and the ID of the workspace.
3. **Connect the city.** Choose the default agent. BeadSpec+ shows the commands and every file that changes, and runs them after your click. The first start takes a few minutes, because the program is built on that computer.
4. **Give channels their own agent**, if you want. This can be done later.
5. **Try it.** Invite the bot to a channel and mention it. The page shows how far the message got, and what to do if it does not arrive.

You can close the setup at any time. It goes on at the same step, but tokens that were not saved have to be entered again.

### What changes

| Where | What |
|---|---|
| `~/.gc/secrets.env` | The tokens, the workspace ID and the name of the city. Only your user can read the file. |
| The background service of Gas City | Gets the same values. It keeps the values it has, and restarts. |
| `pack.toml` and `packs.lock` of the city | List the pack, under the name `slack`. |
| `city.toml` | Gets a `[[extmsg.default_route]]` for Slack with the default agent. |
| `.gc/slack-channel/` in the city | The connected channels. |

**Remove** takes the pack, the route and the values out again. The app at Slack stays: delete it there to make the tokens invalid.

### The tokens

BeadSpec+ hands the tokens to the computer of the city as input of a program. They are not in a command line, in a log, in the settings of BeadSpec+ or in a file of the project, and BeadSpec+ does not show them again.

Agents run as the same user. An agent can therefore read the file and the values of the service. If that is a risk for you, run the city under a user of its own.

### Limits

- One city per computer can use Slack, because there is one file and one background service.
- A channel has one agent. To address several agents in one channel by name does not work with Gas City 1.5.3.
- A city on Windows cannot use it. Use a city in WSL.

### If it does not work

The tab names the cause and has the button for the repair.

| Message | What to do |
|---|---|
| **Gas City lost the values for Slack** | `gc start` writes the background service again from the shell it runs in. **Set up again** hands the values over. To keep them, add the line that the tab shows to your shell profile. |
| **Slack refused the app-level token** | Create a new one with the permission `connections:write`. |
| **The workspace ID is wrong** | Open Slack in a browser. The ID is the part of the address after `/client/`. |
| **Go is missing** or **Go is too old** | Install or update Go on the computer of the city, then restart the service. |
| **No agent receives the messages** | The default route is missing. **Set up again** adds it. |
| An agent reads the message but its first answer fails | Gas City tells the agent another command, and it usually tries that one. If not, ask it to answer with `gc slack publish-to-channel`. |

## Discord

Choose **Set up chat → Discord**. If the [Discord pack](https://github.com/gastownhall/gascity-packs/tree/main/discord) is already installed, expand **Set up a Discord channel**. BeadSpec+ generates commands for you to review and run on the city host. It does not bundle or run the pack.

1. Copy the application ID and public key from the Discord Developer Portal. Enable Developer Mode in Discord to copy the server and channel IDs.
2. Enter those four values and the exact Gas City session name. Set `DISCORD_TOKEN_FILE` in your terminal to the absolute path of a protected bot token file. Keep the token out of the form.
3. Review the import command. It replaces the default bot’s allowed server and channel lists with the IDs you entered. Preserve any other required entries before running it.
4. Restart the gateway, bind the room and use **Check gateway**. Invite the bot to the channel and mention it. Check the named session for the message.

- Python 3.11 or newer has to be on the computer of the city.
- Pass the bot token as a file, as its page describes. Other programs can read a token in a command.
- Set the lists of allowed servers, channels and roles. An empty list limits nothing.
- Messages, mentions and channels need no public address. The command `/gc fix` does.

## Other messaging adapters

Open **Chat → External conversations → Manage routes** for an adapter registered with a running local city. The [Gas City messaging API](https://github.com/gastownhall/gascity/blob/v1.5.3/docs/reference/api.md) uses its own routing table. Use the Discord guide above for the Discord pack’s room bindings.

- Enter the provider, public account ID, scope and conversation ID. Choose a room, direct message or thread. Use the parent ID if the adapter requires it.
- **Connect** assigns an unbound conversation to an agent or session. An agent route can wake the agent after a restart. **Hand off** replaces an existing destination with the agent you choose.
- To inspect a session, enter its ID and use **Find routes**. Gas City 1.5.3 requires a session ID for this lookup. **Disconnect route** removes only the matching conversation and destination. You can also enter the route and destination yourself and choose **Disconnect**.
- Review the city, conversation and destination before confirming. People who can post in the conversation can give work to the agent.

::: info What this is based on
Checked in December 2026 against the source code of Gas City 1.5.3 and of the two packs, with stand-ins for Slack. It was not tried with a real workspace.
:::
