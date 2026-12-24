//! Names and addresses of BeadSpec+ that its own updates depend on.
//!
//! Installed copies look for the next version here, so a change must reach them first.
//! docs/developers/self-update.md lists the names that must not change, with the reasons.

/// The GitHub repository with the releases.
pub const REPOSITORY: &str = "danmarc247/BeadSpecPlus";
/// The file of a release that lists its signed files. `scripts/sign-update.mjs` writes it.
pub const UPDATE_FILE: &str = "latest.json";
/// The name of a Homebrew cask. There is no official one.
pub const HOMEBREW_CASK: &str = "beadspec";

pub fn releases_page() -> String {
    format!("https://github.com/{REPOSITORY}/releases")
}

/// The page with the files of one version.
pub fn release_page(version: &str) -> String {
    format!("{}/tag/v{version}", releases_page())
}

/// The update file of exactly this version, so that the version whose changes were shown is
/// also the one that is installed.
pub fn update_file(version: &str) -> String {
    format!("{}/download/v{version}/{UPDATE_FILE}", releases_page())
}

#[cfg(test)]
mod tests {
    /// Changing one of these gives existing users a second copy or an empty app.
    #[test]
    fn names_that_updates_depend_on_stay_the_same() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], "com.beadsspec.app");
        assert_eq!(config["productName"], "BeadSpec");
        assert_eq!(
            config["bundle"]["windows"]["wix"]["upgradeCode"],
            "b570c917-8faf-56c4-a81e-d4b5e4336f66"
        );
        assert_eq!(env!("CARGO_PKG_NAME"), "beadspec");
    }
}
