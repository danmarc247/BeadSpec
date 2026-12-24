//! Looks for a newer version of BeadSpec+ itself. It never installs one: that needs signed
//! releases. The user gets the changes, the name of the right file and the download page.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::latest::{client, fetch_json, LatestCheck, VersionBook, DAY_MS};
use super::plan::TargetOs;
use super::probe::local_os;
use super::version::parse_version;

const REPOSITORY: &str = "danmarc247/BeadSpecPlus";
/// More than enough for one release, and a limit for what is kept.
const NOTES_LIMIT: usize = 20_000;

/// The newest published release, as it is kept in the file of the version book.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Release {
    version: String,
    notes: String,
    files: Vec<String>,
    pub(super) at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct AppRelease {
    pub installed_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    /// What the newest release changes, in Markdown.
    pub notes: String,
    /// The page with the files of the newest release.
    pub download_page: String,
    /// The file for this computer.
    pub file_name: Option<String>,
    pub checked_at: Option<f64>,
    pub error: Option<String>,
}

/// How this copy of BeadSpec+ was packed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Package {
    WindowsSetup,
    MacArm,
    AppImage,
    Deb,
    Rpm,
    /// There is no release for this computer.
    None,
}

impl Package {
    fn of_this_app() -> Self {
        let x86 = cfg!(target_arch = "x86_64");
        match local_os() {
            TargetOs::Windows if x86 => Self::WindowsSetup,
            TargetOs::MacOs if !x86 => Self::MacArm,
            TargetOs::Linux if x86 => {
                let from_system = std::env::current_exe().is_ok_and(|exe| exe.starts_with("/usr"));
                if !from_system || std::env::var_os("APPIMAGE").is_some() {
                    Self::AppImage
                } else if std::path::Path::new("/etc/debian_version").exists() {
                    Self::Deb
                } else {
                    Self::Rpm
                }
            }
            _ => Self::None,
        }
    }

    fn matches(self, file: &str) -> bool {
        let end = match self {
            Self::WindowsSetup => "_x64-setup.exe",
            Self::MacArm => "_aarch64.dmg",
            Self::AppImage => "_amd64.AppImage",
            Self::Deb => "_amd64.deb",
            Self::Rpm => ".x86_64.rpm",
            Self::None => return false,
        };
        file.ends_with(end)
    }
}

fn read(body: &Value, at: i64) -> Option<Release> {
    let version = parse_version(body["tag_name"].as_str()?)?.to_string();
    let files = body["assets"].as_array().into_iter().flatten();
    Some(Release {
        version,
        notes: body["body"]
            .as_str()
            .unwrap_or_default()
            .chars()
            .take(NOTES_LIMIT)
            .collect(),
        files: files
            .filter_map(|file| file["name"].as_str().map(str::to_owned))
            .collect(),
        at,
    })
}

fn describe(
    installed: &str,
    release: Option<Release>,
    package: Package,
    error: Option<String>,
) -> AppRelease {
    let latest = release.as_ref().map(|release| release.version.clone());
    let newer = latest.as_deref().and_then(parse_version) > parse_version(installed);
    AppRelease {
        installed_version: installed.into(),
        update_available: newer,
        // Made here, so that the answer cannot lead to another site.
        download_page: match &latest {
            Some(version) => format!("https://github.com/{REPOSITORY}/releases/tag/v{version}"),
            None => format!("https://github.com/{REPOSITORY}/releases"),
        },
        latest_version: latest,
        checked_at: release.as_ref().map(|release| release.at as f64),
        file_name: release
            .as_ref()
            .and_then(|release| release.files.iter().find(|file| package.matches(file)))
            .cloned(),
        notes: release.map(|release| release.notes).unwrap_or_default(),
        error,
    }
}

