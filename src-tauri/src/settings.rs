use crate::permissions::ProjectPermission;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use tauri::AppHandle;
use tauri::Manager;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct BinaryPaths {
    pub bd: String,
    pub openspec: String,
    pub ruflo: String,
    pub gitnexus: String,
    pub cass: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct FeatureFlags {
    pub openspec: bool,
    pub ruflo: bool,
}

impl Default for FeatureFlags {
    fn default() -> Self {
        Self {
            openspec: true,
            ruflo: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    pub features: FeatureFlags,
    pub binary_paths: BinaryPaths,
    pub actor: String,
    pub quick_capture_shortcut: String,
    /// Whether an MCP client may choose what the window shows.
    pub follow_mcp: bool,
    /// Opt-in: read local coding-agent token logs (~/.claude, ~/.codex, OpenCode) for Cost analysis.
    pub local_agent_costs: bool,
    /// Explicit permission level per project path (`view_only`, `normal`, `full`).
    pub project_permissions: BTreeMap<String, ProjectPermission>,
    /// Per-project overrides for integrations (`openspec`, `gascity`, `gitnexus`, `ruflo`, `git`, `trackers`).
    pub project_integrations: BTreeMap<String, BTreeMap<String, bool>>,
    /// Per-project opt-in switches for curated extensions.
    pub project_extensions: BTreeMap<String, BTreeMap<String, bool>>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            features: FeatureFlags::default(),
            binary_paths: BinaryPaths::default(),
            actor: "me".to_string(),
            quick_capture_shortcut: "CmdOrCtrl+Shift+N".to_string(),
            follow_mcp: false,
            local_agent_costs: false,
            project_permissions: BTreeMap::new(),
            project_integrations: BTreeMap::new(),
            project_extensions: BTreeMap::new(),
        }
    }
}

/// The module switches of the app. The window keeps them itself and writes this copy for
/// programs that cannot ask it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ModuleSwitches {
    pub enable_open_spec: bool,
    pub enable_gas_city: bool,
    pub enable_git_code_views: bool,
}

impl ModuleSwitches {
    const ALL_OFF: Self = Self {
        enable_open_spec: false,
        enable_gas_city: false,
        enable_git_code_views: false,
    };
}

impl Default for ModuleSwitches {
    fn default() -> Self {
        Self {
            enable_open_spec: true,
            enable_gas_city: true,
            enable_git_code_views: true,
        }
    }
}

/// Mirrors the file layout written by @tauri-apps/plugin-store:
/// `{ "settings": { ... }, "modules": { ... } }`
#[derive(Debug, Clone, Default)]
pub struct StoredSettings {
    pub settings: AppSettings,
    pub modules: ModuleSwitches,
}

impl StoredSettings {
    /// OpenSpec has two switches: the module, and one that older versions saved.
    pub fn openspec_is_on(&self) -> bool {
        self.modules.enable_open_spec && self.settings.features.openspec
    }

    /// For a program that cannot tell what the person switched off.
    pub fn all_off() -> Self {
        Self {
            settings: AppSettings::default(),
            modules: ModuleSwitches::ALL_OFF,
        }
    }
}

/// Read the settings in the app's data folder. Missing ones are the default. `None` means that
/// the file cannot be read, which also happens for a moment while the app writes it.
pub fn read_settings(data_dir: &Path) -> Option<StoredSettings> {
    let content = match std::fs::read_to_string(data_dir.join("settings.json")) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Some(StoredSettings::default())
        }
        Err(_) => return None,
    };
    let mut store: serde_json::Map<String, serde_json::Value> =
        serde_json::from_str(&content).ok()?;
    // Each on its own, so that one unknown value does not switch a module back on.
    let settings = store.remove("settings").map(serde_json::from_value);
    let modules = store.remove("modules").map(serde_json::from_value);
    Some(StoredSettings {
        settings: settings.and_then(Result::ok).unwrap_or_default(),
        modules: modules.map_or_else(ModuleSwitches::default, |modules| {
            modules.unwrap_or(ModuleSwitches::ALL_OFF)
        }),
    })
}

pub fn load_settings(app: &AppHandle) -> AppSettings {
    app.path()
        .app_data_dir()
        .ok()
        .and_then(|dir| read_settings(&dir))
        .map(|stored| stored.settings)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_settings_file_of_an_older_version_still_loads() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("settings.json"),
            r#"{"settings":{"actor":"ana","density":"compact","zoom":1.2,"theme":"oled",
            "binaryPaths":{"bd":"/opt/bd","dolt":"/opt/dolt"},
            "notificationPrefs":{"assignment":false,"unblock":true,"comment":true,"globalMute":true}}}"#,
        )
        .unwrap();
        let settings = read_settings(dir.path()).unwrap().settings;
        assert_eq!(settings.actor, "ana");
        assert_eq!(settings.binary_paths.bd, "/opt/bd");
        assert!(settings.project_permissions.is_empty());
        assert!(settings.project_integrations.is_empty());
        assert!(settings.project_extensions.is_empty());
    }

    #[test]
    fn loads_project_permissions_and_integration_overrides() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("settings.json"),
            r#"{"settings":{
                "projectPermissions":{"ssh://build-box/srv/app":"normal","/local/app":"view_only"},
                "projectIntegrations":{"/local/app":{"openspec":false,"gitnexus":true}},
                "projectExtensions":{"/local/app":{"stringer":true}}
            }}"#,
        )
        .unwrap();
        let settings = read_settings(dir.path()).unwrap().settings;
        assert_eq!(
            settings.project_permissions.get("ssh://build-box/srv/app"),
            Some(&ProjectPermission::Normal)
        );
        assert_eq!(
            settings.project_permissions.get("/local/app"),
            Some(&ProjectPermission::ViewOnly)
        );
        assert_eq!(
            settings
                .project_integrations
                .get("/local/app")
                .and_then(|map| map.get("openspec")),
            Some(&false)
        );
        assert_eq!(
            settings
                .project_extensions
                .get("/local/app")
                .and_then(|map| map.get("stringer")),
            Some(&true)
        );
    }
}
