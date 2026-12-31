// Read what Bloom's help window shows. Bloom opens its help file, Bloom.chm, with the Windows
// HTML Help viewer (HelpLauncher.cs), which runs inside Bloom's own process in a native window of
// the class "HH Parent". That window is outside WebView2, so CDP cannot see it; it is read here
// through Win32 from PowerShell. Inside it the topic is an Internet Explorer document, which
// answers WM_HTML_GETOBJECT with its IHTMLDocument2, whose properties are read through IDispatch:
// its URL names the help file and the topic, as "mk:@MSITStore:<folder>\Bloom.chm::/<topic>",
// and its title is the topic's own title.
//
// Some other windows of Bloom's show HTML in the same Internet Explorer control inside a WinForms
// window, such as Help > Training Videos (ShowReleaseNotesDialog). listHtmlWindowsTitled and
// closeHtmlWindowsTitled read and close those, found by their title.
//
// Opening help takes the foreground, so a test that uses this skips under launchWithDontDisturb().

import { execFile } from "node:child_process";
import { expect } from "@playwright/test";
import { listTopLevelWindows } from "./windowStacking";
import { slowed } from "../fixtures/slowMode";

/** A help window of Bloom's, with the topic it shows. */
export interface IHelpWindow {
    hwnd: number;
    visible: boolean;
    /** The help document's readyState ("complete" once the topic has loaded), or "" for none. */
    readyState: string;
    /** The document's whole URL, or "" while the window has no document yet. */
    url: string;
    /** The topic's title, as the help file gives it in the page's <title>. */
    title: string;
    /** How many links (<a href>) the document has, or 0 while it has none. */
    linkCount: number;
    /** Why the document could not be read (no document yet, a property that failed), or "". */
    problem: string;
}

/** A topic as Bloom's help window showed it. */
export interface IHelpTopicShown {
    /** The help file's name, such as "Bloom.chm". */
    helpFile: string;
    /** The topic's path inside the help file, without a leading slash. */
    topic: string;
    /** The topic's title. */
    title: string;
}

