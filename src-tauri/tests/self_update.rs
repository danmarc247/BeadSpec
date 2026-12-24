//! The updater against a server on 127.0.0.1, with keys that are made for each test. The file
//! that is replaced lies in a temporary folder.
//!
//! Only on Linux: there the plugin replaces one file. On Windows it would start an installer,
//! and on macOS exchange an app.
#![cfg(target_os = "linux")]
use std::collections::HashMap;
use std::io::Cursor;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::{engine::general_purpose::STANDARD, Engine};
use beadspec_lib::self_update::{
    check_replaceable, download, has_key, Download, SelfUpdate, UpdateProblem, UpdateProblemKind,
};
use minisign::{KeyAlgorithm, KeyPair};
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri_plugin_updater::{Updater, UpdaterExt};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::watch;

const TARGET: &str = "linux-x86_64-appimage";
const OLD: &[u8] = b"the version before";

/// An AppImage is a Linux program, and the updater looks at the first bytes.
fn new_app() -> Vec<u8> {
    let mut app = b"\x7fELF".to_vec();
    app.resize(300_000, 7);
    app
}

fn key() -> KeyPair {
    KeyPair::generate_unencrypted_keypair(KeyAlgorithm::Ed25519).unwrap()
}

/// The text of a `.sig` file, as `tauri signer sign --app-version` writes it.
fn sign(key: &KeyPair, file: &[u8], version: &str) -> String {
    let comment = format!("timestamp:1700000000\tfile:BeadSpec.AppImage\tversion:{version}");
    let signature = minisign::sign(
        Some(&key.pk),
        &key.sk,
        Cursor::new(file),
        Some(&comment),
        None,
    );
    STANDARD.encode(signature.unwrap().into_string())
}

#[derive(Clone)]
enum Answer {
    Whole(Vec<u8>),
    /// Announces the whole file, sends half of it and hangs up.
    Half(Vec<u8>),
    /// Sends half of the file and then nothing more.
    Stalls(Vec<u8>),
}

/// A download site. Paths without an answer give 404.
struct Site {
    address: String,
    answers: Arc<Mutex<HashMap<String, Answer>>>,
}

impl Site {
    async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let answers = Arc::new(Mutex::new(HashMap::<String, Answer>::new()));
        let shared = answers.clone();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let answers = shared.clone();
                tokio::spawn(async move {
                    let mut head = Vec::new();
                    while !head.ends_with(b"\r\n\r\n") {
                        match stream.read_u8().await {
                            Ok(byte) => head.push(byte),
                            Err(_) => return,
                        }
                    }
                    let head = String::from_utf8(head).unwrap();
                    let path = head.split(' ').nth(1).unwrap();
                    let answer = answers.lock().unwrap().get(path).cloned();
                    let (body, sent) = match &answer {
                        Some(Answer::Whole(body)) => (&body[..], body.len()),
                        Some(Answer::Half(body) | Answer::Stalls(body)) => {
                            (&body[..], body.len() / 2)
                        }
                        None => (&b""[..], 0),
                    };
                    let status = if answer.is_some() { 200 } else { 404 };
                    let head = format!(
                        "HTTP/1.1 {status} Text\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    stream.write_all(head.as_bytes()).await.ok();
                    stream.write_all(&body[..sent]).await.ok();
                    if matches!(answer, Some(Answer::Stalls(_))) {
                        std::future::pending::<()>().await;
                    }
                });
            }
        });
        Self { address, answers }
    }

    fn offer(&self, version: &str, signature: &str, file: Answer) {
        let list = serde_json::json!({
            "version": version,
            "platforms": { TARGET: { "url": format!("{}/app", self.address), "signature": signature } }
        });
        let mut answers = self.answers.lock().unwrap();
        answers.insert(
            "/latest.json".into(),
            Answer::Whole(list.to_string().into_bytes()),
        );
        answers.insert("/app".into(), file);
    }
}

/// An installed copy with version 1.0.0.
struct Copy {
    app: tauri::App<MockRuntime>,
    folder: tempfile::TempDir,
}

