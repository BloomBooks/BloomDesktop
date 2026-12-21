// Read and change Windows' "Animate controls and elements inside windows" setting
// (SPI_GETCLIENTAREAANIMATION).
//
// Chromium, and so every WebView2 browser that Bloom starts, does a smooth scroll (such as Bloom
// Player's scrollIntoView({ behavior: "smooth" })) only when this setting is on; with it off, the
// scroll jumps to its end in one frame. A person's Windows has it on unless they turned it off for
// performance or accessibility, but a CI machine may have it off. On the nightly's GitHub runner,
// Bloom Player's smooth scroll jumped, as it does with the setting off, so a test that watched for
// a smooth scroll saw none (BL-17563). A browser reads the setting when it
// starts, so a test that needs it on turns it on, then restarts Bloom.
//
// The change is dynamic: Windows does not write it to the user's profile, so it goes back to the
// saved value at the next sign-in even when a test dies before it restores it. A test restores it
// with restoreWindowAnimations when it ends (in an afterEach or a finally block) all the same,
// since the change otherwise lasts for the rest of the session.

import { slowed } from "../fixtures/slowMode";
import { runPowerShell } from "./fileExplorer";

const kSpiClass = `
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class BloomClientAreaAnimation {
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action, uint param, ref bool value, uint winIni);
  [DllImport("user32.dll", EntryPoint = "SystemParametersInfo")] static extern bool SetSystemParametersInfo(uint action, uint param, IntPtr value, uint winIni);
  const uint SPI_GETCLIENTAREAANIMATION = 0x1042, SPI_SETCLIENTAREAANIMATION = 0x1043, SPIF_SENDCHANGE = 2;
  public static bool Get() { bool on = false; SystemParametersInfo(SPI_GETCLIENTAREAANIMATION, 0, ref on, 0); return on; }
  // Without SPIF_UPDATEINIFILE, so that the user's profile keeps its own value.
  public static bool Set(bool on) { return SetSystemParametersInfo(SPI_SETCLIENTAREAANIMATION, 0, new IntPtr(on ? 1 : 0), SPIF_SENDCHANGE); }
}
'@`;

/** Run `script` with BloomClientAreaAnimation defined, and return what it printed. */
function runSpiScript(script: string): Promise<string> {
    return runPowerShell(`${kSpiClass}\n${script}`, {}, slowed(60000));
}

/**
 * Turn on Windows' window animations when they are off, and say whether that changed anything. A
 * browser that is already running keeps what it read when it started, so after a change the test
 * restarts Bloom. When it did, the test calls restoreWindowAnimations as it ends.
 */
export async function turnOnWindowAnimations(): Promise<boolean> {
    const output = await runSpiScript(
        `if ([BloomClientAreaAnimation]::Get()) { "unchanged" } elseif ([BloomClientAreaAnimation]::Set($true) -and [BloomClientAreaAnimation]::Get()) { "changed" } else { "failed" }`,
    );
    if (output === "failed")
        throw new Error("Windows did not turn its window animations on.");
    return output === "changed";
}

/** Turn window animations off again, after turnOnWindowAnimations turned them on. */
export async function restoreWindowAnimations(): Promise<void> {
    const output = await runSpiScript(
        `[BloomClientAreaAnimation]::Set($false) | Out-Null\n[BloomClientAreaAnimation]::Get()`,
    );
    if (output !== "False")
        throw new Error(
            `Windows did not turn its window animations off again: ${output}`,
        );
}
