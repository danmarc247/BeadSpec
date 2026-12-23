//! Protocol tests: each one starts the real `beadspec-mcp` program and talks to it over stdio.
#[cfg(unix)]
mod beads;
mod changes;
mod client;
mod follow;
#[cfg(unix)]
mod insight;
mod projects;
mod protocol;
mod real;
#[cfg(unix)]
#[path = "../../src/test_programs.rs"]
mod test_programs;
