//! Gas City's extmsg adapter bindings. A pack with its own routing (e.g.
//! discord-gateway) must be configured independently.
use super::{GasCity, MAX_ROWS};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;

#[derive(Debug, Deserialize, Serialize, Type)]
pub struct ExternalConversation {
    scope_id: String,
    provider: String,
    account_id: String,
    conversation_id: String,
    #[serde(default)]
    parent_conversation_id: String,
    kind: String,
}

#[derive(Debug, Deserialize, Serialize, Type)]
pub struct ExternalChatBinding {
    #[serde(alias = "ID")]
    id: String,
    #[serde(alias = "Conversation")]
    conversation: ExternalConversation,
    #[serde(alias = "SessionID")]
    session_id: String,
    #[serde(alias = "AgentName", default)]
    agent_name: String,
}

#[derive(Debug, Deserialize, Type)]
pub struct ExternalChatChange {
    action: String,
    conversation: ExternalConversation,
    target: String,
    name: String,
}

fn identifier(value: &str) -> Result<(), String> {
    if value.is_empty()
        || value.len() > 512
        || value.trim() != value
        || value.chars().any(char::is_control)
    {
        return Err("Enter a non-empty ID without surrounding spaces or control characters".into());
    }
    Ok(())
}

fn request(change: &ExternalChatChange) -> Result<(&'static str, Value), String> {
    let c = &change.conversation;
    for field in [
        &c.scope_id,
        &c.provider,
        &c.account_id,
        &c.conversation_id,
        &change.name,
    ] {
        identifier(field)?;
    }
    if !matches!(c.kind.as_str(), "dm" | "room" | "thread") {
        return Err("Choose a direct message, room or thread".into());
    }
    if !c.parent_conversation_id.is_empty() {
        identifier(&c.parent_conversation_id)?;
    }
    let mut body = json!({"conversation": c});
    match change.target.as_str() {
        "agent" => body["agent_name"] = json!(change.name),
        "session" => body["session_id"] = json!(change.name),
        _ => return Err("Choose an agent or session".into()),
    }
    let endpoint = match change.action.as_str() {
        "bind" => "bind",
        "handoff" if change.target == "agent" => {
            body["replace"] = json!(true);
            "bind"
        }
        // Always include the exact conversation AND target. A target-only
        // removal would disconnect every conversation attached to it.
        "unbind" => "unbind",
        _ => return Err("Unknown conversation action or target".into()),
    };
    Ok((endpoint, body))
}

fn bindings_from(value: &Value) -> Result<Vec<ExternalChatBinding>, String> {
    let rows = value["items"]
        .as_array()
        .ok_or("Missing conversation bindings")?;
    if rows.len() > MAX_ROWS {
        return Err(format!(
            "More than {MAX_ROWS} bindings. Inspect this session in Gas City."
        ));
    }
    rows.iter()
        .map(|row| {
            serde_json::from_value(row.clone())
                .map_err(|_| "Unreadable conversation binding".into())
        })
        .collect()
}

impl GasCity {
    pub(crate) async fn bindings(
        &self,
        path: &str,
        session_id: &str,
    ) -> Result<Vec<ExternalChatBinding>, String> {
        identifier(session_id)?;
        let city = self.open(path).await?;
        let (api, name) = city.writable()?;
        let result = api
            .city(name, &["extmsg", "bindings"], &[("session_id", session_id)])
            .await?;
        bindings_from(&result)
    }

    pub(crate) async fn change_binding(
        &self,
        path: &str,
        change: &ExternalChatChange,
    ) -> Result<(), String> {
        let (endpoint, body) = request(change)?;
        let city = self.open(path).await?;
        let (api, name) = city.writable()?;
        let result = api
            .post(name, &["extmsg", endpoint], &[], Some(&body))
            .await
            .map_err(|err| err.message)?;
        if endpoint == "unbind" && result["unbound"].as_array().is_none_or(Vec::is_empty) {
            return Err("No matching route was removed. Check the conversation and target.".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn change() -> ExternalChatChange {
        serde_json::from_value(json!({
            "action":"bind", "target":"session", "name":"s1",
            "conversation":{"scope_id":"harbor","provider":"telegram","account_id":"default","kind":"thread","conversation_id":"42","parent_conversation_id":"12"}
        })).unwrap()
    }

    #[test]
    fn only_a_handoff_replaces_and_disconnects_are_narrow() {
        let mut action = change();
        let (_, bind) = request(&action).unwrap();
        assert_eq!(bind["session_id"], "s1");
        assert!(bind.get("replace").is_none());
        action.action = "handoff".into();
        assert!(request(&action).is_err());
        action.target = "agent".into();
        let (path, handoff) = request(&action).unwrap();
        assert_eq!(path, "bind");
        assert_eq!(handoff["replace"], true);
        assert!(handoff.get("session_id").is_none());
        action.action = "unbind".into();
        let (path, removal) = request(&action).unwrap();
        assert_eq!(path, "unbind");
        assert_eq!(removal["agent_name"], "s1");
        assert_eq!(removal["conversation"]["parent_conversation_id"], "12");
        action.conversation.conversation_id.clear();
        assert!(request(&action).is_err());
    }

    #[test]
    fn accepts_the_gc_wire_shape_and_discards_metadata() {
        let rows = bindings_from(&json!({"items": [{
            "ID":"b1", "Conversation":change().conversation, "SessionID":"s1", "Metadata":{"secret":"private"}
        }]})).unwrap();
        assert_eq!(rows[0].id, "b1");
        assert!(!serde_json::to_string(&rows).unwrap().contains("private"));
        assert!(bindings_from(&json!({})).is_err());
    }
}
