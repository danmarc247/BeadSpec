use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::AppHandle;
use tauri::Manager;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct NotificationPrefs {
    pub assignment: bool,
    pub unblock: bool,
    pub comment: bool,
    pub global_mute: bool,
}

impl Default for NotificationPrefs {
    fn default() -> Self {
        Self {
            assignment: true,
            unblock: true,
            comment: true,
            global_mute: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct BinaryPaths {
    pub bd: String,
    pub openspec: String,
    pub ruflo: String,
    pub dolt: String,
    pub gitnexus: String,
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
    pub density: String,
    pub zoom: f64,
    pub notification_prefs: NotificationPrefs,
    /// Whether an MCP client may choose what the window shows.
    pub follow_mcp: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            features: FeatureFlags::default(),
            binary_paths: BinaryPaths::default(),
            actor: "me".to_string(),
            quick_capture_shortcut: "CmdOrCtrl+Shift+N".to_string(),
            density: "default".to_string(),
            zoom: 1.0,
            notification_prefs: NotificationPrefs::default(),
            follow_mcp: false,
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
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct StoredSettings {
    pub settings: AppSettings,
    pub modules: ModuleSwitches,
}

/// Read the settings in the app's data folder. Anything missing or unreadable is the default.
pub fn read_settings(data_dir: &Path) -> StoredSettings {
    std::fs::read_to_string(data_dir.join("settings.json"))
        .ok()
        .and_then(|content| serde_json::from_str(&content).ok())
        .unwrap_or_default()
}

pub fn load_settings(app: &AppHandle) -> AppSettings {
    app.path()
        .app_data_dir()
        .map(|dir| read_settings(&dir).settings)
        .unwrap_or_default()
}
