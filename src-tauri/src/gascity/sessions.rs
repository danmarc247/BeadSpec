//! New sessions, and rigs that are copied from git: gc accepts both first and ends them later.
use super::operations::{prefix, target};
use super::*;
use serde_json::json;

/// gc accepts a request first and reports the result as an event. A start takes a few seconds,
/// a refused name less than one.
const RESULT_LIMIT: Duration = Duration::from_secs(20);
const RESULT_POLL: Duration = Duration::from_millis(700);
const SESSION_STARTED: &str = "request.result.session.create";
const RIG_CREATED: &str = "request.result.rig.create";
const REQUEST_FAILED: &str = "request.failed";
/// More than any provider takes as the first message on its command line.
const MAX_MESSAGE: usize = 64 * 1024;

fn one_line(value: &str, what: &str) -> Result<Option<String>, String> {
    let value = value.trim();
    if value.len() > 256 || value.chars().any(char::is_control) {
        return Err(format!("The {what} must be one line of up to 256 bytes."));
    }
    Ok((!value.is_empty()).then(|| value.to_owned()))
}

impl NewSession {
    fn body(&self) -> Result<Value, String> {
        let mut body = json!({
            "kind": match self.source {
                SessionSource::Agent => "agent",
                SessionSource::Provider => "provider",
            },
            "name": target(&self.name)?,
        });
        if let Some(alias) = one_line(&self.alias, "short name")? {
            body["alias"] = json!(target(&alias)?);
        }
        if let Some(title) = one_line(&self.title, "title")? {
            body["title"] = json!(title);
        }
        let message = self.message.trim();
        if message.len() > MAX_MESSAGE || message.contains('\0') {
            return Err("The first message is too long.".into());
        }
        if !message.is_empty() {
            body["message"] = json!(message);
        }
        if !self.options.is_empty() {
            body["options"] = json!(self.options);
        }
        Ok(body)
    }
}

impl GasCity {
    /// Starts a session and waits a short while for the result. `None` when gc still works on it.
    pub async fn start_session(
        &self,
        city_path: &str,
        new: &NewSession,
    ) -> Result<Option<SessionRow>, String> {
        let body = new.body()?;
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let accepted = api
            .post(name, &["sessions"], &[], Some(&body))
            .await
            .map_err(|error| error.message)?;
        let done = city.follow(&accepted, SESSION_STARTED).await?;
        let session = done.and_then(|payload| payload.get("session").cloned());
        Ok(session.and_then(|session| {
            city.reader()
                .sessions(&[session], &[], &HashMap::new())
                .pop()
        }))
    }

    /// Copies a project from its git address and adds it as a rig. Returns false when gc still
    /// works on it.
    pub async fn clone_rig(&self, city_path: &str, new: &RigClone) -> Result<bool, String> {
        let address = new.address.trim();
        // A password in the address would end up in arguments and logs.
        let is_plain = reqwest::Url::parse(address).is_ok_and(|url| {
            url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
        });
        if !is_plain {
            return Err("Enter an https address without a user name or password.".into());
        }
        let mut body = json!({ "name": target(&new.name)?, "git_url": address });
        if !new.prefix.trim().is_empty() {
            body["prefix"] = json!(prefix(&new.prefix)?);
        }
        if !new.branch.trim().is_empty() {
            body["default_branch"] = json!(target(&new.branch)?);
        }
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let accepted = api
            .post(name, &["rigs"], &[], Some(&body))
            .await
            .map_err(|error| error.message)?;
        Ok(city.follow(&accepted, RIG_CREATED).await?.is_some())
    }
}

impl City {
    /// Waits for the event that ends an accepted request. `None` when it has not come yet.
    async fn follow(&self, accepted: &Value, done: &str) -> Result<Option<Value>, String> {
        let (api, name) = self.writable()?;
        let Some(request) = text(accepted, "request_id") else {
            return Ok(None);
        };
        let until = Instant::now() + RESULT_LIMIT;
        while Instant::now() < until {
            tokio::time::sleep(RESULT_POLL).await;
            let read = |kind: &str| {
                let kind = kind.to_owned();
                async move {
                    let query = [("type", kind.as_str()), ("since", "5m"), ("limit", "50")];
                    api.city(name, &["events"], &query).await
                }
            };
            // The request goes on, whether or not this read works.
            let (finished, failed) = tokio::join!(read(done), read(REQUEST_FAILED));
            let find = |answer: Result<Value, String>| {
                list(&answer.unwrap_or_default(), "items")
                    .iter()
                    .filter_map(|event| event.get("payload"))
                    .find(|payload| text(payload, "request_id").as_deref() == Some(&request))
                    .cloned()
            };
            if let Some(payload) = find(failed) {
                return Err(text(&payload, "error_message")
                    .unwrap_or_else(|| "Gas City could not finish this.".into()));
            }
            if let Some(payload) = find(finished) {
                return Ok(Some(payload));
            }
        }
        Ok(None)
    }
}