impl Copy {
    fn with_key(public_key: &str) -> Self {
        let mut context = mock_context(noop_assets());
        context.config_mut().version = Some("1.0.0".into());
        context.package_info_mut().version = "1.0.0".parse().unwrap();
        // The settings of the real app, with the key of the test.
        let real: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let mut updater = real["plugins"]["updater"].clone();
        updater["pubkey"] = public_key.into();
        let plugins = &mut context.config_mut().plugins.0;
        plugins.insert("updater".into(), updater);
        let app = mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap();
        let folder = tempfile::tempdir().unwrap();
        let copy = Self { app, folder };
        std::fs::write(copy.file(), OLD).unwrap();
        std::fs::set_permissions(copy.file(), PermissionsExt::from_mode(0o755)).unwrap();
        copy
    }

    fn new(key: &KeyPair) -> Self {
        Self::with_key(&STANDARD.encode(key.pk.to_box().unwrap().to_string()))
    }

    fn file(&self) -> PathBuf {
        self.folder.path().join("BeadSpec.AppImage")
    }

    fn updater(&self, site: &str) -> Updater {
        let builder = self.app.updater_builder().executable_path(self.file());
        beadspec_lib::self_update::configure(builder, &format!("{site}/latest.json"), TARGET, || {})
            .unwrap()
    }

    async fn get(&self, site: &Site, version: &str) -> Result<Option<Download>, UpdateProblem> {
        let (_stop, never) = watch::channel(false);
        download(&self.updater(&site.address), version, never, |_, _| {}).await
    }

    fn is_unchanged(&self) -> bool {
        std::fs::read(self.file()).unwrap() == OLD
            && std::fs::read_dir(self.folder.path()).unwrap().count() == 1
    }
}

fn kind(result: Result<Option<Download>, UpdateProblem>) -> UpdateProblemKind {
    match result {
        Err(problem) => problem.kind,
        Ok(download) => panic!("no problem, downloaded: {}", download.is_some()),
    }
}

#[tokio::test]
async fn a_good_update_replaces_the_app_only_when_it_is_installed() {
    let (site, key, file) = (Site::start().await, key(), new_app());
    let copy = Copy::new(&key);
    site.offer(
        "1.1.0",
        &sign(&key, &file, "1.1.0"),
        Answer::Whole(file.clone()),
    );

    let mut seen = vec![];
    let (_stop, never) = watch::channel(false);
    let updater = copy.updater(&site.address);
    let ready = download(&updater, "1.1.0", never, |received, total| {
        seen.push((received, total));
    })
    .await
    .unwrap()
    .unwrap();
    let size = file.len() as u64;
    assert_eq!(seen.last(), Some(&(size, Some(size))));
    assert!(copy.is_unchanged());

    ready.install().unwrap();
    assert_eq!(std::fs::read(copy.file()).unwrap(), file);
    let mode = std::fs::metadata(copy.file()).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o755);
}

#[tokio::test]
async fn a_file_with_a_wrong_signature_is_not_kept() {
    let (site, key, file) = (Site::start().await, key(), new_app());
    let copy = Copy::new(&key);
    let good = sign(&key, &file, "1.1.0");
    let mut changed = file.clone();
    changed[1000] ^= 1;
    let other_key = KeyPair::generate_unencrypted_keypair(KeyAlgorithm::Ed25519).unwrap();
    for (what, signature, sent) in [
        ("changed file", good.clone(), changed),
        ("other key", sign(&other_key, &file, "1.1.0"), file.clone()),
        ("no signature", String::new(), file.clone()),
        // A correct file of an older release under a new number.
        ("other version", sign(&key, &file, "0.9.0"), file.clone()),
    ] {
        site.offer("1.1.0", &signature, Answer::Whole(sent));
        let found = kind(copy.get(&site, "1.1.0").await);
        assert_eq!(found, UpdateProblemKind::WrongSignature, "{what}");
        assert!(copy.is_unchanged());
    }
}

