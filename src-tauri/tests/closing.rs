//! Closing the main window of the real program. `bun run test:integration` runs this with a
//! temporary home folder, on Linux also with a virtual display.
#![cfg(any(target_os = "linux", windows))]
use std::process::{Child, Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

const START: Duration = Duration::from_secs(120);
const END: Duration = Duration::from_secs(30);

/// The running program. Ended with the test, whatever happens.
struct App(Child);

impl App {
    fn start() -> Self {
        let mut command = Command::new(env!("CARGO_BIN_EXE_beadspec"));
        command
            .stdin(Stdio::null())
            .env_remove("BEADSPEC_NO_DESKTOP_HOOKS")
            // The test looks for windows on the X display.
            .env_remove("WAYLAND_DISPLAY")
            .env("GDK_BACKEND", "x11");
        Self(command.spawn().unwrap())
    }
    fn exit_within(&mut self, time: Duration) -> Option<ExitStatus> {
        wait_for(time, || self.0.try_wait().unwrap())
    }
    /// Closes the main window like its close button, as soon as it is on the screen.
    fn close_main_window(&mut self) {
        let closed = wait_for(START, || {
            assert_eq!(self.0.try_wait().unwrap(), None, "ended too early");
            screen::close_main_window(self.0.id()).then_some(())
        });
        assert!(closed.is_some(), "the main window did not appear");
    }
}

impl Drop for App {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn wait_for<T>(time: Duration, mut check: impl FnMut() -> Option<T>) -> Option<T> {
    let end = Instant::now() + time;
    loop {
        match check() {
            None if Instant::now() < end => std::thread::sleep(Duration::from_millis(200)),
            result => return result,
        }
    }
}

#[test]
#[ignore = "opens windows: run `bun run test:integration`"]
fn closing_the_main_window_ends_the_program() {
    let mut app = App::start();
    app.close_main_window();
    let status = app.exit_within(END);
    let status = status.expect("the program goes on without its main window");
    assert!(status.success(), "{status}");
}

#[cfg(windows)]
mod screen {
    /// False when the program has no visible window.
    pub fn close_main_window(process: u32) -> bool {
        let script = format!("(Get-Process -Id {process}).CloseMainWindow()");
        let output = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .output()
            .unwrap();
        String::from_utf8_lossy(&output.stdout).trim() == "True"
    }
}

#[cfg(target_os = "linux")]
mod screen {
    use std::ffi::{c_char, c_int, c_long, c_uint, c_ulong, c_void, CStr};
    use std::ptr::{null, null_mut};

    type Display = *mut c_void;
    type Window = c_ulong;
    const VIEWABLE: c_int = 2;
    const CLIENT_MESSAGE: c_int = 33;

    #[repr(C)]
    struct Attributes {
        geometry: [c_int; 6],
        visual: *mut c_void,
        root: Window,
        class_and_gravity: [c_int; 4],
        planes: [c_ulong; 2],
        save_under: c_int,
        colormap: c_ulong,
        map_installed: c_int,
        map_state: c_int,
        rest: [c_long; 8],
    }
    /// XClientMessageEvent, filled up to the size of an XEvent.
    #[repr(C)]
    struct Message {
        kind: c_int,
        serial: c_ulong,
        send_event: c_int,
        display: Display,
        window: Window,
        message_type: c_ulong,
        format: c_int,
        data: [c_long; 5],
        rest: [c_long; 24],
    }
    type ErrorHandler = extern "C" fn(Display, *mut c_void) -> c_int;

    #[link(name = "X11")]
    extern "C" {
        fn XOpenDisplay(name: *const c_char) -> Display;
        fn XCloseDisplay(display: Display) -> c_int;
        fn XDefaultRootWindow(display: Display) -> Window;
        fn XSetErrorHandler(handler: ErrorHandler) -> *const c_void;
        fn XQueryTree(
            display: Display,
            window: Window,
            root: *mut Window,
            parent: *mut Window,
            children: *mut *mut Window,
            count: *mut c_uint,
        ) -> c_int;
        fn XFetchName(display: Display, window: Window, name: *mut *mut c_char) -> c_int;
        fn XGetWindowAttributes(display: Display, window: Window, to: *mut Attributes) -> c_int;
        fn XInternAtom(display: Display, name: *const c_char, only_existing: c_int) -> c_ulong;
        fn XSendEvent(
            display: Display,
            window: Window,
            propagate: c_int,
            mask: c_long,
            event: *mut Message,
        ) -> c_int;
        fn XSync(display: Display, discard: c_int) -> c_int;
        fn XFree(data: *mut c_void) -> c_int;
    }

    /// A window can disappear while it is being looked at. By default that ends the test program.
    extern "C" fn ignore_error(_: Display, _: *mut c_void) -> c_int {
        0
    }

    /// False when no window with the title of the main window is on the screen.
    /// The display belongs to this test, so the process is not compared.
    pub fn close_main_window(_process: u32) -> bool {
        // SAFETY: the signatures and layouts are those of Xlib, every pointer is valid during
        // its call, and the display is used by this thread only.
        unsafe {
            XSetErrorHandler(ignore_error);
            let display = XOpenDisplay(null());
            assert!(!display.is_null(), "no X display");
            let (mut root, mut parent, mut children, mut count) = (0, 0, null_mut(), 0);
            let top = XDefaultRootWindow(display);
            XQueryTree(
                display,
                top,
                &mut root,
                &mut parent,
                &mut children,
                &mut count,
            );
            let windows = (0..count as usize).map(|index| *children.add(index));
            let main = { windows }.find(|window| is_main(display, *window));
            if let Some(window) = main {
                let mut data = [0; 5];
                data[0] = XInternAtom(display, c"WM_DELETE_WINDOW".as_ptr(), 0) as c_long;
                let mut message = Message {
                    kind: CLIENT_MESSAGE,
                    serial: 0,
                    send_event: 1,
                    display,
                    window,
                    message_type: XInternAtom(display, c"WM_PROTOCOLS".as_ptr(), 0),
                    format: 32,
                    data,
                    rest: [0; 24],
                };
                XSendEvent(display, window, 0, 0, &mut message);
                XSync(display, 0);
            }
            if !children.is_null() {
                XFree(children.cast());
            }
            XCloseDisplay(display);
            main.is_some()
        }
    }

    unsafe fn is_main(display: Display, window: Window) -> bool {
        let mut name = null_mut();
        if XFetchName(display, window, &mut name) == 0 || name.is_null() {
            return false;
        }
        let is_main = CStr::from_ptr(name).to_bytes() == b"BeadSpec+";
        XFree(name.cast());
        let mut attributes = std::mem::zeroed::<Attributes>();
        is_main
            && XGetWindowAttributes(display, window, &mut attributes) != 0
            && attributes.map_state == VIEWABLE
    }
}
