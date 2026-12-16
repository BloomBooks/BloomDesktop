// The window in which Publish > Audio or Video plays the book while ffmpeg records the screen.
//
// That window is WinForms, outside every page that CDP can see, so this finds it among Bloom's
// top-level windows and reads its frame through the Win32 window manager, from PowerShell.
// rightClickWindow presses the real right mouse button over it, as a person does; it moves the
// pointer, so only a test that runs where it cannot disturb a person (on CI, or with
// BLOOM_E2E_DONT_DISTURB=0) uses it.

import { execFile } from "node:child_process";
import { slowed } from "../fixtures/slowMode";
import { listTopLevelWindows } from "./windowStacking";

/** A top-level window's frame, as the window manager has it. */
export interface IWindowFrame {
    /** Whether the window has a title bar (WS_CAPTION). */
    hasTitleBar: boolean;
    /** Whether the window has a sizing border (WS_THICKFRAME). */
    hasSizingBorder: boolean;
    /** The window's rectangle on the desktop, border and title bar included. */
    left: number;
    top: number;
    width: number;
    height: number;
}

const kFrameClass = `
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Threading;
public static class BloomFrame {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, int dx, int dy, uint data, UIntPtr extra);
  // Per-monitor aware, so that rectangles and the pointer are in real pixels on every monitor; a
  // process that is only system aware sees a monitor of another scale through a scale of its own.
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  static readonly IntPtr PER_MONITOR_AWARE_V2 = new IntPtr(-4);
  const int GWL_STYLE = -16;
  const int WS_CAPTION = 0x00C00000, WS_THICKFRAME = 0x00040000;
  const uint MOUSEEVENTF_RIGHTDOWN = 0x8, MOUSEEVENTF_RIGHTUP = 0x10;
  // The window's frame: title bar, sizing border, left, top, width, height.
  public static string Describe(long hwnd) {
    SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2);
    var h = new IntPtr(hwnd);
    var style = GetWindowLong(h, GWL_STYLE);
    RECT r; if (!GetWindowRect(h, out r)) return "error GetWindowRect";
    return ((style & WS_CAPTION) == WS_CAPTION ? 1 : 0) + "\\t" + ((style & WS_THICKFRAME) != 0 ? 1 : 0)
      + "\\t" + r.Left + "\\t" + r.Top + "\\t" + (r.Right - r.Left) + "\\t" + (r.Bottom - r.Top);
  }
  // Press and release the right mouse button at the middle of the window, then put the pointer back.
  public static string RightClick(long hwnd) {
    SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2);
    RECT r; if (!GetWindowRect(new IntPtr(hwnd), out r)) return "error GetWindowRect";
    POINT before; GetCursorPos(out before);
    SetCursorPos((r.Left + r.Right) / 2, (r.Top + r.Bottom) / 2);
    Thread.Sleep(200);
    mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, UIntPtr.Zero);
    Thread.Sleep(100);
    mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, UIntPtr.Zero);
    Thread.Sleep(200);
    SetCursorPos(before.X, before.Y);
    return "ok";
  }
}
'@`;

function runPowerShell(
    body: string,
    env: Record<string, string>,
): Promise<string> {
    const script = `$ErrorActionPreference = 'Stop'\n${kFrameClass}\n${body}`;
    return new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            {
                encoding: "utf8",
                // Passed in the environment so that nothing needs quoting for PowerShell.
                env: { ...process.env, ...env },
                timeout: slowed(60000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
}

/**
 * The handle of the recording window of the Bloom process `pid` while it shows, or 0 when it does
 * not. Bloom titles the window "Recording in Progress..." (or, for a book that it records
 * sideways, "Recording in Progress. Showing sideways..."), which `title` must be in Bloom's UI
 * language.
 */
export async function findRecordingWindow(
    pid: number,
    title: string,
): Promise<number> {
    const showing = (await listTopLevelWindows(pid)).filter(
        (w) => w.visible && w.title === title,
    );
    return showing.length > 0 ? showing[0].hwnd : 0;
}

/** The frame of window `hwnd`, in the desktop's real pixels. */
export async function getWindowFrame(hwnd: number): Promise<IWindowFrame> {
    const output = await runPowerShell(
        "[BloomFrame]::Describe([long]$env:BLOOM_E2E_HWND)",
        { BLOOM_E2E_HWND: String(hwnd) },
    );
    const parts = output.split("\t");
    if (parts.length !== 6)
        throw new Error(
            `Could not read the frame of window ${hwnd}: ${output}`,
        );
    const [titleBar, sizing, left, top, width, height] = parts;
    return {
        hasTitleBar: titleBar === "1",
        hasSizingBorder: sizing === "1",
        left: Number(left),
        top: Number(top),
        width: Number(width),
        height: Number(height),
    };
}

/** Right-click the middle of window `hwnd` with the real mouse, and put the pointer back. */
export async function rightClickWindow(hwnd: number): Promise<void> {
    const result = await runPowerShell(
        "[BloomFrame]::RightClick([long]$env:BLOOM_E2E_HWND)",
        { BLOOM_E2E_HWND: String(hwnd) },
    );
    if (result !== "ok")
        throw new Error(`Could not right-click window ${hwnd}: ${result}`);
}
