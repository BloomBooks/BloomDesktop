// The window that Velopack's updater shows while it installs an update ("Installing update
// 6.6.1809..."), and where it lies among other programs' windows.
//
// Once Bloom quits to update, nothing of Bloom is left to drive over CDP: the window belongs to
// Update.exe, a native program. So this reads it through the Win32 window manager, from a
// PowerShell process that keeps watching while the update runs, since the window shows for only a
// few seconds. The "other program" is a plain window that a PowerShell process of the test shows,
// so that a test can put a window of another program on the desktop without starting an
// application that the runner may lack.

import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { slowed } from "../fixtures/slowMode";

/** One reading of one top-level window of the updater, taken whenever something about it changed. */
export interface IUpdateWindowSample {
    /** Milliseconds since the recording started. */
    ms: number;
    hwnd: number;
    className: string;
    title: string;
    visible: boolean;
    minimized: boolean;
    /** The window lies above the other program's window in the desktop's stacking order. */
    aboveOther: boolean;
    /** The window has the foreground. */
    foreground: boolean;
    /** Which window had the foreground then. */
    foregroundWindow: number;
    /** The window's place on the desktop, in pixels: left, top, right, bottom. */
    rect: [number, number, number, number];
}

/** A window of another program, open on the desktop until close() is called. */
export interface IOtherProgramWindow {
    hwnd: number;
    /**
     * Bring window `hwnd` above this one, as a person does by clicking it: the other program, which
     * has the foreground, hands the foreground to it. When Windows refuses that, the window is only
     * raised to the top of the stack. Says which happened.
     */
    raise(hwnd: number): Promise<{ activated: boolean; raised: boolean }>;
    close(): Promise<void>;
    topmost(): Promise<void>;
}

const kOtherProgram = `
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Threading;
using System.Windows.Forms;
public static class OtherProgram {
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOACTIVATE = 0x10;
  static string Raise(IntPtr target) {
    SetForegroundWindow(target);
    bool activated = GetForegroundWindow() == target;
    // HWND_TOP is 0.
    bool raised = activated || SetWindowPos(target, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    return "{\\"activated\\":" + (activated ? "true" : "false") + ",\\"raised\\":" + (raised ? "true" : "false") + "}";
  }
  public static void Run(string title) {
    var form = new Form();
    form.Text = title;
    form.StartPosition = FormStartPosition.Manual;
    form.Bounds = Screen.PrimaryScreen.WorkingArea;
    form.BackColor = Color.LightSteelBlue;
    form.Shown += (s, e) => {
      form.Activate();
      Console.Out.WriteLine("{\\"hwnd\\":" + form.Handle.ToInt64() + "}");
      Console.Out.Flush();
      // Commands come one to a line on stdin; its end closes the window.
      var reader = new Thread(() => {
        string line;
        while ((line = Console.In.ReadLine()) != null) {
          var parts = line.Split(' ');
          if (parts[0] == "topmost") { form.Invoke(new Action(() => { form.TopMost = true; })); Console.Out.WriteLine("{\\"activated\\":false,\\"raised\\":false}"); Console.Out.Flush(); }
          if (parts[0] == "raise") {
            var target = new IntPtr(long.Parse(parts[1]));
            var result = (string)form.Invoke(new Func<string>(() => Raise(target)));
            Console.Out.WriteLine(result);
            Console.Out.Flush();
          }
        }
        form.BeginInvoke(new Action(() => form.Close()));
      });
      reader.IsBackground = true;
      reader.Start();
    };
    Application.Run(form);
  }
}
`;

