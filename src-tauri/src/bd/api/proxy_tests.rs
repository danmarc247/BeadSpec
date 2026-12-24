use super::*;
use std::path::PathBuf;

#[test]
fn recognises_a_server_of_bd() {
    let is = |args: &[&str]| is_server(args);
    assert!(is(&["/usr/bin/bd", "serve"]));
    assert!(is(&[
        "/home/linuxbrew/Cellar/beads/1.4.2/bin/beads",
        "serve"
    ]));
    assert!(is(&[
        "bd",
        "-C",
        "/work/harbor",
        "serve",
        "--addr",
        "127.0.0.1:0"
    ]));
    assert!(is(&[
        "/bin/sh",
        "-c",
        "…",
        "sh",
        "/usr/bin/bd",
        "-C",
        "/work/harbor",
        "serve"
    ]));
    assert!(!is(&["bd", "list"]));
    assert!(!is(&["vite", "serve"]));
    assert!(!is(&["wsl.exe", "-d", "Ubuntu", "--", "bd", "serve"]));
    assert!(!is(&["ssh", "harbor", "bd", "serve"]));
}

#[test]
fn finds_the_folder_a_server_works_in() {
    let cwd = Path::new("/home/dev");
    let of = |args: &[&str], cwd| folder_of(args, cwd);
    assert_eq!(of(&["bd", "serve"], Some(cwd)), Some(cwd.to_owned()));
    assert_eq!(
        of(&["bd", "-C", "harbor", "serve"], Some(cwd)),
        Some(cwd.join("harbor"))
    );
    assert_eq!(of(&["bd", "serve"], None), None);
}

#[test]
fn only_a_folder_with_a_database_of_its_own_is_elsewhere() {
    let root = tempfile::tempdir().unwrap();
    let folder = |name: &str| {
        let folder = root.path().join(name);
        std::fs::create_dir_all(folder.join(".beads")).unwrap();
        folder
    };
    let (ours, other, worktree) = (folder("ours"), folder("other"), folder("worktree"));
    std::fs::write(worktree.join(".beads/redirect"), "../ours/.beads").unwrap();
    std::fs::create_dir_all(ours.join("src")).unwrap();
    let beads_dir = canonical(&ours.join(".beads"));
    let elsewhere = |folder: PathBuf| is_elsewhere(Some(folder), &beads_dir);

    assert!(elsewhere(other));
    assert!(elsewhere(root.path().join("deleted")));
    assert!(!elsewhere(ours.clone()));
    assert!(!elsewhere(ours.join("src")));
    assert!(!elsewhere(worktree));
    assert!(!is_elsewhere(None, &beads_dir));
}

#[cfg(unix)]
mod processes {
    use super::*;
    use tokio::process::{Child, Command};

    /// A project whose record names a process that stands in for the proxy.
    struct Project {
        dir: tempfile::TempDir,
        proxy: Child,
        _port: tokio::net::TcpListener,
    }

    impl Project {
        async fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            std::fs::create_dir_all(dir.path().join(".beads/dolt")).unwrap();
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let proxy = sleep();
            let project = Self {
                dir,
                proxy,
                _port: listener,
            };
            project.write(&format!(
                r#"{{"pid": {}, "port": {port}}}"#,
                project.pid().unwrap()
            ));
            project
        }
        fn beads_dir(&self) -> PathBuf {
            self.dir.path().join(".beads")
        }
        fn write(&self, record: &str) {
            std::fs::write(self.beads_dir().join("dolt/proxy.pid"), record).unwrap();
        }
        fn pid(&self) -> Option<i64> {
            self.proxy.id().map(i64::from)
        }
        async fn has_ended(&mut self) -> bool {
            tokio::time::timeout(Duration::from_millis(500), self.proxy.wait())
                .await
                .is_ok()
        }
        /// Looks like `bd -C <project> serve` in the list of processes.
        fn serve(&self) -> Child {
            let script = ["-c", "sleep 60; true", "bd", "-C"];
            let mut command = Command::new("/bin/sh");
            command.args(script).arg(self.dir.path()).arg("serve");
            command.kill_on_drop(true).spawn().unwrap()
        }
    }

    fn sleep() -> Child {
        let mut command = Command::new("sleep");
        command.arg("60").kill_on_drop(true).spawn().unwrap()
    }

    #[tokio::test]
    async fn ends_the_proxy_that_came_with_the_server() {
        let mut project = Project::new().await;
        end_after(&project.beads_dir(), None).await;
        assert!(project.has_ended().await);
    }

    #[tokio::test]
    async fn keeps_a_proxy_that_ran_before_the_server() {
        let mut project = Project::new().await;
        let before = running(&project.beads_dir()).await;
        assert_eq!(before, project.pid());
        end_after(&project.beads_dir(), before).await;
        assert!(!project.has_ended().await);
    }

    #[tokio::test]
    async fn keeps_the_proxy_while_another_server_uses_it_and_ends_it_after_the_last_one() {
        let mut project = Project::new().await;
        let mut other = project.serve();
        end_after(&project.beads_dir(), None).await;
        assert!(!project.has_ended().await);

        // The other server joined the proxy that the first one had started.
        other.kill().await.unwrap();
        end_after(&project.beads_dir(), project.pid()).await;
        assert!(project.has_ended().await);
    }

    #[tokio::test]
    async fn a_server_of_another_project_does_not_keep_the_proxy() {
        let mut project = Project::new().await;
        let other = Project::new().await;
        let _server = other.serve();
        end_after(&project.beads_dir(), None).await;
        assert!(project.has_ended().await);
    }

    #[tokio::test]
    async fn ignores_records_that_name_no_process_or_port() {
        let mut project = Project::new().await;
        let pid = project.pid().unwrap();
        let free_port = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        for record in [
            r#"{"pid": 0, "port": 4000}"#.to_owned(),
            r#"{"pid": -1, "port": 4000}"#.to_owned(),
            format!(r#"{{"pid": {pid}, "port": 0}}"#),
            format!(r#"{{"pid": {pid}, "port": 70000}}"#),
            // The proxy is gone and its process ID belongs to another program.
            format!(r#"{{"pid": {pid}, "port": {free_port}}}"#),
            "not JSON".to_owned(),
        ] {
            project.write(&record);
            assert_eq!(running(&project.beads_dir()).await, None, "{record}");
            end_after(&project.beads_dir(), None).await;
        }
        assert!(!project.has_ended().await);
    }
}
