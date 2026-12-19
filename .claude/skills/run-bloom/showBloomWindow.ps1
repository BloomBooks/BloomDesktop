# Bring a Bloom that an agent started onto a monitor, so that the developer can see it.
#
# A Bloom started under --automation with BLOOM_AUTOMATION_MONITOR=0 (or "headless") opens its
# main window below the primary monitor, off every screen, and out of the task bar. Activating it
# with SetForegroundWindow alone returns true and leaves it exactly as invisible as before: the
# window has to be moved onto a monitor. This script finds the process's main window (its largest
# visible top-level window that no visible window owns, the same rule as findBloomMainWindow in
# src/BloomE2E/helpers/windowStacking.ts), moves it onto the working area of one monitor, maximizes
# it there and brings it to the front. It changes nothing else about the window, so it stays out
# of the task bar and Alt-Tab.
#
# Usage (stock Windows PowerShell 5.1; nothing to install):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .claude/skills/run-bloom/showBloomWindow.ps1 `
#       -ProcessId <bloomPid> [-Monitor <n>]
#
# -Monitor 0 (the default) is the primary monitor. 1, 2, ... count the monitors left to right, the
# way BLOOM_AUTOMATION_MONITOR counts them (see AutomationWindowPlacement.MonitorsLeftToRight),
# which is NOT the number that Windows Settings prints on each monitor.
#
# Prints one line of JSON: the window's title, where it was and where it is now, whether it shows
# at its own centre (no other window covers it there), and whether it ended up in the foreground.
# Windows may refuse to give the keyboard focus to a window that a background process raises; the
# window is on the monitor and on top either way.
# Exit code is 0 when the window is on the monitor, 1 with a message on stderr otherwise.
param(
  [Parameter(Mandatory)][int]$ProcessId,
  [int]$Monitor = 0
)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class BloomMonitor {
  public int Left, Top; // the whole monitor's top-left corner, which orders the monitors
  public int WorkLeft, WorkTop, WorkWidth, WorkHeight; // its working area (without the task bar)
  public bool Primary;
}

