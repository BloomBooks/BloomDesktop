// Read and change the display mode (the resolution) of the monitor that a window is on.
//
// Bloom decides some things from the size of the monitor that its main window is on: Publish >
// Audio or Video records in a frameless window that covers the monitor only when the monitor is
// just the size of the video. A test of that has to give the monitor that size, which nothing
// over CDP can do, so it goes through the Win32 display API, from PowerShell.
//
// The change is dynamic: Windows does not write it to the registry, so the monitor goes back to
// its own mode at the next sign-in even when a test dies before it restores it. A test restores
// it with restoreDisplayMode in a finally block all the same, since the change otherwise lasts
// for the rest of the session. Changing a monitor's mode moves and resizes the windows on it, so
// only a test that runs where it cannot disturb a person (on CI, or with
// BLOOM_E2E_DONT_DISTURB=0) uses this.

import { execFile } from "node:child_process";
import { slowed } from "../fixtures/slowMode";

/** The monitor that a window is on, as the display API names and sizes it. */
export interface IMonitorMode {
    /** The monitor's device name, such as \\.\DISPLAY1. */
    device: string;
    width: number;
    height: number;
    /** Every width x height that the monitor offers, such as "1280x720". */
    modes: string[];
}

const kDisplayClass = `
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class BloomDisplay {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra; public int dmFields;
    public int dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
    public int dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct MONITORINFOEX {
    public int cbSize; public int l1, t1, r1, b1, l2, t2, r2, b2; public int dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
  }
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFOEX i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string dev, int n, ref DEVMODE m);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string dev, ref DEVMODE m, IntPtr hwnd, uint flags, IntPtr param);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string dev, IntPtr m, IntPtr hwnd, uint flags, IntPtr param);
  const int ENUM_CURRENT_SETTINGS = -1;
  const int DM_PELSWIDTH = 0x80000, DM_PELSHEIGHT = 0x100000;
  // The monitor nearest the window, as Screen.FromControl finds it: device, width, height, modes.
  public static string Describe(long hwnd) {
    var info = new MONITORINFOEX(); info.cbSize = Marshal.SizeOf(info);
    if (!GetMonitorInfo(MonitorFromWindow(new IntPtr(hwnd), 2), ref info)) return "error GetMonitorInfo";
    var cur = new DEVMODE(); cur.dmSize = (short)Marshal.SizeOf(cur);
    EnumDisplaySettings(info.szDevice, ENUM_CURRENT_SETTINGS, ref cur);
    var modes = new SortedSet<string>(); var m = new DEVMODE(); m.dmSize = (short)Marshal.SizeOf(m);
    for (int i = 0; EnumDisplaySettings(info.szDevice, i, ref m); i++) modes.Add(m.dmPelsWidth + "x" + m.dmPelsHeight);
    return info.szDevice + "\\t" + cur.dmPelsWidth + "\\t" + cur.dmPelsHeight + "\\t" + string.Join(" ", modes);
  }
  // Give the monitor this size until restored, without writing it to the registry.
  public static string Set(string dev, int width, int height) {
    var m = new DEVMODE(); m.dmSize = (short)Marshal.SizeOf(m);
    EnumDisplaySettings(dev, ENUM_CURRENT_SETTINGS, ref m);
    m.dmPelsWidth = width; m.dmPelsHeight = height; m.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT;
    var r = ChangeDisplaySettingsEx(dev, ref m, IntPtr.Zero, 0, IntPtr.Zero);
    return r == 0 ? "ok" : "error " + r;
  }
  // Put the monitor back in the mode that the registry holds for it.
  public static string Restore(string dev) {
    var r = ChangeDisplaySettingsEx(dev, IntPtr.Zero, IntPtr.Zero, 0, IntPtr.Zero);
    return r == 0 ? "ok" : "error " + r;
  }
}
'@`;

function runPowerShell(
    body: string,
    env: Record<string, string>,
): Promise<string> {
    const script = `$ErrorActionPreference = 'Stop'\n${kDisplayClass}\n${body}`;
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

/** The monitor that window `hwnd` is on, or the nearest one when it is off every monitor. */
export async function getMonitorOfWindow(hwnd: number): Promise<IMonitorMode> {
    const output = await runPowerShell(
        "[BloomDisplay]::Describe([long]$env:BLOOM_E2E_HWND)",
        { BLOOM_E2E_HWND: String(hwnd) },
    );
    const [device, width, height, modes] = output.split("\t");
    if (!device.startsWith("\\\\"))
        throw new Error(
            `Could not find the monitor of window ${hwnd}: ${output}`,
        );
    return {
        device,
        width: Number(width),
        height: Number(height),
        modes: (modes ?? "").split(" ").filter((m) => m.length > 0),
    };
}

/**
 * Give the monitor `device` the size `width` x `height` until restoreDisplayMode. Throws when
 * Windows refuses, with the code that ChangeDisplaySettingsEx returned.
 */
export async function setDisplayMode(
    device: string,
    width: number,
    height: number,
): Promise<void> {
    const result = await runPowerShell(
        "[BloomDisplay]::Set($env:BLOOM_E2E_DEVICE, [int]$env:BLOOM_E2E_WIDTH, [int]$env:BLOOM_E2E_HEIGHT)",
        {
            BLOOM_E2E_DEVICE: device,
            BLOOM_E2E_WIDTH: String(width),
            BLOOM_E2E_HEIGHT: String(height),
        },
    );
    if (result !== "ok")
        throw new Error(
            `Windows would not set ${device} to ${width}x${height}: ${result}`,
        );
}

/** Put the monitor `device` back in its own mode, the one that the registry holds for it. */
export async function restoreDisplayMode(device: string): Promise<void> {
    const result = await runPowerShell(
        "[BloomDisplay]::Restore($env:BLOOM_E2E_DEVICE)",
        { BLOOM_E2E_DEVICE: device },
    );
    if (result !== "ok")
        throw new Error(`Windows would not restore ${device}: ${result}`);
}
