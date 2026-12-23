//! How BeadSpec starts command-line tools.

/// `CREATE_NO_WINDOW`
#[cfg(windows)]
const NO_WINDOW: u32 = 0x0800_0000;

/// Windows gives a console program its own console window when a windowed app starts it.
/// The window takes the focus, and for `bd serve` it stays open. Call this on every
/// command that may run on Windows; elsewhere it does nothing.
pub(crate) trait HideConsole {
    fn hide_console(&mut self) -> &mut Self;
}

impl HideConsole for std::process::Command {
    fn hide_console(&mut self) -> &mut Self {
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(self, NO_WINDOW);
        self
    }
}

impl HideConsole for tokio::process::Command {
    fn hide_console(&mut self) -> &mut Self {
        #[cfg(windows)]
        self.creation_flags(NO_WINDOW);
        self
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::HideConsole;

    /// Prints the handle of the console window that the program itself has; 0 for none.
    const PRINT_CONSOLE_WINDOW: &str = "$k = Add-Type -Name K -PassThru -MemberDefinition \
        '[DllImport(\"kernel32.dll\")] public static extern System.IntPtr GetConsoleWindow();'; \
        [Console]::Out.Write($k::GetConsoleWindow().ToInt64())";
    const ARGS: [&str; 4] = [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        PRINT_CONSOLE_WINDOW,
    ];

    #[tokio::test]
    async fn tools_get_no_console_window() {
        let std = std::process::Command::new("powershell")
            .args(ARGS)
            .hide_console()
            .output()
            .unwrap();
        let tokio = tokio::process::Command::new("powershell")
            .args(ARGS)
            .hide_console()
            .output()
            .await
            .unwrap();
        for output in [std, tokio] {
            assert_eq!(String::from_utf8_lossy(&output.stdout), "0", "{output:?}");
        }
    }
}
