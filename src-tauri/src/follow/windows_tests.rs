//! Who can open the pipe, asked of Windows itself.
//!
//! A second user account is not needed: Windows decides by the identity in the token of the
//! thread. The tests take the user and the administrators out of a copy of the token, and try
//! to open the pipe with what is left. That token still belongs to "Everyone".
use super::*;
use std::fs::OpenOptions;
use std::os::windows::io::AsRawHandle;
use windows_sys::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, HANDLE};
use windows_sys::Win32::Security::Authorization::{
    ConvertSecurityDescriptorToStringSecurityDescriptorW, GetSecurityInfo, SE_KERNEL_OBJECT,
};
use windows_sys::Win32::Security::{
    CreateRestrictedToken, CreateWellKnownSid, EqualSid, GetTokenInformation,
    ImpersonateLoggedOnUser, RevertToSelf, TokenUser, WinBuiltinAdministratorsSid,
    DACL_SECURITY_INFORMATION, DISABLE_MAX_PRIVILEGE, OWNER_SECURITY_INFORMATION, PSID,
    SECURITY_MAX_SID_SIZE, SID_AND_ATTRIBUTES, TOKEN_ALL_ACCESS, TOKEN_USER,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

fn worked(result: i32) {
    assert_ne!(result, 0, "{}", io::Error::last_os_error());
}

struct Token(HANDLE);

impl Drop for Token {
    fn drop(&mut self) {
        // SAFETY: the handle is ours and is closed once.
        unsafe { CloseHandle(self.0) };
    }
}

fn own_token() -> Token {
    let mut token: HANDLE = std::ptr::null_mut();
    // SAFETY: `token` receives a handle that `Token` closes.
    worked(unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_ALL_ACCESS, &mut token) });
    Token(token)
}

/// Memory for a structure that Windows fills in, aligned for the pointers in it.
type Buffer = [u64; 32];

/// The user of the token. The identifier points into the buffer.
fn user(token: &Token, buffer: &mut Buffer) -> PSID {
    let mut length = 0;
    // SAFETY: the buffer is as long as stated, and holds a TOKEN_USER afterwards.
    unsafe {
        worked(GetTokenInformation(
            token.0,
            TokenUser,
            buffer.as_mut_ptr().cast(),
            size_of::<Buffer>() as u32,
            &mut length,
        ));
        (*buffer.as_ptr().cast::<TOKEN_USER>()).User.Sid
    }
}

fn administrators(buffer: &mut Buffer) -> PSID {
    let mut length = size_of::<Buffer>() as u32;
    assert!(length >= SECURITY_MAX_SID_SIZE);
    let sid: PSID = buffer.as_mut_ptr().cast();
    // SAFETY: the buffer is as long as stated.
    worked(unsafe {
        CreateWellKnownSid(
            WinBuiltinAdministratorsSid,
            std::ptr::null_mut(),
            sid,
            &mut length,
        )
    });
    sid
}

/// Runs the work on a thread that has neither this user nor the administrators in its token.
fn as_somebody_else<T: Send>(work: impl FnOnce() -> T + Send) -> T {
    std::thread::scope(|scope| {
        scope
            .spawn(|| {
                let own = own_token();
                let (mut first, mut second): (Buffer, Buffer) = ([0; 32], [0; 32]);
                let taken_out = [user(&own, &mut first), administrators(&mut second)].map(|sid| {
                    SID_AND_ATTRIBUTES {
                        Sid: sid,
                        Attributes: 0,
                    }
                });
                let mut other: HANDLE = std::ptr::null_mut();
                // SAFETY: the lists are as long as stated, and `other` receives a handle.
                worked(unsafe {
                    CreateRestrictedToken(
                        own.0,
                        DISABLE_MAX_PRIVILEGE,
                        taken_out.len() as u32,
                        taken_out.as_ptr(),
                        0,
                        std::ptr::null(),
                        0,
                        std::ptr::null(),
                        &mut other,
                    )
                });
                let other = Token(other);
                // SAFETY: only this thread changes, and it ends after the work.
                worked(unsafe { ImpersonateLoggedOnUser(other.0) });
                let result = work();
                // SAFETY: ends the line above.
                worked(unsafe { RevertToSelf() });
                result
            })
            .join()
            .unwrap()
    })
}

fn open(name: &str) -> io::Result<std::fs::File> {
    OpenOptions::new().read(true).write(true).open(name)
}

fn is_refused<T>(result: io::Result<T>) -> bool {
    result.is_err_and(|error| error.raw_os_error() == Some(ERROR_ACCESS_DENIED as i32))
}

fn new_name() -> String {
    format!("{PREFIX}test-{}", uuid::Uuid::new_v4().simple())
}

#[tokio::test]
async fn the_access_list_of_the_pipe_has_one_entry_for_the_owner() {
    let data = tempfile::tempdir().unwrap();
    let (server, _place) = Server::bind(data.path()).await.unwrap();

    let mut owner: PSID = std::ptr::null_mut();
    let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
    let mut text = std::ptr::null_mut();
    // SAFETY: the pipe is open during the calls. The descriptor and the text are copied or
    // compared before they are freed.
    let rule = unsafe {
        let status = GetSecurityInfo(
            server.next.as_raw_handle().cast(),
            SE_KERNEL_OBJECT,
            OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            &mut owner,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut descriptor,
        );
        assert_eq!(status, 0, "{}", io::Error::from_raw_os_error(status as i32));

        // For a program that runs as administrator, Windows can name the administrators as owner.
        let (mut first, mut second): (Buffer, Buffer) = ([0; 32], [0; 32]);
        let is_ours = EqualSid(owner, user(&own_token(), &mut first)) != 0
            || EqualSid(owner, administrators(&mut second)) != 0;
        assert!(is_ours, "the pipe belongs to somebody else");

        worked(ConvertSecurityDescriptorToStringSecurityDescriptorW(
            descriptor,
            SDDL_REVISION_1,
            DACL_SECURITY_INFORMATION,
            &mut text,
            std::ptr::null_mut(),
        ));
        let length = (0..).take_while(|&at| *text.add(at) != 0).count();
        let rule = String::from_utf16(std::slice::from_raw_parts(text, length)).unwrap();
        LocalFree(text.cast());
        LocalFree(descriptor);
        rule
    };
    // Nothing inherited (`P`), and a single entry that allows something (`A`), to the owner (`OW`).
    assert!(rule.starts_with("D:P(A;"), "{rule}");
    assert!(rule.ends_with(";;;OW)"), "{rule}");
    assert_eq!(rule.matches('(').count(), 1, "{rule}");
}

#[tokio::test]
async fn only_the_same_user_can_open_the_pipe() {
    let name = new_name();
    let _server = create(&name, true).unwrap();
    assert!(is_refused(as_somebody_else(|| open(&name))));
    open(&name).unwrap();

    // The same attempt works on a pipe for everyone, so it is the rule that refuses it.
    let name = new_name();
    let _server = create_with("D:P(A;;GA;;;WD)", &name, true).unwrap();
    as_somebody_else(|| open(&name)).unwrap();
}

#[tokio::test]
async fn nobody_else_can_answer_under_the_name_of_the_pipe() {
    let name = new_name();
    let _server = create(&name, true).unwrap();
    assert!(is_refused(create(&name, true)));

    // Without asking to be the first, only the rule of the existing pipe stands in the way.
    let runtime = tokio::runtime::Handle::current();
    let second = as_somebody_else(|| {
        let _entered = runtime.enter();
        create(&name, false).map(drop)
    });
    assert!(is_refused(second));
}