#[tokio::test]
async fn a_broken_download_or_a_missing_network_is_reported() {
    let (site, key, file) = (Site::start().await, key(), new_app());
    let copy = Copy::new(&key);
    site.offer("1.1.0", &sign(&key, &file, "1.1.0"), Answer::Half(file));
    assert_eq!(
        kind(copy.get(&site, "1.1.0").await),
        UpdateProblemKind::BrokeOff
    );
    site.answers.lock().unwrap().clear();
    assert_eq!(
        kind(copy.get(&site, "1.1.0").await),
        UpdateProblemKind::Other
    );

    // A port that was free a moment ago.
    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let (_stop, never) = watch::channel(false);
    let updater = copy.updater(&address);
    let result = download(&updater, "1.1.0", never, |_, _| {}).await;
    assert_eq!(kind(result), UpdateProblemKind::NoConnection);
    assert!(copy.is_unchanged());
}

#[tokio::test]
async fn an_older_version_or_one_that_was_not_shown_is_refused() {
    let (site, key, file) = (Site::start().await, key(), new_app());
    let copy = Copy::new(&key);
    for (offered, shown) in [("0.9.0", "0.9.0"), ("1.0.0", "1.0.0"), ("1.2.0", "1.1.0")] {
        site.offer(
            offered,
            &sign(&key, &file, offered),
            Answer::Whole(file.clone()),
        );
        let found = kind(copy.get(&site, shown).await);
        assert_eq!(found, UpdateProblemKind::OtherVersion, "{offered}");
    }
    assert!(copy.is_unchanged());
}

#[tokio::test]
async fn a_download_can_be_cancelled_and_started_again() {
    let (site, key, file) = (Site::start().await, key(), new_app());
    let copy = Copy::new(&key);
    let signature = sign(&key, &file, "1.1.0");
    site.offer("1.1.0", &signature, Answer::Stalls(file.clone()));

    let state = SelfUpdate::default();
    let updater = copy.updater(&site.address);
    let ready = state
        .run(|stop| {
            download(&updater, "1.1.0", stop, |_, _| {
                // Some of the file is there. A second download has to wait.
                assert!(state.cancel());
            })
        })
        .await;
    assert_eq!(ready, Ok(false));
    assert!(!state.cancel());
    assert!(state.ready("1.1.0").is_none());
    assert!(copy.is_unchanged());

    site.offer("1.1.0", &signature, Answer::Whole(file));
    let ready = state
        .run(|stop| download(&updater, "1.1.0", stop, |_, _| {}))
        .await;
    assert_eq!(ready, Ok(true));
    assert!(state.ready("1.1.0").is_some());
    assert!(state.ready("1.2.0").is_none());
}

#[tokio::test]
async fn only_one_download_runs_at_a_time() {
    let state = SelfUpdate::default();
    let first = state.run(|mut stop| async move {
        stop.wait_for(|stop| *stop).await.ok();
        Ok(None)
    });
    let second = async {
        let result = state.run(|_| async { Ok(None) }).await;
        assert_eq!(result.unwrap_err().kind, UpdateProblemKind::Busy);
        assert!(state.cancel());
    };
    assert_eq!(tokio::join!(first, second).0, Ok(false));
}

/// Root may write everywhere, so the test means nothing there.
fn is_root(folder: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    folder.metadata().unwrap().uid() == 0
}

#[tokio::test]
async fn a_folder_without_write_permission_is_named_before_and_after_the_download() {
    let (site, key, file) = (Site::start().await, key(), new_app());
    let copy = Copy::new(&key);
    if is_root(copy.folder.path()) {
        return;
    }
    assert_eq!(check_replaceable(&copy.file()), Ok(()));
    site.offer("1.1.0", &sign(&key, &file, "1.1.0"), Answer::Whole(file));
    let ready = copy.get(&site, "1.1.0").await.unwrap().unwrap();

    let allow = |mode| {
        std::fs::set_permissions(copy.folder.path(), PermissionsExt::from_mode(mode)).unwrap()
    };
    allow(0o555);
    let before = check_replaceable(&copy.file());
    let after = ready.install();
    allow(0o755);
    for problem in [before.unwrap_err(), after.unwrap_err()] {
        assert_eq!(
            problem.kind,
            UpdateProblemKind::NoPermission,
            "{:?}",
            problem.detail
        );
    }
    assert!(copy.is_unchanged());
}

#[test]
fn an_app_without_a_public_key_has_no_updates_of_its_own() {
    assert!(!has_key(Copy::with_key("").app.handle()));
    assert!(has_key(Copy::new(&key()).app.handle()));
}
