# Release process

A tag that starts with `v` starts `.github/workflows/release.yml`. It takes the release text from `CHANGELOG.md`, makes a **draft** release and adds the installers. The draft is not public until you publish it.

## Release a version

1. **Try the macOS build.** Run the **macOS test build** workflow on GitHub and wait until it passes.
2. **Write down what changed** in `CHANGELOG.md`.
   In the changelog, move the changes from `[Unreleased]` to a new `## [X.Y.Z] - date` section. That section becomes the text of the release.
3. **Set the version** and check it:

   ```bash
   bun run version:set X.Y.Z
   bun run version:check
   node scripts/release-notes.mjs vX.Y.Z     # shows the text of the release
   ```

4. **Push** this to `main`. Wait until CI has passed on `main`: the release does not run the tests again.
5. **Tag it:**

   ```bash
   git switch main
   git pull
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

6. **Look at the draft** on the [releases page](https://github.com/danmarc247/BeadSpecPlus/releases) when the workflow has finished. All files from the table below have to be there. Install at least one.
7. **Publish it** there, or with `gh release edit vX.Y.Z --draft=false`.

### If it fails

| What happened | What to do |
|---|---|
| The tag, the version and the changelog do not agree | Nothing was built. Delete the tag, fix the files on `main`, and tag again |
| One system failed to build | Run the failed job again. It adds its files to the same draft |
| The version is already published | The workflow stops. Release a new version instead |

## What is built

| System | Files |
|---|---|
| macOS, Apple Silicon | `.dmg` |
| Windows, 64-bit x86 | `.msi`, `.exe` |
| Linux, 64-bit x86 | `.AppImage`, `.deb`, `.rpm` |

The macOS app has an ad-hoc signature and is not notarized. The Windows installers are not signed. Both systems may warn users.

## Updates

Users update by hand. BeadSpec+ can look for new releases of this repository. It shows the text of the release and the name of the file for the system, and opens the release page. It does not install anything: that needs releases that are signed with a key, and a `latest.json` file.

## Secrets

The build does not get the key for signing updates, because it runs code of every package. Updates will be signed in a job of their own. All actions in `release.yml` are pinned to a commit, and the build uses no shared cache. `scripts/release-workflow.test.mjs` checks this.
