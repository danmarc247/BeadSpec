//! Listen for changes, leaving rendering, truncation and filtering to the
//! regular snapshot readers. Gas City sends one JSON data line per SSE frame.
use super::{needs_you::check, GasCity};
use serde::Deserialize;
use std::time::Duration;
use tokio::time::{sleep_until, timeout, Instant};

#[derive(Default)]
struct Frames {
    line: Vec<u8>,
    heartbeat: bool,
    changed: bool,
}

impl Frames {
    fn push(&mut self, bytes: &[u8], session: bool) -> Result<bool, String> {
        let mut refresh = false;
        for part in bytes.split_inclusive(|byte| *byte == b'\n') {
            if self.line.len() + part.len() > 1024 * 1024 {
                return Err("Oversized Gas City stream frame".into());
            }
            self.line.extend_from_slice(part);
            if !self.line.ends_with(b"\n") {
                continue;
            }
            let line = self.line.trim_ascii();
            if line.is_empty() {
                refresh |= self.changed && !self.heartbeat;
                self.changed = false;
                self.heartbeat = false;
            } else if let Some(kind) = line.strip_prefix(b"event:") {
                self.heartbeat = kind.trim_ascii() == b"heartbeat";
            } else if let Some(data) = line.strip_prefix(b"data:") {
                // Reads themselves are recorded. Never trigger a new read
                // for our own supervisor requests, even in housekeeping mode.
                self.changed |= session || city_changed(data);
            }
            self.line.clear();
        }
        Ok(refresh)
    }
}

fn city_changed(data: &[u8]) -> bool {
    #[derive(Deserialize)]
    struct Event<'a> {
        r#type: &'a str,
    }
    serde_json::from_slice::<Event>(data).is_ok_and(|event| event.r#type != "supervisor.request")
}

impl GasCity {
    pub(crate) async fn watch_stream(
        &self,
        city_path: &str,
        session_id: Option<&str>,
        refresh: impl Fn() -> Result<(), String>,
    ) -> Result<(), String> {
        if let Some(id) = session_id {
            check(id)?;
        }
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let mut response = match session_id {
            Some(id) => {
                api.stream(&["v0", "city", name, "session", id, "stream"])
                    .await?
            }
            None => {
                api.stream(&["v0", "city", name, "events", "stream"])
                    .await?
            }
        };
        // City streams start at the current head. Read once after subscribing
        // to close the gap between the initial snapshot and the connection.
        refresh()?;
        let mut frames = Frames::default();
        let mut dirty = false;
        let mut next = Instant::now();
        loop {
            tokio::select! {
                // Coalesce bursts without starving updates in a busy city.
                biased;
                _ = sleep_until(next), if dirty => {
                    refresh()?;
                    dirty = false;
                }
                // The supervisor sends a heartbeat every 15 seconds.
                chunk = timeout(Duration::from_secs(45), response.chunk()) => {
                    let bytes = chunk.map_err(|_| "Gas City stream timed out")?
                        .map_err(|_| "Gas City stream interrupted")?
                        .ok_or("Gas City stream closed")?;
                    if frames.push(&bytes, session_id.is_some())? && !dirty {
                        dirty = true;
                        next = Instant::now() + Duration::from_millis(750);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_waits_for_complete_frames_and_ignores_its_own_reads() {
        let mut frames = Frames::default();
        assert!(!frames
            .push(
                b"event: event\ndata: {\"type\":\"supervisor.request\"}\n\n",
                false
            )
            .unwrap());
        assert!(!frames.push(b"id: 5\r\nevent: event\r\nda", false).unwrap());
        assert!(!frames
            .push(b"ta: {\"type\":\"bead.created\"}\r\n", false)
            .unwrap());
        assert!(frames.push(b"\r\n", false).unwrap());
    }

    #[test]
    fn session_ignores_keepalives_and_coalesces_multiple_frames() {
        let mut frames = Frames::default();
        assert!(!frames
            .push(b": keepalive\n\nevent: heartbeat\ndata: {}\n\n", true)
            .unwrap());
        assert!(frames
            .push(
                b"event: turn\ndata: {}\n\nevent: pending\ndata: {}\n\n",
                true
            )
            .unwrap());
        assert!(!frames.push(b"\n", true).unwrap());
        assert!(frames.push(&vec![b'x'; 1024 * 1024 + 1], true).is_err());
    }
}
