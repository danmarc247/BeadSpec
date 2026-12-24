//! Chat with agents from Slack and Discord. Tokens only go in; no command returns one.
use crate::gascity::chat::{model::*, Chat};
use tauri::State;

/// Reads files and asks `gc` about its configuration. Starts and changes nothing.
#[tauri::command]
pub async fn inspect_city_chat(
    city_path: String,
    chat: State<'_, Chat>,
) -> Result<CityChat, String> {
    chat.inspect(&city_path).await
}

/// Stores the values on the computer of the city. An empty value keeps the stored one.
#[tauri::command]
pub async fn save_slack_values(
    city_path: String,
    bot_token: String,
    app_token: String,
    workspace: String,
    chat: State<'_, Chat>,
) -> Result<CityChat, String> {
    chat.save_values(&city_path, &bot_token, &app_token, &workspace)
        .await
}

#[tauri::command]
pub async fn delete_slack_values(
    city_path: String,
    chat: State<'_, Chat>,
) -> Result<CityChat, String> {
    chat.delete_values(&city_path).await
}

/// The commands and changes of an action, without running anything.
#[tauri::command]
pub async fn preview_chat_action(
    city_path: String,
    action: ChatAction,
    chat: State<'_, Chat>,
) -> Result<ChatPlan, String> {
    chat.preview(&city_path, &action).await
}

/// Runs the commands that `preview_chat_action` showed and the user confirmed.
#[tauri::command]
pub async fn run_chat_action(
    city_path: String,
    action: ChatAction,
    confirmed_command: String,
    chat: State<'_, Chat>,
) -> Result<ChatResult, String> {
    chat.perform(&city_path, &action, &confirmed_command).await
}