const kReadHelpWindows = `
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
using DISPPARAMS = System.Runtime.InteropServices.ComTypes.DISPPARAMS;
// IDispatch, called directly: the document is asked for as IHTMLDocument2 and its properties are
// looked up by name. PowerShell's COM binder reads them on a developer's machine that has the
// Microsoft.mshtml interop assembly, but on the CI runner it reads every property as empty.
[ComImport, Guid("00020400-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IBloomDispatch {
  [PreserveSig] int GetTypeInfoCount(out uint count);
  [PreserveSig] int GetTypeInfo(uint index, int lcid, out IntPtr typeInfo);
  [PreserveSig] int GetIDsOfNames(ref Guid riid, [MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.LPWStr)] string[] names, int count, int lcid, [Out, MarshalAs(UnmanagedType.LPArray)] int[] ids);
  [PreserveSig] int Invoke(int id, ref Guid riid, int lcid, ushort flags, ref DISPPARAMS parameters, out object result, IntPtr exceptionInfo, IntPtr argumentError);
}
public static class BloomHelpWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterWindowMessage(string s);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
  [DllImport("oleacc.dll")] static extern int ObjectFromLresult(IntPtr lresult, ref Guid iid, IntPtr w, out IntPtr o);
  static string ClassOf(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  static string TitleOf(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  // The top-level windows of the process pid that have the title "title", or, when it is empty,
  // its help windows (class "HH Parent").
  public static List<IntPtr> Find(int pid, string title) {
    var found = new List<IntPtr>();
    EnumWindows((h, l) => {
      int p; GetWindowThreadProcessId(h, out p);
      if (p == pid && (string.IsNullOrEmpty(title) ? ClassOf(h) == "HH Parent" : TitleOf(h) == title)) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static bool IsVisible(IntPtr h) { return IsWindowVisible(h); }
  // What a help window shows: its document's readyState, URL, title and number of links, and why
  // the document could not be read ("" when it could).
  public static string[] Read(IntPtr h) {
    string problem;
    var document = Document(h, out problem);
    if (document == null) return new[] { "", "", "", "0", problem };
    try {
      var readyState = Property(document, "readyState", ref problem);
      var url = Property(document, "url", ref problem);
      var title = Property(document, "title", ref problem);
      var linkCount = "0";
      object links;
      var hr = Get(document, "links", out links);
      if (hr == 0 && links is IBloomDispatch) {
        try { linkCount = Property((IBloomDispatch)links, "length", ref problem); }
        finally { Marshal.ReleaseComObject(links); }
      }
      else problem += (problem.Length > 0 ? "; " : "") + "could not read links, 0x" + hr.ToString("X8");
      return new[] { readyState, url, title, linkCount, problem };
    } finally { Marshal.ReleaseComObject(document); }
  }
  // The document a help window shows, or null (and why) while it has none.
  static IBloomDispatch Document(IntPtr h, out string problem) {
    IntPtr ie = IntPtr.Zero;
    EnumChildWindows(h, (c, l) => { if (ClassOf(c) == "Internet Explorer_Server") { ie = c; return false; } return true; }, IntPtr.Zero);
    if (ie == IntPtr.Zero) { problem = "no Internet Explorer_Server window yet"; return null; }
    IntPtr result;
    // SMTO_ABORTIFHUNG, five seconds.
    if (SendMessageTimeout(ie, RegisterWindowMessage("WM_HTML_GETOBJECT"), IntPtr.Zero, IntPtr.Zero, 2, 5000, out result) == IntPtr.Zero || result == IntPtr.Zero) {
      problem = "no answer to WM_HTML_GETOBJECT";
      return null;
    }
    var iid = new Guid("332C4425-26CB-11D0-B483-00C04FD90119"); // IHTMLDocument2
    IntPtr pointer;
    var hr = ObjectFromLresult(result, ref iid, IntPtr.Zero, out pointer);
    if (hr != 0) { problem = "ObjectFromLresult failed, 0x" + hr.ToString("X8"); return null; }
    try { problem = ""; return (IBloomDispatch)Marshal.GetObjectForIUnknown(pointer); }
    finally { Marshal.Release(pointer); }
  }
  // A property of an object of the document, read through its IDispatch; returns the HRESULT.
  static int Get(IBloomDispatch target, string name, out object value) {
    value = null;
    var none = Guid.Empty;
    var ids = new int[1];
    var hr = target.GetIDsOfNames(ref none, new[] { name }, 1, 0, ids);
    if (hr != 0) return hr;
    var noArguments = new DISPPARAMS();
    return target.Invoke(ids[0], ref none, 0, 2 /* DISPATCH_PROPERTYGET */, ref noArguments, out value, IntPtr.Zero, IntPtr.Zero);
  }
  // A property of an object of the document as text, or "" (and why) when it cannot be read.
  static string Property(IBloomDispatch target, string name, ref string problem) {
    object value;
    var hr = Get(target, name, out value);
    if (hr == 0) return value == null ? "" : value.ToString();
    problem += (problem.Length > 0 ? "; " : "") + "could not read " + name + ", 0x" + hr.ToString("X8");
    return "";
  }
  // Ask a help window to close, as its close box does (WM_CLOSE).
  public static void Close(IntPtr h) { PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); }
}
'@
$pid_ = [int]$env:BLOOM_E2E_PID
$found = @()
foreach ($h in [BloomHelpWindows]::Find($pid_, $env:BLOOM_E2E_TITLE)) {
  if ($env:BLOOM_E2E_CLOSE -eq '1') { [BloomHelpWindows]::Close($h); continue }
  $shown = [BloomHelpWindows]::Read($h)
  $found += [pscustomobject]@{
    hwnd = $h.ToInt64()
    visible = [BloomHelpWindows]::IsVisible($h)
    readyState = $shown[0]
    url = $shown[1]
    title = $shown[2]
    linkCount = [int]$shown[3]
    problem = $shown[4]
  }
}
ConvertTo-Json -Compress -InputObject @($found)
`;

function runPowerShell(env: Record<string, string>): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-Command", kReadHelpWindows],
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

/** Every help window of the process `pid`, with what each shows. */
export function listHelpWindows(pid: number): Promise<IHelpWindow[]> {
    return listHtmlWindowsTitled(pid, "");
}

/**
 * Every top-level window of the process `pid` whose title is `title`, with what the Internet
 * Explorer document in it shows (an empty `title` lists the help windows instead).
 */