/// Asks GitHub for the newest release, by the same rules as for the tools.
pub async fn check_app(book: &VersionBook, check: LatestCheck) -> AppRelease {
    let now = chrono::Utc::now().timestamp_millis();
    let known = book.release();
    let fresh = known
        .as_ref()
        .is_some_and(|release| (0..DAY_MS).contains(&(now - release.at)));
    let installed = env!("CARGO_PKG_VERSION");
    let package = Package::of_this_app();
    let ask = match check {
        LatestCheck::Known => false,
        LatestCheck::Daily => !fresh,
        LatestCheck::Now => true,
    };
    if !ask {
        return describe(installed, known, package, None);
    }
    let url = format!(
        "{}/repos/{REPOSITORY}/releases/latest",
        book.endpoints().github_api
    );
    let answer = match client() {
        Ok(client) => fetch_json(client.get(url)).await.and_then(|answer| answer),
        Err(error) => Err(error),
    };
    let release = answer.and_then(|body| {
        read(&body, now).ok_or_else(|| "The newest version number could not be read".into())
    });
    match release {
        Ok(release) => {
            book.set_release(release.clone());
            describe(installed, Some(release), package, None)
        }
        // The automatic check stays silent.
        Err(error) => {
            let asked = check == LatestCheck::Now;
            describe(installed, known, package, asked.then_some(error))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::latest::tests::MockLists;

    const PATH: &str = "/api/repos/danmarc247/BeadSpecPlus/releases/latest";
    /// Shortened answer of GitHub from 2026-12-23.
    const ANSWER: &str = r#"{"tag_name":"v0.3.0","html_url":"https://example.com/other","body":"Fixed\n- One","assets":[
        {"name":"BeadSpec-0.3.0-1.x86_64.rpm"},{"name":"BeadSpec_0.3.0_aarch64.dmg"},
        {"name":"BeadSpec_0.3.0_amd64.AppImage"},{"name":"BeadSpec_0.3.0_amd64.deb"},
        {"name":"BeadSpec_0.3.0_x64-setup.exe"},{"name":"BeadSpec_0.3.0_x64_en-US.msi"},
        {"name":"BeadSpec_aarch64.app.tar.gz"}]}"#;

    #[test]
    fn each_system_gets_its_own_file_and_only_a_newer_version_is_an_update() {
        let release = read(&serde_json::from_str(ANSWER).unwrap(), 5);
        for (package, file) in [
            (Package::WindowsSetup, Some("BeadSpec_0.3.0_x64-setup.exe")),
            (Package::MacArm, Some("BeadSpec_0.3.0_aarch64.dmg")),
            (Package::AppImage, Some("BeadSpec_0.3.0_amd64.AppImage")),
            (Package::Deb, Some("BeadSpec_0.3.0_amd64.deb")),
            (Package::Rpm, Some("BeadSpec-0.3.0-1.x86_64.rpm")),
            (Package::None, None),
        ] {
            let found = describe("0.2.0", release.clone(), package, None);
            assert_eq!(found.file_name.as_deref(), file);
            assert_eq!(
                found.download_page,
                "https://github.com/danmarc247/BeadSpecPlus/releases/tag/v0.3.0"
            );
            assert_eq!(found.notes, "Fixed\n- One");
        }
        for (installed, newer) in [("0.2.0", true), ("0.3.0", false), ("0.4.0", false)] {
            let found = describe(installed, release.clone(), Package::Deb, None);
            assert_eq!(found.update_available, newer, "{installed}");
        }
        assert!(!describe("0.3.0", None, Package::Deb, None).update_available);
    }

    #[tokio::test]
    async fn github_is_asked_once_a_day_and_never_without_a_reason() {
        let lists = MockLists::start(&[(PATH, ANSWER)]).await;
        let folder = tempfile::tempdir().unwrap();
        let book = || VersionBook::new(Some(folder.path().into()), lists.endpoints.clone());
        assert_eq!(
            check_app(&book(), LatestCheck::Known).await.latest_version,
            None
        );
        assert!(lists.requests().is_empty());
        for (check, requests) in [
            (LatestCheck::Daily, 1),
            (LatestCheck::Daily, 1),
            (LatestCheck::Known, 1),
            (LatestCheck::Now, 2),
        ] {
            let found = check_app(&book(), check).await;
            assert_eq!(found.latest_version.as_deref(), Some("0.3.0"));
            assert_eq!(lists.requests().len(), requests, "{check:?}");
        }
    }

    #[tokio::test]
    async fn only_a_check_on_request_reports_a_failure() {
        let lists = MockLists::start(&[]).await;
        let book = VersionBook::new(None, lists.endpoints.clone());
        assert_eq!(check_app(&book, LatestCheck::Daily).await.error, None);
        let error = check_app(&book, LatestCheck::Now).await.error.unwrap();
        assert!(error.contains("404"), "{error}");
    }
}
