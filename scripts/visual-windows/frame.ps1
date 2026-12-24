# Saves the app's main window with its frame as a PNG. Finds the window by process id,
# shows it behind all others without activating it, copies that window only, hides it again.
param([Parameter(Mandatory)][int]$AppProcessId, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
public static class AppWindow {
  delegate bool Visit(IntPtr window, IntPtr data);
  struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr target, uint flags);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int name, out Rect value, int size);

  public static void Save(uint wanted, string file) {
    SetProcessDpiAwarenessContext(new IntPtr(-4)); // per monitor, version 2
    IntPtr found = IntPtr.Zero;
    EnumWindows((window, data) => {
      uint process; GetWindowThreadProcessId(window, out process);
      var title = new StringBuilder(64); GetWindowText(window, title, 64);
      if (process != wanted || title.ToString() != "BeadSpec+") return true;
      found = window; return false;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) throw new Exception("The app has no window called BeadSpec+");
    // The size of the app's first start, 800x600 plus the frame, in the pixels of this monitor.
    Rect outer, client;
    GetWindowRect(found, out outer);
    GetClientRect(found, out client);
    int dpi = (int)GetDpiForWindow(found);
    int width = 800 * dpi / 96 + (outer.Right - outer.Left) - client.Right;
    int height = 600 * dpi / 96 + (outer.Bottom - outer.Top) - client.Bottom;
    // SWP_NOMOVE | SWP_NOACTIVATE, to the bottom; then SW_SHOWNOACTIVATE.
    SetWindowPos(found, new IntPtr(1), 0, 0, width, height, 0x12);
    ShowWindow(found, 4);
    SetWindowPos(found, new IntPtr(1), 0, 0, 0, 0, 0x13);
    try {
      System.Threading.Thread.Sleep(900);
      Rect all, frame;
      GetWindowRect(found, out all);
      DwmGetWindowAttribute(found, 9, out frame, 16); // DWMWA_EXTENDED_FRAME_BOUNDS: without the shadow
      using (var image = new Bitmap(all.Right - all.Left, all.Bottom - all.Top)) {
        using (var graphics = Graphics.FromImage(image)) {
          IntPtr target = graphics.GetHdc();
          bool done = PrintWindow(found, target, 2); // PW_RENDERFULLCONTENT
          graphics.ReleaseHdc(target);
          if (!done) throw new Exception("PrintWindow failed");
        }
        var visible = new Rectangle(frame.Left - all.Left, frame.Top - all.Top, frame.Right - frame.Left, frame.Bottom - frame.Top);
        using (var cut = image.Clone(visible, image.PixelFormat)) cut.Save(file);
      }
    } finally { ShowWindow(found, 0); }
  }
}
'@
[AppWindow]::Save($AppProcessId, $Out)
