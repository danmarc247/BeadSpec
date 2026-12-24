# Self-update

BeadSpec+ can replace itself with a newer release. This page is for the maintainer: the signing key, the names that must stay, and what the systems do.

## How it works

1. The app asks GitHub for the newest published release. Drafts are not found.
2. If the release has `latest.json`, the app was built with a public key, and this copy can be replaced, **Download** appears.
3. The app reads `latest.json` of exactly that version, downloads the file and checks its signature and the version inside the signature.
4. After a second click the app installs the file and restarts.

The code is in `src-tauri/src/self_update.rs`, `src-tauri/src/tools/release.rs` (which way fits this copy) and `scripts/sign-update.mjs` (signs the files, writes `latest.json`).

## The signing key

The private key signs the update files. Whoever has it and can publish a release can give every installed copy a program of their choice.

### Create it

Do this once, on your own computer and outside the repository:

```bash
mkdir -m 700 -p ~/.local/share/beadspec-signing
bun run tauri signer generate -w ~/.local/share/beadspec-signing/updater.key
```

Choose a long password. The command writes `updater.key` (private) and `updater.key.pub` (public).

1. Copy the content of `updater.key.pub` to `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` and commit it. The public key is not a secret.
2. Set the two secrets of the repository. Both commands ask for the value or read it from the file, so it does not end up in the shell history:

   ```bash
   gh secret set TAURI_SIGNING_PRIVATE_KEY -R danmarc247/BeadSpecPlus < ~/.local/share/beadspec-signing/updater.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD -R danmarc247/BeadSpecPlus
   ```

3. Test it with a draft: see "Test the workflow" in `docs-site/contributing/release-process.md`. The job **Sign updates** fails if the key does not belong to the public key.

Without the secrets, a release is built as before, without signatures and `latest.json`. The app then opens the download page.

### Keep it safe

- Keep a copy of the key file in a second place that is not this computer, such as an encrypted drive. Keep the password in a password manager, apart from the key.
- GitHub does not show a secret again. It is not a backup.
- Never commit, print or send the key. Only the job **Sign updates** may use it. `scripts/release-workflow.test.mjs` checks that.

### If it is lost

Installed copies accept only files that are signed with the key they know. Without it they cannot be updated from inside the app.

1. Create a new key, and change the public key and both secrets.
2. Publish a release and say in its text that it has to be installed by hand once. Installed copies show the text of the release. Their own download ends with the message that the signature does not match, and offers the download page.
3. Copies with the new version update themselves again.

### If somebody else has it

Delete both secrets, check the published releases and their files, then do the same steps as for a lost key. Installed copies trust the old key until they are replaced by hand.

### Change it while you still have it

Publish one release that is signed with the **old** key and contains the **new** public key. Sign with the new key from the next release on. Copies that skip the release in between have to be updated by hand.
`scripts/sign-update.mjs` compares the signature with the public key in the repository, so this one release needs a change there.

## Names that must not change

Installed copies look for these names. The visible name can change without them.

| Name | Where | If it changes |
|---|---|---|
| `com.beadsspec.app` | `identifier` | Settings and saved data are in another folder. macOS treats it as another app |
| `BeadSpec` | `productName` | Windows installs a second copy in another folder, with its own shortcuts and its own entry for removal. The names of all files change |
| `b570c917-8faf-56c4-a81e-d4b5e4336f66` | `bundle.windows.wix.upgradeCode` | The `.msi` installs a second copy |
| `_x64-setup.exe`, `_x64_en-US.msi`, `_aarch64.dmg`, `_amd64.AppImage`, `_amd64.deb`, `.x86_64.rpm` | Ends of the file names | Installed copies do not name or find their file |
| `latest.json` and the names in it: `windows-x86_64-nsis`, `darwin-aarch64-app`, `linux-x86_64-appimage` | `scripts/sign-update.mjs`, `tools/release.rs` | Installed copies cannot update themselves |
| `danmarc247/BeadSpecPlus` | `src-tauri/src/product.rs` | GitHub forwards from the old name after a rename, see below |

A macOS app and an AppImage keep their old path and file name after an update, also when the new release has another name.

**Never create a new repository called `BeadSpec` in the same account.** Version 0.4.2 and older ask for the releases of `BeadSpec`. GitHub forwards this to `BeadSpecPlus` only while the old name is free.

## What the systems do

| System | Installation | Known limits |
|---|---|---|
| Windows, `.exe` | The setup runs over the old copy and starts the new version | The setup is not signed by a known publisher. It cannot replace `beadspec-mcp.exe` while a coding agent uses it, so the app asks to end these sessions first |
| macOS | The app bundle is replaced at its place. macOS asks for an administrator password if the folder needs it | Not possible from the disk image, or while macOS runs a downloaded app from a read-only copy. Moving the app to **Applications** helps |
| Linux, AppImage | The file is replaced | The folder needs write permission. This is checked before the download |

The macOS app has an ad-hoc signature and is not notarized. A file that the app downloads itself should get no quarantine mark, so Gatekeeper should not ask again. The ad-hoc signature is different in each build, so macOS may ask again for permissions such as access to folders. Apple does not document whether **App Management** allows such an app to replace itself. This has not been tested on a Mac.

## Tests

`cargo test --test self_update` runs downloads from a local server with a key made during the test: a good file, a wrong signature, a broken download, an older version, a cancelled download and a folder without write permission. It replaces a stand-in for the AppImage.

Not covered by tests: the setup on Windows and the replacement on macOS. Try both by hand with the first release that contains this feature: install it, publish the next one, and update.
