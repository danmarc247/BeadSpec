//! Protocol tests: each one starts the real `beadspec-mcp` program and talks to it over stdio.
mod changes;
mod client;
#[cfg(unix)]
mod insight;
mod projects;
mod protocol;
mod real;
