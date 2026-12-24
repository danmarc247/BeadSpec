//! The credentials, which stay in the memory of this process.
//!
//! They come from the environment, or from the user for as long as the app runs. They are
//! never written to a file and never returned to the window.
use super::{
    read_issues, Limits, TrackerConnection, TrackerError, TrackerErrorKind, TrackerKind,
    TrackerReading,
};
use serde::Serialize;
use specta::Type;
use std::collections::HashMap;
use std::sync::Mutex;
use tokio::sync::broadcast;

/// A credential that cannot be printed by accident.
#[derive(Clone)]
pub struct Token(String);

impl std::fmt::Debug for Token {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Token(hidden)")
    }
}

impl Token {
    pub fn new(text: &str) -> Result<Self, TrackerError> {
        let text = text.trim();
        if text.is_empty() {
            return Err(TrackerError::invalid("Enter a token."));
        }
        if text.len() > 4096 || !text.chars().all(|c| c.is_ascii_graphic()) {
            return Err(TrackerError::invalid(
                "This is not a token. It must be one word without spaces or special characters.",
            ));
        }
        Ok(Self(text.to_owned()))
    }

    pub(super) fn reveal(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CredentialSource {
    /// Entered in the app, and forgotten when it closes.
    Session,
    Environment,
}

/// A token belongs to an address and an account, so that a changed address never gets it.
type Owner = (TrackerKind, String, String);

pub struct TrackerCredentials {
    entered: Mutex<HashMap<Owner, Token>>,
    /// Ends readings: those of one project, or all that use the same token.
    stops: broadcast::Sender<(Owner, Option<String>)>,
}

impl Default for TrackerCredentials {
    fn default() -> Self {
        Self {
            entered: Mutex::default(),
            stops: broadcast::channel(64).0,
        }
    }
}

fn owner(connection: &TrackerConnection) -> Result<Owner, TrackerError> {
    let connection = connection.normalized()?;
    Ok((connection.kind, connection.address, connection.account))
}

impl TrackerCredentials {
    fn entered(&self) -> std::sync::MutexGuard<'_, HashMap<Owner, Token>> {
        self.entered
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn save(&self, connection: &TrackerConnection, token: Token) -> Result<(), TrackerError> {
        self.entered().insert(owner(connection)?, token);
        Ok(())
    }

    /// Also ends the readings that still use the token.
    pub fn forget(&self, connection: &TrackerConnection) -> Result<(), TrackerError> {
        let owner = owner(connection)?;
        self.entered().remove(&owner);
        // Fails if nothing is being read.
        self.stops.send((owner, None)).ok();
        Ok(())
    }

    /// The token for this connection. `variable` reads an environment variable.
    pub fn find(
        &self,
        connection: &TrackerConnection,
        variable: impl Fn(&str) -> Option<String>,
    ) -> Result<Option<(Token, CredentialSource)>, TrackerError> {
        if let Some(token) = self.entered().get(&owner(connection)?) {
            return Ok(Some((token.clone(), CredentialSource::Session)));
        }
        Ok(variable(connection.kind.token_variable())
            .and_then(|text| Token::new(&text).ok())
            .map(|token| (token, CredentialSource::Environment)))
    }

    pub fn require(
        &self,
        connection: &TrackerConnection,
        variable: impl Fn(&str) -> Option<String>,
    ) -> Result<Token, TrackerError> {
        self.find(connection, variable)?
            .map(|(token, _)| token)
            .ok_or_else(|| {
                TrackerError::new(
                    TrackerErrorKind::NoToken,
                    format!(
                        "BeadSpec+ needs a {} token to read the issues.",
                        connection.kind.name()
                    ),
                )
            })
    }

    /// Ends the readings of this project that are still going on.
    pub fn stop(&self, connection: &TrackerConnection) -> Result<(), TrackerError> {
        let project = connection.normalized()?.project;
        self.stops.send((owner(connection)?, Some(project))).ok();
        Ok(())
    }

    /// Asks the tracker for its issues, until that is finished or stopped.
    pub async fn read(
        &self,
        connection: &TrackerConnection,
        variable: impl Fn(&str) -> Option<String>,
        limits: &Limits,
    ) -> Result<TrackerReading, TrackerError> {
        let (owner, project) = (owner(connection)?, connection.normalized()?.project);
        // Before the token is taken, so that no stop is missed.
        let mut stops = self.stops.subscribe();
        let token = self.require(connection, variable)?;
        let stopped = async {
            loop {
                match stops.recv().await {
                    Ok((of, only))
                        if of == owner && only.as_ref().is_none_or(|p| *p == project) =>
                    {
                        break
                    }
                    Ok(_) => {}
                    // Some were missed, and one of them may have been for this reading.
                    Err(_) => break,
                }
            }
        };
        tokio::select! {
            biased;
            () = stopped => Err(TrackerError::new(
                TrackerErrorKind::Stopped,
                "The reading was stopped before it was complete.",
            )),
            reading = read_issues(connection, &token, limits) => reading,
        }
    }
}
