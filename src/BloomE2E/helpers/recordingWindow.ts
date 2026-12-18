// The window in which Publish > Audio or Video plays the book while ffmpeg records the screen.
//
// That window is WinForms, outside every page that CDP can see, so this finds it among Bloom's
// top-level windows and reads its frame through the Win32 window manager, from PowerShell.
// rightClickWindow presses the real right mouse button over it, as a person does; it moves the
// pointer, so only a test that runs where it cannot disturb a person (on CI, or with
// BLOOM_E2E_DONT_DISTURB=0) uses it. closeWindowAsItsCloseButtonDoes closes it as its X does,
// without the mouse.

import { execFile } from "node:child_process";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "./api";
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
using System; using System.Runtime.InteropServices;
public static class BloomFrame {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, int dx, int dy, uint data, UIntPtr extra);
  // Per-monitor aware, so that rectangles and the pointer are in real pixels on every monitor; a
  // process that is only system aware sees a monitor of another scale through a scale of its own.
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  static readonly IntPtr PER_MONITOR_AWARE_V2 = new IntPtr(-4);
  const int GWL_STYLE = -16;
  const int WS_CAPTION = 0x00C00000, WS_THICKFRAME = 0x00040000;
  const uint MOUSEEVENTF_RIGHTDOWN = 0x8, MOUSEEVENTF_RIGHTUP = 0x10;
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint message, IntPtr w, IntPtr l);
  const uint WM_SYSCOMMAND = 0x0112;
  static readonly IntPtr SC_CLOSE = new IntPtr(0xF060);
  // The window's frame: title bar, sizing border, left, top, width, height.
  public static string Describe(long hwnd) {
    SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2);
    var h = new IntPtr(hwnd);
    var style = GetWindowLong(h, GWL_STYLE);
    RECT r; if (!GetWindowRect(h, out r)) return "error GetWindowRect";
    return ((style & WS_CAPTION) == WS_CAPTION ? 1 : 0) + "\\t" + ((style & WS_THICKFRAME) != 0 ? 1 : 0)
      + "\\t" + r.Left + "\\t" + r.Top + "\\t" + (r.Right - r.Left) + "\\t" + (r.Bottom - r.Top);
  }
  // Move the pointer to the middle of the window, then press and release the right mouse button there.
  public static string RightClick(long hwnd) {
    SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2);
    RECT r; if (!GetWindowRect(new IntPtr(hwnd), out r)) return "error GetWindowRect";
    SetCursorPos((r.Left + r.Right) / 2, (r.Top + r.Bottom) / 2);
    mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, UIntPtr.Zero);
    mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, UIntPtr.Zero);
    return "ok";
  }
  // Send the window the command that a click on its title bar's X sends (WM_SYSCOMMAND, SC_CLOSE),
  // so that it closes through the same code as for a person who clicks the X.
  public static string Close(long hwnd) {
    return PostMessage(new IntPtr(hwnd), WM_SYSCOMMAND, SC_CLOSE, IntPtr.Zero) ? "ok" : "error PostMessage";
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
 * The two titles that Bloom gives the recording window, in Bloom's UI language: "Recording in
 * Progress...", and "Recording in Progress. Showing sideways..." for a book that it records turned
 * on its side. Bloom turns a book on its side when the video would not fit on the screen the right
 * way up, as a portrait book does on a landscape screen too short for it (such as the CI runner's
 * 1024x768), so which title a recording gets depends on the monitor that it runs on.
 */
export async function getRecordingWindowTitles(page: Page): Promise<string[]> {
    return [
        await getUiString(
            page,
            "PublishTab.RecordVideo.RecordingInProgress",
            "Recording in Progress...",
        ),
        await getUiString(
            page,
            "PublishTab.RecordVideo.RecordingInProgressSideways",
            "Recording in Progress. Showing sideways in order to fit on your screen.",
        ),
    ];
}

/**
 * The handle of the recording window of the Bloom process `pid` while it shows, or 0 when it does
 * not. The window is the one titled `title`, which must be in Bloom's UI language, or titled any
 * one of `title` when it is a list, such as getRecordingWindowTitles gives.
 */
export async function findRecordingWindow(
    pid: number,
    title: string | readonly string[],
): Promise<number> {
    const titles = typeof title === "string" ? [title] : title;
    const showing = (await listTopLevelWindows(pid)).filter(
        (w) => w.visible && titles.includes(w.title),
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

/** Right-click the middle of window `hwnd` with the real mouse, which leaves the pointer there. */
export async function rightClickWindow(hwnd: number): Promise<void> {
    const result = await runPowerShell(
        "[BloomFrame]::RightClick([long]$env:BLOOM_E2E_HWND)",
        { BLOOM_E2E_HWND: String(hwnd) },
    );
    if (result !== "ok")
        throw new Error(`Could not right-click window ${hwnd}: ${result}`);
}

/**
 * Close window `hwnd` as the X on its title bar does: the window gets the same command (SC_CLOSE)
 * that a click on the X gives it, so it closes through the same code. The mouse does not move.
 */
export async function closeWindowAsItsCloseButtonDoes(
    hwnd: number,
): Promise<void> {
    const result = await runPowerShell(
        "[BloomFrame]::Close([long]$env:BLOOM_E2E_HWND)",
        { BLOOM_E2E_HWND: String(hwnd) },
    );
    if (result !== "ok")
        throw new Error(`Could not close window ${hwnd}: ${result}`);
}
