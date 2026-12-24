//! Conversations of Gas City's extmsg service. A pack with its own routing (e.g.
//! discord-gateway) must be configured independently.
use super::{number, text, GasCity, MAX_ROWS};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;

/// The most messages that Gas City gives at once.
const MAX_MESSAGES: u32 = 500;

/// Compared as a whole: Gas City treats two IDs with another scope or parent as two conversations.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, Type)]
pub struct ExternalConversation {
    scope_id: String,
    provider: String,
    account_id: String,
    conversation_id: String,
    #[serde(default)]
    parent_conversation_id: String,
    kind: String,
}

/// What is known about external conversations in a city.
#[derive(Debug, Default, Serialize, Type)]
pub struct ExternalChat {
    /// Only those that run now. Gas City forgets them when it restarts.
    adapters: Vec<ExternalAdapter>,
    conversations: Vec<ExternalConversationRow>,
    sessions: Vec<ExternalSession>,
    /// Not everything is in the lists.
    truncated: bool,
}

#[derive(Debug, PartialEq, Deserialize, Serialize, Type)]
pub struct ExternalAdapter {
    provider: String,
    account_id: String,
    #[serde(default)]
    name: String,
}

#[derive(Debug, Serialize, Type)]
pub struct ExternalSession {
    id: String,
    name: String,
}

#[derive(Debug, Serialize, Type)]
pub struct ExternalConversationRow {
    conversation: ExternalConversation,
    /// Gets every message. Without a route, the group decides.
    route: Option<ExternalRoute>,
    group: Option<ExternalGroup>,
    /// Sessions, or agents without one, that read the conversation.
    readers: Vec<ExternalReader>,
    messages: u32,
}

#[derive(Debug, Serialize, Type)]
pub struct ExternalRoute {
    /// `agent` or `session`, as in a change.
    target: String,
    name: String,
    since: Option<String>,
}

#[derive(Debug, Serialize, Type)]
pub struct ExternalGroup {
    id: String,
    default_handle: Option<String>,
    last_handle: Option<String>,
    participants: Vec<ExternalParticipant>,
}

#[derive(Debug, Serialize, Type)]
pub struct ExternalParticipant {
    handle: String,
    session_id: String,
    session_name: String,
    public: bool,
}

#[derive(Debug, Serialize, Type)]
pub struct ExternalReader {
    name: String,
    /// Up to this message.
    read: u32,
}

#[derive(Debug, Serialize, Type)]
pub struct ExternalMessage {
    sequence: u32,
    /// From the chat service to the city.
    inbound: bool,
    author: String,
    is_bot: bool,
    text: String,
    at: Option<String>,
    attachments: u32,
}

/// Adds a session to the group of a conversation, or takes it out. Without a group, adding
/// creates one.
#[derive(Debug, Deserialize, Type)]
pub struct ExternalGroupChange {
    conversation: ExternalConversation,
    group_id: Option<String>,
    handle: String,
    /// None takes the participant out.
    session_id: Option<String>,
    public: bool,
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

impl ExternalConversation {
    fn check(&self) -> Result<(), String> {
        for field in [
            &self.scope_id,
            &self.provider,
            &self.account_id,
            &self.conversation_id,
        ] {
            identifier(field)?;
        }
        if !matches!(self.kind.as_str(), "dm" | "room" | "thread") {
            return Err("Choose a direct message, room or thread".into());
        }
        if !self.parent_conversation_id.is_empty() {
            identifier(&self.parent_conversation_id)?;
        }
        Ok(())
    }

