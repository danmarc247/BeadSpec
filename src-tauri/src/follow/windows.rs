//! A named pipe that only its owner can open.
//!
//! Pipe names are visible to everyone on the computer, and whoever creates a name first owns
//! it. So the app makes up a new name each time and leaves it in its own data folder, which
//! other users cannot write to.
use std::ffi::c_void;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::net::windows::named_pipe::{
    ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
};
use windows_sys::Win32::Foundation::{LocalFree, ERROR_PIPE_BUSY};
use windows_sys::Win32::Security::Authorization::{
    ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows_sys::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};

/// Protected from inherited rights (`P`), everything (`GA`) for the owner (`OW`), nothing for
/// anyone else.
const OWNER_ONLY: &str = "D:P(A;;GA;;;OW)";
const PREFIX: &str = r"\\.\pipe\beadspec-mcp-";

fn name_file(data_dir: &Path) -> PathBuf {
    data_dir.join("run").join("mcp.pipe")
}

fn create(name: &str, first: bool) -> io::Result<NamedPipeServer> {
    create_with(OWNER_ONLY, name, first)
}

fn create_with(rule: &str, name: &str, first: bool) -> io::Result<NamedPipeServer> {
    let text: Vec<u16> = rule.encode_utf16().chain([0]).collect();
    let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
    // SAFETY: `text` ends with a zero, and `descriptor` receives memory that is freed below.
    let converted = unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            text.as_ptr(),
            SDDL_REVISION_1,
            &mut descriptor,
            std::ptr::null_mut(),
        )
    };
    if converted == 0 {
        return Err(io::Error::last_os_error());
    }
    let mut attributes = SECURITY_ATTRIBUTES {
        nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: descriptor,
        bInheritHandle: 0,
    };
    // SAFETY: `attributes` and the descriptor in it are valid during the call.
    let server = unsafe {
        ServerOptions::new()
            .first_pipe_instance(first)
            .reject_remote_clients(true)
            .create_with_security_attributes_raw(
                name,
                std::ptr::from_mut(&mut attributes).cast::<c_void>(),
            )
    };
    // SAFETY: the function above allocated it, and nothing uses it any more.
    unsafe { LocalFree(descriptor) };
    server
}

/// Removes the name when the app stops listening.
pub struct Place(PathBuf);

impl Drop for Place {
    fn drop(&mut self) {
        std::fs::remove_file(&self.0).ok();
    }
}

pub struct Server {
    name: String,
    next: NamedPipeServer,
}

impl Server {
    pub async fn bind(data_dir: &Path) -> io::Result<(Self, Place)> {
        if connect(data_dir).await?.is_some() {
            return Err(ErrorKind::AddrInUse.into());
        }
        let name = format!("{PREFIX}{}", uuid::Uuid::new_v4().simple());
        let next = create(&name, true)?;
        let file = name_file(data_dir);
        if let Some(folder) = file.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(&file, &name)?;
        Ok((Self { name, next }, Place(file)))
    }

    pub async fn accept(&mut self) -> io::Result<NamedPipeServer> {
        self.next.connect().await?;
        // Create the next one first, so that the name never disappears in between.
        let next = create(&self.name, false)?;
        Ok(std::mem::replace(&mut self.next, next))
    }
}

pub async fn connect(data_dir: &Path) -> io::Result<Option<NamedPipeClient>> {
    let name = match std::fs::read_to_string(name_file(data_dir)) {
        Ok(name) if name.starts_with(PREFIX) => name,
        Ok(_) => return Ok(None),
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    // The app is busy with another request for a moment at most.
    for _ in 0..50 {
        match ClientOptions::new().open(&name) {
            Ok(client) => return Ok(Some(client)),
            Err(error) if error.raw_os_error() == Some(ERROR_PIPE_BUSY as i32) => {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        }
    }
    Err(ErrorKind::TimedOut.into())
}

#[cfg(test)]
#[path = "windows_tests.rs"]
mod tests;
