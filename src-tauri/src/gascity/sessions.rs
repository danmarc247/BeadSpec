//! New sessions.
use super::operations::target;
use super::*;
use serde_json::json;

/// gc accepts a request first and reports the result as an event. A start takes a few seconds,
/// a refused name less than one.
const RESULT_LIMIT: Duration = Duration::from_secs(20);
const RESULT_POLL: Duration = Duration::from_millis(700);
const RESULT_EVENT: &str = "request.result.session.create";
const FAILED_EVENT: &str = "request.failed";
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
        let Some(request) = text(&accepted, "request_id") else {
            return Ok(None);
        };
        let until = Instant::now() + RESULT_LIMIT;
        while Instant::now() < until {
            tokio::time::sleep(RESULT_POLL).await;
            let ask = |kind| {
                let query = [("type", kind), ("since", "5m"), ("limit", "50")];
                async move { api.city(name, &["events"], &query).await }
            };
            // The session exists or not, whether or not this read works.
            let (done, failed) = tokio::join!(ask(RESULT_EVENT), ask(FAILED_EVENT));
            let find = |answer: &Result<Value, String>| {
                let events = answer
                    .as_ref()
                    .map_or(&[][..], |value| list(value, "items"));
                events
                    .iter()
                    .filter_map(|event| event.get("payload"))
                    .find(|payload| text(payload, "request_id").as_deref() == Some(&request))
                    .cloned()
            };
            if let Some(payload) = find(&failed) {
                return Err(text(&payload, "error_message")
                    .unwrap_or_else(|| "Gas City could not start the session.".into()));
            }
            if let Some(session) = find(&done).and_then(|payload| payload.get("session").cloned()) {
                return Ok(city
                    .reader()
                    .sessions(&[session], &[], &HashMap::new())
                    .pop());
            }
        }
        Ok(None)
    }
}