export async function listHtmlWindowsTitled(
    pid: number,
    title: string,
): Promise<IHelpWindow[]> {
    const output = await runPowerShell({
        BLOOM_E2E_PID: String(pid),
        BLOOM_E2E_TITLE: title,
    });
    return JSON.parse(output) as IHelpWindow[];
}

/**
 * Close every top-level window of the process `pid` whose title is `title`, as a person does with
 * its close box, and wait until none is left.
 */
export async function closeHtmlWindowsTitled(
    pid: number,
    title: string,
): Promise<void> {
    await runPowerShell({
        BLOOM_E2E_PID: String(pid),
        BLOOM_E2E_TITLE: title,
        BLOOM_E2E_CLOSE: "1",
    });
    await expect
        .poll(async () => (await listHtmlWindowsTitled(pid, title)).length, {
            message: `Bloom's "${title}" window did not close when asked to`,
            timeout: slowed(30000),
        })
        .toBe(0);
}

/**
 * Split a help document's URL ("mk:@MSITStore:C:\...\Bloom.chm::/Tasks/x.htm") into the help
 * file's name and the topic's path. Returns undefined for a URL of any other kind, such as the
 * viewer's own "page cannot be displayed" page.
 */
export function parseHelpUrl(
    url: string,
): { helpFile: string; topic: string } | undefined {
    const match = /^mk:@MSITStore:(.+?)::\/?(.+)$/i.exec(url);
    if (!match) return undefined;
    const helpFile = match[1].split(/[\\/]/).pop()!;
    return { helpFile, topic: decodeURIComponent(match[2]) };
}

/**
 * Close every help window of the process `pid`, as a person does with its close box, and wait
 * until none is left.
 */
export async function closeHelpWindows(pid: number): Promise<void> {
    await runPowerShell({
        BLOOM_E2E_PID: String(pid),
        BLOOM_E2E_TITLE: "",
        BLOOM_E2E_CLOSE: "1",
    });
    await expect
        .poll(async () => (await listHelpWindows(pid)).length, {
            message: "Bloom's help window did not close when asked to",
            timeout: slowed(30000),
        })
        .toBe(0);
}

/**
 * Do `openHelp` (a click on a help button), wait until Bloom shows a help window with a topic
 * fully loaded, and return that topic. Closes the help window afterwards, so the next call sees a
 * window that its own click opened. There must be no help window open before.
 */
export async function openHelpAndReadTopic(
    pid: number,
    openHelp: () => Promise<void>,
    whatWasClicked: string,
): Promise<IHelpTopicShown> {
    expect(
        await listHelpWindows(pid),
        `a help window was already open before ${whatWasClicked}`,
    ).toEqual([]);
    await openHelp();
    // A window whose URL or title could not be read is not taken as loaded, so that the failure
    // below gives the reason instead of a check of an empty URL or title.
    const isLoaded = (w: IHelpWindow) =>
        w.visible && w.readyState === "complete" && w.problem === "";
    let lastSeen: IHelpWindow[] = [];
    try {
        await expect
            .poll(
                async () => {
                    lastSeen = await listHelpWindows(pid);
                    return lastSeen.some(isLoaded);
                },
                {
                    message: `${whatWasClicked} did not open Bloom's help window on a loaded page`,
                    timeout: slowed(30000),
                },
            )
            .toBe(true);
    } catch (error) {
        // Say what there was instead: the help windows that were found, each with why its
        // document could not be read, and Bloom's visible windows, where an error box beside the
        // help window would show.
        const bloomWindows = await listTopLevelWindows(pid)
            .then((windows) =>
                JSON.stringify(
                    windows.filter((w) => w.visible).map((w) => w.title),
                ),
            )
            .catch((e) => String(e));
        const seen = `help windows: ${JSON.stringify(lastSeen)}; Bloom's visible windows: ${bloomWindows}`;
        // Close whatever opened, but report the failure that names the button, not a failure
        // to close.
        await closeHelpWindows(pid).catch(() => undefined);
        (error as Error).message += `\nLast seen: ${seen}`;
        throw error;
    }
    await closeHelpWindows(pid);
    const shown = lastSeen.find(isLoaded)!;
    const parsed = parseHelpUrl(shown.url);
    if (!parsed)
        throw new Error(
            `${whatWasClicked} opened a help window that shows "${shown.url}" (titled "${shown.title}"), not a page of a help file`,
        );
    return { ...parsed, title: shown.title };
}
