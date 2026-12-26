# Projects and Environments

A project is a folder that holds a Beads work list, OpenSpec plans, a Gas City, or any mix of them. It can be on your computer, inside WSL, or on another computer that you reach over SSH.

## The first start

The first time BeadSpec+ opens, a short setup asks one thing per page:

1. **How you work.** "I plan and follow progress" starts with Progress and leaves out everything about code. "I write code" starts with the work that is ready and shows all parts.
2. **How the work moves.** One piece of work in six steps, from the plan to the result. For details, see [What each tool does](../how-the-tools-fit.md).
3. **Your project.** Choose one that was found, or add another one. You can go on without a project, or [try the sample project](./learn.md#open-the-sample-project).
4. **Tools.** What each tool does and stores, whether it is installed where the project is, and what is needed. Only Beads is. **More** opens the help next to the page.
5. **Parts.** Switches for OpenSpec, Gas City, and Git and code. From here you can also connect an [issue tracker](./issue-trackers.md) and, as a developer, set up your coding agents and see what works with your [agent environments](../agent-environments.md).
6. **A next step** that fits your role.

With a project open and Beads installed, choose **Show ready work** or **Open Progress** on the Tools page to start immediately. **Continue** takes you through the optional settings.

![Developer setup with Show ready work beside Continue](../../public/screenshots/setup-tools.webp)

You can skip the setup at any time. It goes on where you stopped when you open it again: in **Settings → Your view**, from the help, or with **Set up BeadSpec+** in the command palette. If you used BeadSpec+ before, it does not open automatically.

## Add a project

Open the project menu at the top left and choose **Add project**. BeadSpec+ looks into the folder before it opens it, shows what it found, and changes nothing.

| Source | What you enter |
|---|---|
| This computer | A folder. You can also paste any address from below |
| WSL (Windows) | The distribution and the folder. **Look for projects** lists what is there |
| SSH | A name from your SSH settings, or `user@host` or `user@host:port`, and the folder. **Test connection** lists the projects there |
| Gas City | A city of this computer, or one of its rigs |

`~` stands for your home folder on the computer that you chose. For a Gas City on another computer, enter the folder of the city: BeadSpec+ then lists its rigs.

These addresses work in the folder field too:

```text
/home/me/project
\\wsl.localhost\Ubuntu\home\me\project
ssh://me@build-box:2222/srv/project
```

### A folder without Beads

If a folder has neither Beads nor OpenSpec, choose **Set up Beads here**. BeadSpec+ shows the exact `bd init` command and runs it only after you agree. Beads keeps its history with Git, so it starts a Git repository if the folder has none. If Beads is not installed there, BeadSpec+ offers to install it first.

## SSH and your keys

BeadSpec+ runs the `ssh` program of your system with your own settings and keys. It never asks for a password, and it stores no key. On Windows it uses the OpenSSH of Windows, not the one inside WSL.

| Message | What to do |
|---|---|
| The SSH key of this computer is not confirmed yet | Run the command shown in a terminal. Compare the fingerprint with the one from the person who runs the computer, and answer yes only if both are the same. Then test again |
| The SSH key of this computer has changed | Ask the person who runs it before you remove the old key |
| The computer refused the sign-in | Load your key into the SSH agent with `ssh-add`, or name it in `~/.ssh/config` |
| No computer with this name was found | Check the spelling, or connect to your VPN |
| The computer does not answer | Check that it is running and reachable |

BeadSpec+ never accepts an unknown or changed host key for you.

The tools run where the project is. Over SSH, BeadSpec+ looks in the folders on the `PATH` of non-interactive commands, then in `~/.bd/bin`, `~/.local/bin`, `~/go/bin`, the folders of Homebrew and `/usr/local/bin`. For a tool in another folder, such as one from nvm, set `PATH` on the first line of the remote `~/.bashrc`. The default file of Ubuntu stops early for such commands.
