# Installation & Building from Source

Choose where you want to run BeadSpec+.

- **Desktop on macOS, Windows or Linux** — [download an installer](#option-b-pre-built-releases-github) or [build from source](#option-a-recommended-build-from-source). The app can open local projects, WSL folders and remote projects over SSH.
- **Browser on Windows with projects in WSL** — [install the Linux server inside WSL](#option-c-in-the-browser-for-wsl-and-linux-servers). The same installer works on a remote Linux host.

**Version 0.6.1** includes a read-only browser interface. Browser editing and the Linux container are in development for 0.7.

::: warning Unsigned desktop installers
Apple has not notarized the macOS app and the Windows installers are unsigned. Check that you trust the release before you bypass an operating system warning. You can also build from source.
:::

## Option A (Recommended): Build from Source

The steps below build the current development branch. To build the published version, run `git checkout v0.6.1` after cloning and before installing dependencies.

### Fastest way — Tell this to your agent

Paste this into your coding agent for a desktop build.

```text
Clone https://github.com/danmarc247/BeadSpecPlus.git and build BeadSpec+ locally for my OS.
1. Check for Git, stable Rust via rustup, Bun 1.2 or newer and Beads (bd) 1.3 or newer. On Linux, also check the WebKitGTK and Tauri development packages. Ask before running sudo or installing system packages.
2. Run `bun install` and `bun run tauri build`.
3. Tell me where to find the app or installer and how to launch it. Include the command to run `beadspec --server` for browser access.
```

### Manual prerequisites & commands

| Requirement | Version | Source |
|---|---|---|
| **Git** | Any recent | [git-scm.com](https://git-scm.com) |
| **Rust toolchain** | Stable (`rustup`) | [rustup.rs](https://rustup.rs) |
| **Bun** | `1.2+` | [bun.sh](https://bun.sh) |
| **Beads (`bd`)** | `1.3+` (recommended `1.4+`) | [gastownhall/beads](https://github.com/gastownhall/beads) |

**Linux system packages for Debian or Ubuntu 22.04 and later**
```bash
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev pkg-config
```

### Build & Run

```bash
git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install

# Generate typed IPC bindings and build the native desktop bundle
bun run tauri build
```

Find the app binary in `src-tauri/target/release/` and the installers in `src-tauri/target/release/bundle/`.

For development, run the app with live reloading.
```bash
bun run tauri dev
```

To open the built app in a browser, replace `/path/to/your/repo` with your project folder. Use the private link the server prints.
```bash
bun run build:no-bindings
./src-tauri/target/release/beadspec --server --port 43173 --project /path/to/your/repo
```

See [Contributing & Build Guide](../contributing/index.md) for platform-specific build notes and test commands.

---

## Option B: Pre-built Releases (GitHub)

Choose a file for your operating system from [GitHub Releases](https://github.com/danmarc247/BeadSpecPlus/releases/latest). The filenames use `BeadSpec`. The `*` below stands for the version number, such as `0.6.1`.

### macOS (Apple Silicon)

Download `BeadSpec_*_aarch64.dmg`, open it, and drag `BeadSpec` to `/Applications`. (On Intel Macs, use [Option A: Build from Source](#option-a-recommended-build-from-source).)

If Gatekeeper blocks the first launch and you trust the download, this Terminal command removes the quarantine flag from the installed app. Then open it again.

```bash
xattr -dr com.apple.quarantine /Applications/BeadSpec.app
```

### Windows (64-bit)

Download `BeadSpec_*_x64_en-US.msi` or `BeadSpec_*_x64-setup.exe` and run it.

If SmartScreen shows **Windows protected your PC**, choose **More info**. Only choose **Run anyway** if you trust the installer.

### Linux (x86_64)

**AppImage**
```bash
chmod +x BeadSpec_*_amd64.AppImage
./BeadSpec_*_amd64.AppImage
```

**Debian / Ubuntu (`.deb`)**
```bash
sudo apt-get install -y libwebkit2gtk-4.1-0
sudo dpkg -i BeadSpec_*_amd64.deb
```

**Fedora / RHEL (`.rpm`)**
```bash
sudo rpm -U BeadSpec-*.x86_64.rpm
```

---

## Option C: In the Browser, for WSL and Linux Servers

Run these steps **inside the Linux environment that holds your projects**. The prebuilt server runs on x86_64 Linux without a desktop or administrator access. Install `bd` there to read Beads issues.

With a working systemd user session, the installer starts a service for your account. Otherwise it prints a command to start the server manually. Keep that terminal open while you use the browser.

**Agent installation**

```text
Install headless BeadSpec+ here, so that I can open it in my web browser.
1. Download https://raw.githubusercontent.com/danmarc247/BeadSpecPlus/main/scripts/headless.sh and read it.
2. Run `bash headless.sh install --projects-in <the folder with my projects>`. Do not use sudo.
3. Check it with `bash headless.sh status`, then give me the link that `bash headless.sh link` prints.
```

**Manual installation**

```bash
curl -fsSL https://raw.githubusercontent.com/danmarc247/BeadSpecPlus/main/scripts/headless.sh | bash -s -- install
```

Open the link the installer prints. If you started the server manually, use the `link` command below from another terminal. It contains a private token and stays valid across restarts and ordinary updates.

- **WSL** — open the link in your Windows browser. If WSL has shut down, start the distribution again. The managed service starts with your user session.
- **Remote Linux host** — run `ssh -N -L 43173:127.0.0.1:43173 you@server` on your computer. Leave the tunnel open and use the link in your local browser. For phone access, see [Web View](./features/web-companion.md).

The installer checks `~/projects`, `~/Projects`, `~/code`, `~/dev` and `~/workspaces` for existing folders. Every minute, the server looks one level below those folders for projects using Beads, OpenSpec, Gas City or GitNexus. Open `/observer` to see the projects and installed tools.

For another location, add `--projects-in "$HOME/work"` to the install command. Use `--project "$HOME/work/my-project"` for a single project. Explicit paths replace the defaults.

**Manage the installation**

```bash
~/.local/share/beadspec-server/current/headless.sh link       # the address, with its token
~/.local/share/beadspec-server/current/headless.sh status
~/.local/share/beadspec-server/current/headless.sh update     # the newest release
~/.local/share/beadspec-server/current/headless.sh uninstall  # keeps your projects
```

The installer on `main` uses `flock` from util-linux to prevent simultaneous updates. For a managed service, it checks that the new server responds and can serve the web interface. If startup fails, it tries to restore the previous program, settings and service. If recovery fails, the error gives the backup location. Keep it private because it may contain your token.

The installer bundled with 0.6.1 predates those checks. The `update` command downloads the latest published release. It does not install the 0.7 development build or enable [browser editing](./features/web-companion.md#editor-access).

### Linux container (0.7)

::: warning Unreleased
The following example is for the planned `0.7.0` image. The tag is unavailable in 0.6.1.
:::

The x86_64 image includes the server, web interface and Beads CLI. For a separate Dolt server or additional tools such as Git and the OpenSpec CLI, use the native installation.

Run Docker as a regular Linux user. Replace `my-project` with a trusted project that already has an embedded Beads database. The source files mount read-only. Beads needs write access to `.beads` and its adjacent lock file, even for a reader link. Host networking lets your browser reach the server on `127.0.0.1`.

```bash
mkdir -p -m 700 "$HOME/.config/beadspec-container"
touch "$HOME/projects/my-project/.beads.gate.lock"
docker run -d --name beadspec --network host --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:rw,nosuid,nodev --cap-drop ALL \
  --security-opt no-new-privileges \
  -v "$HOME/.config/beadspec-container:/run/beadspec" \
  -v "$HOME/projects/my-project:/projects/my-project:ro" \
  -v "$HOME/projects/my-project/.beads:/projects/my-project/.beads" \
  -v "$HOME/projects/my-project/.beads.gate.lock:/projects/my-project/.beads.gate.lock" \
  ghcr.io/danmarc247/beadspecplus:0.7.0
docker exec beadspec /opt/beadspec/beadspec-server --link --token-file /run/beadspec/token
```

If port 43173 is already in use, append `--port 43174` to both commands. For upgrades, pull the new image, stop and remove the old container, and repeat the run command with the new tag. Keep the same configuration folder to retain your link.

---

## Install the Underlying Tools (`bd` + Optional Stack)

Install **Beads (`bd`)** where your projects live. Add other tools as you need them. In the desktop app, open **Settings → Tools & Updates → Set up all…** to check tools locally, in WSL or over SSH.

| Tool | Purpose | Install / Official Link |
|---|---|---|
| **[Beads (`bd`)](https://github.com/gastownhall/beads)** | Track issues and dependencies | `brew install beads` or [GitHub Releases](https://github.com/gastownhall/beads/releases) |
| **[OpenSpec](https://openspec.dev)** | Write and validate plans in Markdown | `npm i -g @fission-ai/openspec` · [GitHub](https://github.com/Fission-AI/OpenSpec) |
| **[Gas City (`gc`)](https://gascity.com)** | Coordinate agents and track spending | [docs.gascity.com](https://docs.gascity.com) |
| **[GitNexus](https://www.npmjs.com/package/gitnexus)** | Trace calls and see which code a change affects | `npm i -g gitnexus` |
| **[Ruflo](https://github.com/ruvnet/ruflo)** | Optional shared agent memory (formerly Claude Flow) | [github.com/ruvnet/ruflo](https://github.com/ruvnet/ruflo) |

Check that your shell can find Beads.
```bash
bd --version
```

## First Launch

On the desktop, [First Setup](./features/projects.md#the-first-start) helps you pick a project and check its tools. Choose **Project Manager** or **Developer** to adjust the wording and views. The default theme is OLED black. Change it in **Settings → Appearance**.

In a browser, open your private link and select a project. The server manages the project folders and installed tools.