const kRecorder = `
using System; using System.Collections.Generic; using System.Diagnostics; using System.IO;
using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class UpdateWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  const uint GW_HWNDPREV = 3;
  static string Esc(string s) { return s.Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"").Replace("\\n", " ").Replace("\\r", " ").Replace("\\t", " "); }
  static bool IsAbove(IntPtr upper, IntPtr lower) {
    var h = GetWindow(lower, GW_HWNDPREV);
    while (h != IntPtr.Zero) {
      if (h == upper) return true;
      h = GetWindow(h, GW_HWNDPREV);
    }
    return false;
  }
  // Watch the top-level windows of every running copy of the exe "updater" until the file
  // "stopFile" appears. Prints one line of JSON for each window each time something about it
  // changes; a window that never showed is left out.
  public static void Record(string updater, long otherHwnd, string stopFile) {
    var other = new IntPtr(otherHwnd);
    var clock = Stopwatch.StartNew();
    var last = new Dictionary<long, string>();
    var name = Path.GetFileNameWithoutExtension(updater);
    Console.Out.WriteLine("{\\"recording\\":true}");
    Console.Out.Flush();
    while (!File.Exists(stopFile)) {
      var pids = new HashSet<int>();
      foreach (var p in Process.GetProcessesByName(name)) {
        try { if (string.Equals(p.MainModule.FileName, updater, StringComparison.OrdinalIgnoreCase)) pids.Add(p.Id); }
        catch { } // a process that ended meanwhile, or that we may not read
      }
      if (pids.Count > 0) {
        var fg = GetForegroundWindow();
        EnumWindows((h, l) => {
          int pid; GetWindowThreadProcessId(h, out pid);
          if (!pids.Contains(pid)) return true;
          bool visible = IsWindowVisible(h);
          if (!visible && !last.ContainsKey(h.ToInt64())) return true;
          var title = new StringBuilder(512); GetWindowText(h, title, 512);
          var cls = new StringBuilder(256); GetClassName(h, cls, 256);
          RECT r; GetWindowRect(h, out r);
          string key = "\\"hwnd\\":" + h.ToInt64() + ",\\"className\\":\\"" + Esc(cls.ToString()) +
            "\\",\\"title\\":\\"" + Esc(title.ToString()) + "\\",\\"visible\\":" + (visible ? "true" : "false") +
            ",\\"minimized\\":" + (IsIconic(h) ? "true" : "false") + ",\\"aboveOther\\":" + (IsAbove(h, other) ? "true" : "false") +
            ",\\"foreground\\":" + (fg == h ? "true" : "false") + ",\\"foregroundWindow\\":" + fg.ToInt64() +
            ",\\"rect\\":[" + r.l + "," + r.t + "," + r.r + "," + r.b + "]";
          string previous;
          if (!last.TryGetValue(h.ToInt64(), out previous) || previous != key) {
            last[h.ToInt64()] = key;
            Console.Out.WriteLine("{\\"ms\\":" + clock.ElapsedMilliseconds + "," + key + "}");
            Console.Out.Flush();
          }
          return true;
        }, IntPtr.Zero);
      }
      Thread.Sleep(20);
    }
  }
}
`;

