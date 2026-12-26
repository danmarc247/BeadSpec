//! A disposable project whose `bd` is `tests/fixtures/fake-bd.sh`.
use super::api::BeadsDataSource;
use serde_json::{json, Value};
use std::path::PathBuf;

pub(crate) struct FakeBd {
    project: tempfile::TempDir,
}

impl FakeBd {
    /// A project as bd 1.4 creates it: embedded database, journal off.
    pub fn new() -> Self {
        let fake = Self {
            project: tempfile::tempdir().unwrap(),
        };
        std::fs::create_dir(fake.data()).unwrap();
        std::fs::create_dir(fake.project.path().join(".beads")).unwrap();
        fake.write("calls", "");
        fake.write("events", "");
        fake.write("version", "bd version 1.4.1");
        fake.answer(
            "context",
            &json!({"beads_dir": fake.project.path().join(".beads"), "backend": "dolt",
                "dolt_mode": "embedded", "database": "T"}),
        );
        fake.answer("config-events-journal", &json!({"value": "false"}));
        fake.answer("config-dolt.auto-commit", &json!({"value": "on"}));
        fake.answer("commit", &json!({"branch": "main", "commit": "c1"}));
        fake.answer("count", &json!({"count": 0}));
        fake.answer("list", &json!([]));
        fake
    }
    fn data(&self) -> PathBuf {
        self.project.path().join(".fake-bd")
    }
    pub fn path(&self) -> String {
        self.project.path().to_string_lossy().into_owned()
    }
    pub fn write(&self, name: &str, text: &str) {
        // A rename, so that a running fake bd never reads half an answer.
        let temporary = self.data().join(format!("{name}.new"));
        std::fs::write(&temporary, text).unwrap();
        std::fs::rename(temporary, self.data().join(name)).unwrap();
    }
    pub fn read(&self, name: &str) -> String {
        std::fs::read_to_string(self.data().join(name)).unwrap()
    }
    pub fn answer(&self, name: &str, value: &Value) {
        self.write(name, &value.to_string());
    }
    /// Make a command fail until `recover` is called.
    pub fn fail(&self, name: &str, message: &str) {
        self.write(&format!("{name}.error"), message);
    }
    pub fn recover(&self, name: &str) {
        std::fs::remove_file(self.data().join(format!("{name}.error"))).unwrap();
    }
    /// Turn the journal on, with one record per line in `events`.
    pub fn journal(&self, records: &[Value]) {
        self.answer("config-events-journal", &json!({"value": "true"}));
        let lines: String = records.iter().map(|record| format!("{record}\n")).collect();
        self.write("events", &lines);
    }
    pub async fn connect(&self) -> BeadsDataSource {
        let binary = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/fake-bd.sh");
        let source = BeadsDataSource::connect(&self.path(), binary, "tester")
            .await
            .unwrap();
        self.forget_calls();
        source
    }
    pub fn forget_calls(&self) {
        self.write("calls", "");
    }
    pub fn calls(&self) -> Vec<String> {
        self.read("calls").lines().map(str::to_owned).collect()
    }
    /// How many calls started with `prefix`.
    pub fn count(&self, prefix: &str) -> usize {
        self.calls()
            .iter()
            .filter(|call| call.starts_with(prefix))
            .count()
    }
}
