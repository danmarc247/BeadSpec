//! GitNexus code index, read through the `gitnexus` CLI the user installed.
//!
//! Shapes and quirks were recorded from version 1.6.12; the fixtures are in
//! `tests/fixtures/gitnexus`. BeadSpec+ never downloads GitNexus itself.
pub mod analyze;
pub mod error;
pub mod flows;
pub mod impact;
pub mod index;
pub(crate) mod runner;
pub mod session;
pub mod symbols;

#[cfg(test)]
mod fake;
#[cfg(test)]
mod real_cli_test;

pub use error::{GitnexusError, GitnexusErrorKind};