function runPowerShellWith(
    csharp: string,
    references: string,
    call: string,
): ChildProcess {
    return spawn(
        "powershell",
        [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type ${references} -TypeDefinition @'
${csharp}
'@
${call}`,
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
    );
}

/**
 * Hands each line that `child` prints to `onLine`, and resolves with every line once it exits;
 * rejects, with what it wrote to stderr, when it exits with an error.
 */
function collectLines(
    child: ChildProcess,
    what: string,
    onLine: (line: string) => void,
): Promise<string[]> {
    const lines: string[] = [];
    let pending = "";
    let stderr = "";
    child.stdout!.setEncoding("utf8").on("data", (d: string) => {
        pending += d;
        const parts = pending.split(/\r?\n/);
        pending = parts.pop()!;
        for (const line of parts.filter((l) => l.trim())) {
            lines.push(line);
            onLine(line);
        }
    });
    child.stderr!.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    return new Promise<string[]>((resolve, reject) => {
        child.on("error", reject);
        child.on("close", (code) => {
            if (pending.trim()) {
                lines.push(pending);
                onLine(pending);
            }
            if (code !== 0)
                reject(
                    new Error(`${what} exited with code ${code}:\n${stderr}`),
                );
            else resolve(lines);
        });
    });
}

/** A promise that rejects after `ms` with `message`, unless `done` settles first. */
async function within<T>(
    done: Promise<T>,
    ms: number,
    message: string,
): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
        return await Promise.race([
            done,
            new Promise<T>((_, reject) => {
                timer = setTimeout(() => reject(new Error(message)), ms);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Open a window of another program, as big as the primary monitor's work area, so that any window
 * that showed behind it would be covered. It takes the foreground when Windows lets it.
 */
export async function openOtherProgramWindow(): Promise<IOtherProgramWindow> {
    const child = runPowerShellWith(
        kOtherProgram,
        "-ReferencedAssemblies System.Windows.Forms, System.Drawing",
        "[OtherProgram]::Run('Another program (Bloom e2e)')",
    );
    let answer: (line: string) => void = () => undefined;
    let shown: (hwnd: number) => void = () => undefined;
    const hwnd = new Promise<number>((resolve) => (shown = resolve));
    const ended = collectLines(child, "The other program's window", (line) => {
        const json = JSON.parse(line) as { hwnd?: number };
        if (json.hwnd !== undefined) shown(json.hwnd);
        else answer(line);
    });
    ended.catch(() => undefined); // reported where it is awaited
    const kill = () => {
        if (child.exitCode === null) child.kill();
    };
    let handle: number;
    try {
        handle = await within(
            Promise.race([
                hwnd,
                ended.then(() => {
                    throw new Error(
                        "The other program's window closed before it showed.",
                    );
                }),
            ]),
            slowed(60000),
            "The other program's window did not show within a minute.",
        );
    } catch (error) {
        kill();
        throw error;
    }
    return {
        hwnd: handle,
        raise: async (target: number) => {
            const reply = new Promise<string>((resolve) => (answer = resolve));
            child.stdin!.write(`raise ${target}\n`);
            return JSON.parse(
                await within(
                    reply,
                    slowed(30000),
                    "The other program did not answer within 30 seconds.",
                ),
            ) as { activated: boolean; raised: boolean };
        },
        topmost: async () => {
            const reply = new Promise<string>((resolve) => (answer = resolve));
            child.stdin!.write("topmost\n");
            await reply;
        },
        close: async () => {
            child.stdin!.end();
            try {
                await within(
                    ended,
                    slowed(30000),
                    "The other program's window did not close within 30 seconds.",
                );
            } finally {
                kill();
            }
        },
    };
}

/** A recording of the updater's windows, until stop() is called. */
export interface IUpdateWindowRecording {
    stop: () => Promise<IUpdateWindowSample[]>;
}

/**
 * Start watching the top-level windows of the updater `updaterExe`, and where each lies relative
 * to the window `otherHwnd`; resolves once it is watching.
 */
export async function startUpdateWindowRecording(
    updaterExe: string,
    otherHwnd: number,
): Promise<IUpdateWindowRecording> {
    const stopFile = Path.join(
        os.tmpdir(),
        `bloom-e2e-update-window-stop-${process.pid}-${Date.now()}`,
    );
    const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
    const child = runPowerShellWith(
        kRecorder,
        "",
        `[UpdateWindows]::Record(${quote(updaterExe)}, ${otherHwnd}, ${quote(stopFile)})`,
    );
    child.stdin!.end();
    let listening: () => void = () => undefined;
    const started = new Promise<void>((resolve) => (listening = resolve));
    const lines = collectLines(child, "The update window recorder", (line) => {
        if (line.includes('"recording"')) listening();
    });
    lines.catch(() => undefined); // reported where it is awaited
    await within(
        Promise.race([
            started,
            lines.then(() => {
                throw new Error(
                    "The update window recorder ended before it started.",
                );
            }),
        ]),
        slowed(60000),
        "The update window recorder did not start within a minute.",
    );
    return {
        stop: async () => {
            fs.writeFileSync(stopFile, "");
            try {
                const all = await within(
                    lines,
                    slowed(30000),
                    "The update window recorder did not stop within 30 seconds.",
                );
                return all
                    .map((line) => JSON.parse(line))
                    .filter(
                        (x): x is IUpdateWindowSample => !("recording" in x),
                    );
            } finally {
                if (child.exitCode === null) child.kill();
                fs.rmSync(stopFile, { force: true });
            }
        },
    };
}

/** A sample in words, for failure messages. */
export function describeUpdateWindowSample(s: IUpdateWindowSample): string {
    const place = s.aboveOther ? "above" : "BELOW";
    const fg = s.foreground
        ? "with the foreground"
        : `without the foreground (window ${s.foregroundWindow} had it)`;
    return `at ${s.ms} ms window ${s.hwnd} "${s.title}" (${s.className}) was ${s.visible ? "showing" : "hidden"}${s.minimized ? ", minimized" : ""}, ${place} the other program's window, ${fg}, at [${s.rect.join(", ")}]`;
}
