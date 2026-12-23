//! A Unix socket in a folder that only its owner can enter.
use std::fs::Permissions;
use std::io::{self, ErrorKind};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};
use tokio::net::{UnixListener, UnixStream};

fn folder(data_dir: &Path) -> PathBuf {
    data_dir.join("run")
}

fn socket(data_dir: &Path) -> PathBuf {
    folder(data_dir).join("mcp.sock")
}

fn me() -> u32 {
    // SAFETY: geteuid has no arguments and cannot fail.
    unsafe { libc::geteuid() }
}

/// Make the folder private before the socket appears in it, so that there is no moment in
/// which someone else could connect.
fn prepare(folder: &Path) -> io::Result<()> {
    if let Some(parent) = folder.parent() {
        std::fs::create_dir_all(parent)?;
    }
    match std::fs::DirBuilder::new().mode(0o700).create(folder) {
        Err(error) if error.kind() != ErrorKind::AlreadyExists => return Err(error),
        _ => {}
    }
    let found = std::fs::symlink_metadata(folder)?;
    if !found.is_dir() || found.uid() != me() {
        return Err(io::Error::other(format!(
            "{} is not a folder of this user",
            folder.display()
        )));
    }
    std::fs::set_permissions(folder, Permissions::from_mode(0o700))
}

/// Removes the socket when the app stops listening.
pub struct Place(PathBuf);

impl Drop for Place {
    fn drop(&mut self) {
        std::fs::remove_file(&self.0).ok();
    }
}

pub struct Server(UnixListener);

impl Server {
    pub async fn bind(data_dir: &Path) -> io::Result<(Self, Place)> {
        prepare(&folder(data_dir))?;
        let path = socket(data_dir);
        match UnixStream::connect(&path).await {
            Ok(_) => return Err(ErrorKind::AddrInUse.into()),
            // Left behind by an app that was killed.
            Err(error) if error.kind() == ErrorKind::ConnectionRefused => {
                std::fs::remove_file(&path)?
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
        let listener = UnixListener::bind(&path)?;
        let place = Place(path);
        std::fs::set_permissions(&place.0, Permissions::from_mode(0o600))?;
        Ok((Self(listener), place))
    }

    pub async fn accept(&mut self) -> io::Result<UnixStream> {
        loop {
            let (stream, _) = self.0.accept().await?;
            if is_mine(&stream) {
                return Ok(stream);
            }
        }
    }
}

/// The permissions already keep others out. This also holds if someone loosens them.
fn is_mine(stream: &UnixStream) -> bool {
    stream.peer_cred().is_ok_and(|peer| peer.uid() == me())
}

pub async fn connect(data_dir: &Path) -> io::Result<Option<UnixStream>> {
    match UnixStream::connect(socket(data_dir)).await {
        Ok(stream) if is_mine(&stream) => Ok(Some(stream)),
        Ok(_) => Err(ErrorKind::PermissionDenied.into()),
        Err(error)
            if matches!(
                error.kind(),
                ErrorKind::NotFound | ErrorKind::ConnectionRefused
            ) =>
        {
            Ok(None)
        }
        Err(error) => Err(error),
    }
}