public static class BloomShowWindow {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO {
    public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags;
  }
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdc, ref RECT rect, IntPtr data);

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc proc, IntPtr lParam);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc proc, IntPtr data);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO info);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint attach, uint attachTo, bool doAttach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);

  const uint GW_OWNER = 4, GA_ROOT = 2;
  const uint SWP_NOSIZE = 0x0001, SWP_NOMOVE = 0x0002, SWP_NOZORDER = 0x0004, SWP_NOACTIVATE = 0x0010, SWP_SHOWWINDOW = 0x0040;
  static readonly IntPtr HWND_TOPMOST = new IntPtr(-1), HWND_NOTOPMOST = new IntPtr(-2);
  const int SW_RESTORE = 9, SW_MAXIMIZE = 3;

  // Physical pixels throughout: without this a DPI-unaware PowerShell sees scaled monitor
  // rectangles and Windows scales the SetWindowPos coordinates again on the way to the window.
  public static void UsePhysicalPixels() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
  }

  public static IntPtr FindMainWindow(int processId) {
    IntPtr best = IntPtr.Zero; long bestArea = -1;
    EnumWindows((hWnd, l) => {
      uint pid; GetWindowThreadProcessId(hWnd, out pid);
      if (pid != (uint)processId || !IsWindowVisible(hWnd)) return true;
      // A dialog is owned by a visible window, and is skipped. The headless Shell is owned too,
      // but by the hidden window that Windows Forms makes for a form with ShowInTaskbar false.
      IntPtr owner = GetWindow(hWnd, GW_OWNER);
      if (owner != IntPtr.Zero && IsWindowVisible(owner)) return true;
      RECT r; GetWindowRect(hWnd, out r);
      long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
      if (area > bestArea) { bestArea = area; best = hWnd; }
      return true;
    }, IntPtr.Zero);
    return best;
  }

  public static List<BloomMonitor> Monitors() {
    var list = new List<BloomMonitor>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr h, IntPtr dc, ref RECT rc, IntPtr d) => {
      var info = new MONITORINFO(); info.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
      GetMonitorInfo(h, ref info);
      list.Add(new BloomMonitor {
        Left = info.rcMonitor.Left, Top = info.rcMonitor.Top,
        WorkLeft = info.rcWork.Left, WorkTop = info.rcWork.Top,
        WorkWidth = info.rcWork.Right - info.rcWork.Left, WorkHeight = info.rcWork.Bottom - info.rcWork.Top,
        Primary = (info.dwFlags & 1) != 0 });
      return true;
    }, IntPtr.Zero);
    return list;
  }

  public static string Title(IntPtr hWnd) {
    var sb = new StringBuilder(512); GetWindowText(hWnd, sb, sb.Capacity); return sb.ToString();
  }
  // {left, top, width, height}
  public static int[] Rect(IntPtr hWnd) {
    RECT r; GetWindowRect(hWnd, out r); return new int[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
  }
  public static void MoveOnto(IntPtr hWnd, BloomMonitor m) {
    // Restore first: a maximized window would snap back to the monitor it was maximized on.
    ShowWindow(hWnd, SW_RESTORE);
    SetWindowPos(hWnd, IntPtr.Zero, m.WorkLeft, m.WorkTop, m.WorkWidth, m.WorkHeight, SWP_NOZORDER | SWP_SHOWWINDOW);
    // Maximizing keeps the window on the monitor that holds its bounds, as Bloom does itself for
    // a run that BLOOM_AUTOMATION_MONITOR puts on a chosen monitor.
    ShowWindow(hWnd, SW_MAXIMIZE);
  }
  // Windows lets only the foreground process give the foreground away, so from a background
  // process SetForegroundWindow alone usually fails. Two things get past that without sending
  // the developer a keystroke: putting the window at the top of the z-order (topmost, then
  // not topmost again), which shows it above every other window even when it does not get the
  // keyboard, and asking for the foreground from the foreground window's own input queue.
  public static bool Activate(IntPtr hWnd) {
    SetWindowPos(hWnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    SetWindowPos(hWnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    uint ignored;
    uint foregroundThread = GetWindowThreadProcessId(GetForegroundWindow(), out ignored);
    uint thisThread = GetCurrentThreadId();
    bool attached = foregroundThread != 0 && foregroundThread != thisThread
      && AttachThreadInput(thisThread, foregroundThread, true);
    try { BringWindowToTop(hWnd); SetForegroundWindow(hWnd); }
    finally { if (attached) AttachThreadInput(thisThread, foregroundThread, false); }
    return GetForegroundWindow() == hWnd;
  }
  // True when the window is what shows at that point, that is, nothing covers it there.
  public static bool ShowsAt(IntPtr hWnd, int x, int y) {
    return GetAncestor(WindowFromPoint(new POINT { X = x, Y = y }), GA_ROOT) == hWnd;
  }
}
"@

[BloomShowWindow]::UsePhysicalPixels()

$hWnd = [BloomShowWindow]::FindMainWindow($ProcessId)
if ($hWnd -eq [IntPtr]::Zero) {
  [Console]::Error.WriteLine("Process $ProcessId has no visible top-level window (is it running, and has its main window opened yet?).")
  exit 1
}

# Left to right, then top to bottom, as AutomationWindowPlacement.MonitorsLeftToRight orders them.
$monitors = @([BloomShowWindow]::Monitors() | Sort-Object Left, Top)
if ($Monitor -eq 0) {
  $target = $monitors | Where-Object Primary | Select-Object -First 1
} elseif ($Monitor -ge 1 -and $Monitor -le $monitors.Count) {
  $target = $monitors[$Monitor - 1]
} else {
  [Console]::Error.WriteLine("-Monitor $Monitor names no monitor: this machine has $($monitors.Count), counted 1 to $($monitors.Count) left to right (0 is the primary).")
  exit 1
}

$before = [BloomShowWindow]::Rect($hWnd)
[BloomShowWindow]::MoveOnto($hWnd, $target)
$foreground = [BloomShowWindow]::Activate($hWnd)
$after = [BloomShowWindow]::Rect($hWnd)

# On the monitor when the window's centre lies within the monitor's working area.
$centreX = [int]($after[0] + $after[2] / 2)
$centreY = [int]($after[1] + $after[3] / 2)
$onMonitor = $centreX -ge $target.WorkLeft -and $centreX -lt ($target.WorkLeft + $target.WorkWidth) -and
  $centreY -ge $target.WorkTop -and $centreY -lt ($target.WorkTop + $target.WorkHeight)

[ordered]@{
  title         = [BloomShowWindow]::Title($hWnd)
  monitor       = $(if ($Monitor -eq 0) { 'primary' } else { $Monitor })
  workingArea   = @($target.WorkLeft, $target.WorkTop, $target.WorkWidth, $target.WorkHeight)
  before        = $before
  after         = $after
  onMonitor     = $onMonitor
  showsAtCentre = [BloomShowWindow]::ShowsAt($hWnd, $centreX, $centreY)
  foreground    = $foreground
} | ConvertTo-Json -Compress

if (-not $onMonitor) {
  [Console]::Error.WriteLine("The window did not end up on the monitor (see 'after' above).")
  exit 1
}
