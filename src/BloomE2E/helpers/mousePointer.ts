// Read this machine's monitors with their scale factors, and read and move the mouse pointer.
//
// Where the pointer is when Bloom starts can decide what Bloom does: Windows Forms creates a window
// that has no saved place centred on the monitor under the pointer, at that monitor's scale factor.
// A test of that has to put the pointer on a chosen monitor, which nothing over CDP can do, so it
// goes through the Win32 API, from PowerShell.
//
// Every position and size here is in real pixels: the PowerShell process is made per-monitor aware,
// since a process that is only system aware sees a monitor of another scale through a scale of its
// own. Moving the pointer takes it from a person who is using this computer, so only a test that
// runs where it cannot disturb a person (on CI, or with BLOOM_E2E_DONT_DISTURB=0) uses this, and it
// puts the pointer back where it found it.

import { slowed } from "../fixtures/slowMode";
import { runPowerShell } from "./fileExplorer";

/** One monitor, in real pixels. */
export interface IMonitorWithScale {
    left: number;
    top: number;
    width: number;
    height: number;
    /** The monitor's dots per inch: 96 at 100%, 120 at 125%, 144 at 150%. */
    dpi: number;
    primary: boolean;
}

const kPointerClass = `
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class BloomPointer {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
  delegate bool MonitorEnumProc(IntPtr monitor, IntPtr dc, ref RECT rect, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorEnumProc proc, IntPtr data);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  static readonly IntPtr PER_MONITOR_AWARE_V2 = new IntPtr(-4);
  const uint MONITORINFOF_PRIMARY = 1;
  static BloomPointer() { SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2); }
  // One line per monitor: left, top, width, height, dpi, 1 when it is the primary.
  public static string Monitors() {
    var lines = new List<string>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref RECT r, IntPtr d) => {
      var info = new MONITORINFO(); info.cbSize = Marshal.SizeOf(info);
      GetMonitorInfo(m, ref info);
      uint dx, dy; GetDpiForMonitor(m, 0, out dx, out dy);
      var b = info.rcMonitor;
      lines.Add(b.Left + "\\t" + b.Top + "\\t" + (b.Right - b.Left) + "\\t" + (b.Bottom - b.Top) + "\\t" + dx
        + "\\t" + ((info.dwFlags & MONITORINFOF_PRIMARY) != 0 ? 1 : 0));
      return true;
    }, IntPtr.Zero);
    return string.Join("\\n", lines);
  }
  public static string Where() {
    POINT p; GetCursorPos(out p); return p.X + "\\t" + p.Y;
  }
  public static string MoveTo(int x, int y) {
    SetCursorPos(x, y);
    return Where();
  }
}
'@`;

/** Run `body` after the class above. */
function runPointerScript(body: string): Promise<string> {
    return runPowerShell(
        `$ErrorActionPreference = 'Stop'\n${kPointerClass}\n${body}`,
        {},
        slowed(60000),
    );
}

/** Read the "x<tab>y" that Where() and MoveTo() print. */
function parsePoint(output: string): { x: number; y: number } {
    const [x, y] = output.split("\t").map(Number);
    return { x, y };
}

/** Every monitor of this machine, with its scale factor. */
export async function listMonitorsWithScale(): Promise<IMonitorWithScale[]> {
    const output = await runPointerScript("[BloomPointer]::Monitors()");
    return output
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => {
            const [left, top, width, height, dpi, primary] = line
                .split("\t")
                .map(Number);
            return { left, top, width, height, dpi, primary: primary === 1 };
        });
}

/** Where the mouse pointer is, in real pixels. */
export async function getPointerPosition(): Promise<{ x: number; y: number }> {
    return parsePoint(await runPointerScript("[BloomPointer]::Where()"));
}

/** Move the mouse pointer to this point, in real pixels, and say where it ended up. */
export async function movePointerTo(point: {
    x: number;
    y: number;
}): Promise<{ x: number; y: number }> {
    return parsePoint(
        await runPointerScript(
            `[BloomPointer]::MoveTo(${Math.round(point.x)}, ${Math.round(point.y)})`,
        ),
    );
}

/** The middle of a monitor, in real pixels. */
export function middleOf(monitor: IMonitorWithScale): { x: number; y: number } {
    return {
        x: monitor.left + Math.floor(monitor.width / 2),
        y: monitor.top + Math.floor(monitor.height / 2),
    };
}