    /// From the bead that Gas City keeps for a part of a conversation.
    fn of(bead: &Value) -> Option<Self> {
        let field = |name| text(&bead["metadata"], name).unwrap_or_default();
        let conversation = Self {
            scope_id: field("scope_id"),
            provider: field("provider"),
            account_id: field("account_id"),
            conversation_id: field("conversation_id"),
            parent_conversation_id: field("parent_conversation_id"),
            kind: field("conversation_kind"),
        };
        conversation.check().ok().map(|()| conversation)
    }
}

fn request(change: &ExternalChatChange) -> Result<(&'static str, Value), String> {
    let c = &change.conversation;
    c.check()?;
    identifier(&change.name)?;
    let mut body = json!({"conversation": c});
    match change.target.as_str() {
        "agent" => body["agent_name"] = json!(change.name),
        "session" => body["session_id"] = json!(change.name),
        _ => return Err("Choose an agent or session".into()),
    }
    let endpoint = match change.action.as_str() {
        "bind" => "bind",
        "handoff" => {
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

/// The open beads of the service, by what they stand for. Gas City has no other list of all
/// conversations.
struct Beads {
    bindings: Vec<Value>,
    groups: Vec<Value>,
    participants: Vec<Value>,
    readers: Vec<Value>,
    states: Vec<Value>,
}

fn items(value: &Value) -> Result<Vec<Value>, String> {
    // Gas City writes an empty list as null in some answers.
    match &value["items"] {
        Value::Array(items) => Ok(items.clone()),
        Value::Null if value.is_object() => Ok(Vec::new()),
        _ => Err("Unreadable answer about external conversations".into()),
    }
}

/// A number that a bead keeps as text.
fn stored(bead: &Value, name: &str) -> u32 {
    let text = text(&bead["metadata"], name).unwrap_or_default();
    text.parse().unwrap_or_default()
}

fn conversations(beads: &Beads) -> Vec<ExternalConversationRow> {
    let field = |bead: &Value, name| text(&bead["metadata"], name);
    let mut rows: Vec<ExternalConversationRow> = Vec::new();
    let mut each = |beads: &[Value], add: &dyn Fn(&Value, &mut ExternalConversationRow)| {
        for bead in beads {
            let Some(conversation) = ExternalConversation::of(bead) else {
                continue;
            };
            let known = rows.iter().position(|row| row.conversation == conversation);
            let at = known.unwrap_or_else(|| {
                rows.push(ExternalConversationRow {
                    conversation,
                    route: None,
                    group: None,
                    readers: Vec::new(),
                    messages: 0,
                });
                rows.len() - 1
            });
            add(bead, &mut rows[at]);
        }
    };
    each(&beads.states, &|bead, row| {
        row.messages = stored(bead, "next_sequence").saturating_sub(1);
    });
    each(&beads.bindings, &|bead, row| {
        let target = field(bead, "agent_name")
            .map(|name| ("agent", name))
            .or_else(|| Some(("session", field(bead, "session_id")?)));
        row.route = target.map(|(target, name)| ExternalRoute {
            target: target.into(),
            name,
            since: field(bead, "bound_at"),
        });
    });
    each(&beads.readers, &|bead, row| {
        row.readers
            .extend(field(bead, "session_id").map(|name| ExternalReader {
                name,
                read: stored(bead, "last_read_sequence"),
            }));
    });
    each(&beads.groups, &|bead, row| {
        let id = text(bead, "id").unwrap_or_default();
        let own = |other: &&Value| field(other, "group_id").as_ref() == Some(&id);
        let participants = beads.participants.iter().filter(own);
        row.group = Some(ExternalGroup {
            default_handle: field(bead, "default_handle"),
            last_handle: field(bead, "last_addressed_handle"),
            participants: participants
                .filter_map(|other| {
                    Some(ExternalParticipant {
                        handle: field(other, "handle")?,
                        session_id: field(other, "session_id").unwrap_or_default(),
                        session_name: field(other, "session_name").unwrap_or_default(),
                        public: field(other, "public").as_deref() == Some("true"),
                    })
                })
                .collect(),
            id,
        });
    });
    rows.sort_by_cached_key(|row| {
        let c = &row.conversation;
        [&c.provider, &c.account_id, &c.conversation_id].map(String::clone)
    });
    rows
}

fn message(entry: &Value) -> ExternalMessage {
    let actor = &entry["Actor"];
    ExternalMessage {
        sequence: number(entry, "Sequence").unwrap_or_default(),
        inbound: entry["Kind"] == "inbound",
        author: text(actor, "display_name")
            .or_else(|| text(actor, "id"))
            .or_else(|| text(entry, "SourceSessionID"))
            .unwrap_or_default(),
        is_bot: actor["is_bot"].as_bool().unwrap_or_default(),
        text: text(entry, "Text").unwrap_or_default(),
        at: text(entry, "CreatedAt"),
        attachments: entry["Attachments"]
            .as_array()
            .map_or(0, |files| files.len() as u32),
    }
}

impl GasCity {
    pub(crate) async fn external_chat(&self, path: &str) -> Result<ExternalChat, String> {
        let city = self.open(path).await?;
        let (api, name) = city.writable()?;
        let limit = MAX_ROWS.to_string();
        let beads = |label: &'static str| {
            let query = [("label", label), ("limit", limit.as_str())];
            async move { items(&api.city(name, &["beads"], &query).await?) }
        };
        let (adapters, sessions, bindings, groups, participants, readers, states) = tokio::try_join!(
            api.city(name, &["extmsg", "adapters"], &[]),
            api.city(name, &["sessions"], &[]),
            beads("gc:extmsg-binding"),
            beads("gc:extmsg-group"),
            beads("gc:extmsg-participant"),
            beads("gc:extmsg-membership"),
            beads("gc:extmsg-transcript-state"),
        )?;
        let lists = [&bindings, &groups, &participants, &readers, &states];
        let truncated = lists.iter().any(|list| list.len() >= MAX_ROWS);
        let mut adapters: Vec<ExternalAdapter> = items(&adapters)?
            .into_iter()
            .filter_map(|adapter| serde_json::from_value(adapter).ok())
            .collect();
        adapters.sort_by(|a, b| (&a.provider, &a.account_id).cmp(&(&b.provider, &b.account_id)));
        Ok(ExternalChat {
            adapters,
            sessions: items(&sessions)?
                .iter()
                .filter_map(|session| {
                    let id = text(session, "id")?;
                    let name = ["alias", "session_name", "title"];
                    let name = name.iter().find_map(|field| text(session, field));
                    Some(ExternalSession {
                        name: name.unwrap_or_else(|| id.clone()),
                        id,
                    })
                })
                .take(MAX_ROWS)
                .collect(),
            conversations: conversations(&Beads {
                bindings,
                groups,
                participants,
                readers,
                states,
            }),
            truncated,
        })
    }

    /// The newest messages, oldest first.
    pub(crate) async fn external_messages(
        &self,
        path: &str,
        conversation: &ExternalConversation,
        limit: u32,
    ) -> Result<Vec<ExternalMessage>, String> {
        conversation.check()?;
        let city = self.open(path).await?;
        let (api, name) = city.writable()?;
        let limit = limit.clamp(1, MAX_MESSAGES).to_string();
        let query = [
            ("scope_id", conversation.scope_id.as_str()),
            ("provider", &conversation.provider),
            ("account_id", &conversation.account_id),
            ("conversation_id", &conversation.conversation_id),
            (
                "parent_conversation_id",
                &conversation.parent_conversation_id,
            ),
            ("kind", &conversation.kind),
            ("limit", &limit),
            ("order", "desc"),
        ];
        let answer = api.city(name, &["extmsg", "transcript"], &query).await?;
        let mut messages: Vec<_> = items(&answer)?.iter().map(message).collect();
        messages.sort_by_key(|message| message.sequence);
        Ok(messages)
    }

    pub(crate) async fn change_external_group(
        &self,
        path: &str,
        change: &ExternalGroupChange,
    ) -> Result<(), String> {
        change.conversation.check()?;
        identifier(&change.handle)?;
        let city = self.open(path).await?;
        let (api, name) = city.writable()?;
        let send = |method, endpoint: &'static str, body: Value| async move {
            api.change(method, name, &["extmsg", endpoint], &[], Some(&body))
                .await
                .map_err(|error| error.message)
        };
        let Some(session) = &change.session_id else {
            let group = change.group_id.as_ref().ok_or("There is no group")?;
            let body = json!({"group_id": group, "handle": change.handle});
            return send(Method::DELETE, "participants", body).await.map(|_| ());
        };
        identifier(session)?;
        let group = match &change.group_id {
            // Creating it again would reset its settings.
            Some(id) => id.clone(),
            None => {
                let body = json!({"root_conversation": change.conversation, "mode": "launcher", "default_handle": change.handle});
                let created = send(Method::POST, "groups", body).await?;
                text(&created, "ID").ok_or("Gas City did not name the new group")?
            }
        };
        let body = json!({"group_id": group, "handle": change.handle, "session_id": session, "public": change.public});
        send(Method::POST, "participants", body).await.map(|_| ())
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
        assert_eq!(request(&action).unwrap().1["replace"], true);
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

    fn bead(id: &str, conversation: &str, more: Value) -> Value {
        let mut bead = json!({"id": id, "metadata": {
            "scope_id": "harbor", "provider": "telegram", "account_id": "default",
            "conversation_id": conversation, "conversation_kind": "room", "parent_conversation_id": "",
        }});
        for (name, value) in more.as_object().unwrap() {
            bead["metadata"][name] = value.clone();
        }
        bead
    }

    /// Beads as gc 1.5.3 wrote them in a real city.
    fn harbor() -> Beads {
        Beads {
            bindings: vec![bead(
                "b1",
                "42",
                json!({"agent_name": "mayor", "session_id": "", "bound_at": "2026-12-24T18:03:08Z", "meta.secret": "private"}),
            )],
            groups: vec![bead(
                "g1",
                "77",
                json!({"default_handle": "boss", "mode": "launcher"}),
            )],
            participants: vec![
                json!({"id": "p1", "metadata": {"group_id": "g1", "handle": "boss", "public": "true", "session_id": "s1", "session_name": "mayor-1"}}),
                json!({"id": "p2", "metadata": {"group_id": "other", "handle": "stranger", "session_id": "s2"}}),
            ],
            readers: vec![bead(
                "m1",
                "42",
                json!({"session_id": "mayor", "last_read_sequence": "1"}),
            )],
            states: vec![
                bead("t1", "42", json!({"next_sequence": "3"})),
                bead("t2", "77", json!({"next_sequence": "1"})),
            ],
        }
    }

    #[test]
    fn the_parts_of_a_conversation_are_one_row() {
        let rows = conversations(&harbor());
        assert_eq!(rows.len(), 2);
        let route = rows[0].route.as_ref().unwrap();
        assert_eq!(
            (route.target.as_str(), route.name.as_str()),
            ("agent", "mayor")
        );
        assert_eq!(rows[0].messages, 2);
        assert_eq!(rows[0].readers[0].read, 1);
        assert!(rows[1].route.is_none());
        assert_eq!(rows[1].messages, 0);
        let group = rows[1].group.as_ref().unwrap();
        assert_eq!(group.default_handle.as_deref(), Some("boss"));
        assert_eq!(group.participants.len(), 1);
        assert!(group.participants[0].public);
        assert!(!serde_json::to_string(&rows).unwrap().contains("private"));
    }

    #[test]
    fn the_same_id_in_another_scope_or_thread_is_another_conversation() {
        let mut beads = harbor();
        beads.states = vec![
            bead("t1", "42", json!({"scope_id": "lake"})),
            bead(
                "t2",
                "42",
                json!({"conversation_kind": "thread", "parent_conversation_id": "7"}),
            ),
            bead("t3", "", json!({})),
        ];
        assert_eq!(conversations(&beads).len(), 4);
    }

    #[test]
    fn a_message_has_its_author_or_the_session_that_sent_it() {
        let entry = json!({"Sequence": 1, "Kind": "inbound", "Actor": {"id": "u1", "display_name": "Rosa", "is_bot": false},
            "Text": "Is the build green?", "SourceSessionID": "", "Attachments": null, "CreatedAt": "2026-12-24T18:00:00Z"});
        let inbound = message(&entry);
        assert!(inbound.inbound);
        assert_eq!(inbound.author, "Rosa");
        let entry = json!({"Sequence": 2, "Kind": "outbound", "Actor": {"id": "", "display_name": "", "is_bot": false}, "Text": "Yes",
            "SourceSessionID": "s1", "Attachments": [{"url": "https://files.example/1"}]});
        let outbound = message(&entry);
        assert_eq!((outbound.author.as_str(), outbound.attachments), ("s1", 1));
        assert!(items(&json!({"items": null})).unwrap().is_empty());
        assert!(items(&json!([])).is_err());
    }
}
