//! The credentials, which stay in the memory of this process.
//!
//! They come from the environment, or from the user for as long as the app runs. They are
//! never written to a file and never returned to the window.
use super::{TrackerConnection, TrackerError, TrackerErrorKind, TrackerKind};
use serde::Serialize;
use specta::Type;
use std::collections::HashMap;
use std::sync::Mutex;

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

#[derive(Default)]
pub struct TrackerCredentials {
    entered: Mutex<HashMap<Owner, Token>>,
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

    pub fn forget(&self, connection: &TrackerConnection) -> Result<(), TrackerError> {
        self.entered().remove(&owner(connection)?);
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
                        "BeadSpec needs a {} token to read the issues.",
                        connection.kind.name()
                    ),
                )
            })
    }
}
