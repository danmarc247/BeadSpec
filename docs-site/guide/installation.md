# Installation

BeadSpec+ needs the Beads command `bd`, version 1.3 or newer. Install it first. `bd` sets up its Dolt database on the first run, so Dolt does not have to be installed separately.

## Step 1: Install bd

| Platform | Command |
|---|---|
| macOS | `brew install beads` |
| Linux | Download it from the [Beads releases page](https://github.com/gastownhall/beads/releases), make it executable, and put it in a folder on your `$PATH` |
| Windows | Download `bd.exe` from the [Beads releases page](https://github.com/gastownhall/beads/releases) and add its folder to `%PATH%` |

Check the installation with `bd --version`.

## Step 2: Install BeadSpec+

Download the installer from the [Releases page](https://github.com/danmarc247/BeadSpecPlus/releases). In the file names below, `*` stands for the version. The files and the installed app are still called `BeadSpec`, without the plus.

### macOS

There is an installer for Apple Silicon only. On an Intel Mac, [build from source](#building-from-source).

Download `BeadSpec_*_aarch64.dmg`, open it, and drag `BeadSpec` to `/Applications`.

::: warning Gatekeeper
The app is not notarized by Apple, so macOS may block the first launch. If it does, run this command in Terminal and open the app again:

```bash
xattr -dr com.apple.quarantine /Applications/BeadSpec.app
```
:::

### Windows

Download `BeadSpec_*_x64_en-US.msi` or `BeadSpec_*_x64-setup.exe` and run it.

::: tip SmartScreen
The installers are not signed, so Windows may show a SmartScreen warning. Click **More info**, then **Run anyway**.
:::

### Linux

The packages are for 64-bit x86.

**AppImage** (most distributions):
```bash
chmod +x BeadSpec_*_amd64.AppImage
./BeadSpec_*_amd64.AppImage
```

**Debian/Ubuntu** (`.deb`):
```bash
sudo dpkg -i BeadSpec_*_amd64.deb
```

**Fedora/RHEL** (`.rpm`):
```bash
sudo rpm -U BeadSpec-*.x86_64.rpm
```

**Required system library** (Ubuntu 22.04 and newer):
```bash
sudo apt-get install libwebkit2gtk-4.1-0
```

## Step 3: Launch

Open BeadSpec+. The first time, a [short setup](./features/projects.md#the-first-start) asks how you work and which project to open. If `bd` is missing, install it under **Settings → Tools & Updates**. If it is installed but not found, set its path under **Settings → Binary Paths**.

## Update

See [Tools & Updates](./features/tools-and-updates.md#beadspec-itself).

## Building from Source

See [Contributing](../contributing/index.md) for the prerequisites and commands.
