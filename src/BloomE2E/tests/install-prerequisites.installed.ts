// Manual Test Case 10, ".NET and WebView2 prerequisites": on a Windows that has neither the .NET 8
// Desktop Runtime nor WebView2, Bloom's installer installs both by itself; with no network it fails
// with an error that it logs, rather than silently; and a Bloom that finds no WebView2 says that it
// needs it, sends the person to a web page about it, and quits.
//
// This is the real thing: the newest published alpha's installer, run silently as
// build/ci/install-published-alpha.ps1 runs it, on the Windows runner of
// .github/workflows/installed-bloom.yml, which sets the culture to es-MX as the case asks (README.md,
// "Testing an installed Bloom"). The runner comes with .NET 8 and WebView2, so the tests take both
// off first, and the file puts back whatever is still missing at the end.
// install-on-clean-windows.installed.ts (Test Case 28) checks the .NET half alone, with Bloom
// started by the suite.
//
// Not checked here:
// - What the installer shows while it downloads, since the run is silent: how its messages read
//   needs a person.
// - A WebView2 older than 112: Microsoft publishes no runtime that old that a test could install.
// - The words of Bloom's message, which a person judges. The test checks that the message names the
//   version that Bloom needs and no installed version, which is what tells "not installed" from
//   "too old".
//
// The tests are not written with the suite's fixture, because that starts Bloom, and a Bloom
// without WebView2 shows a message box and quits before the fixture can attach to it.

import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import {
    getInstalledBloomExe,
    kInstalledExeVariable,
} from "../fixtures/installedExe";
import { killProcessTree } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import {
    installedDotnet8Runtimes,
    installPublishedAlpha,
    IRemovedRuntimes,
    kInstallTimeoutMs,
    removeDotnet8Runtimes,
    restoreDotnetRuntimes,
    uninstallBloomAlpha,
    windowsCulture,
} from "../helpers/installedBloom";
import { readAndCloseMessageBox } from "../helpers/messageBox";
import {
    allowInstallerDownloads,
    blockInstallerDownloads,
    descendantProcessNames,
    installedWebView2Version,
    processesWhoseCommandLineHas,
    readSetupLog,
    removeWebView2Runtime,
    restoreWebView2Runtime,
    startInstalledBloom,
} from "../helpers/prerequisites";
import { isRunning } from "../helpers/updates";

/** The WebView2 that Bloom needs at least (WebView2Browser.kMinimumWebView2Version). */
const kMinimumWebView2Version = "112.0.0.0";

/** The page that Bloom sends a person to when it finds no WebView2 that will do. */
const kWebView2HelpPage = "docs.bloomlibrary.org/webview2";

// Each test starts from where the one before it left the machine.
test.describe.configure({ mode: "serial" });

let removedRuntimes: IRemovedRuntimes | undefined;

test.beforeAll(async () => {
    // Uninstalling Bloom, .NET and WebView2.
    test.setTimeout(slowed(1500000));
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    await uninstallBloomAlpha();
    removedRuntimes = await removeDotnet8Runtimes();
    console.log(
        `Took .NET 8 off the machine: uninstalled ${JSON.stringify(removedRuntimes.uninstalled)}, ` +
            `moved aside ${removedRuntimes.moves.length} version folders.`,
    );
    expect(
        installedDotnet8Runtimes(),
        "the machine should have no .NET 8 before Bloom's installer runs",
    ).toEqual([]);
    console.log(
        `Took WebView2 off the machine:\n${await removeWebView2Runtime()}`,
    );
});

test.afterAll(async () => {
    // The test files after this one need the network, .NET and WebView2.
    test.setTimeout(slowed(900000));
    await allowInstallerDownloads();
    restoreDotnetRuntimes(removedRuntimes);
    await restoreWebView2Runtime();
});

test("with no network, the installer that needs .NET and WebView2 fails with an error in its log [Test Case ID 10]", async () => {
    test.setTimeout(kInstallTimeoutMs + slowed(120000));
    const logBefore = readSetupLog().length;
    await blockInstallerDownloads();
    let failure: unknown;
    try {
        await installPublishedAlpha(0);
    } catch (error) {
        failure = error;
    } finally {
        await allowInstallerDownloads();
    }
    const log = readSetupLog().slice(logBefore);
    await test
        .info()
        .attach("setup.log", { body: log, contentType: "text/plain" });
    expect(
        String(failure),
        "the installer should have exited with an error code, not hung or reported success",
    ).toContain("The installer failed with exit code");
    expect(
        log,
        "the installer should have found that WebView2 is missing (its log is attached)",
    ).toContain("Microsoft Edge WebView2 Runtime is missing.");
    // Velopack logs it as "[ERROR] An error has occurred: Network error: Http error: io: No such
    // host is known."
    expect(
        log,
        "the installer should have logged that it could not download what it needs (its log is attached)",
    ).toMatch(/\[ERROR\].*Network error/);
    const exe = process.env[kInstalledExeVariable]!.trim();
    expect(
        fs.existsSync(exe),
        `the failed install should have left no ${exe}`,
    ).toBe(false);
});

test("with the network, the installer installs .NET and WebView2, and Bloom runs on them [Test Case ID 10]", async () => {
    test.setTimeout(kInstallTimeoutMs + slowed(300000));
    const logBefore = readSetupLog().length;
    await installPublishedAlpha(0);
    const log = readSetupLog().slice(logBefore);
    await test
        .info()
        .attach("setup.log", { body: log, contentType: "text/plain" });
    // What the installer says it did, which shows that it, and not anything else on the machine,
    // put .NET and WebView2 there. It logs no download of .NET when an earlier install left .NET's
    // installer in Downloads, as install-on-clean-windows.installed.ts does.
    expect(log).toContain("Installing .NET 8");
    expect(log).toContain("Installing Microsoft Edge WebView2 Runtime");

    const runtimes = installedDotnet8Runtimes();
    for (const framework of [
        "Microsoft.WindowsDesktop.App",
        "Microsoft.NETCore.App",
    ])
        expect(
            runtimes.some((runtime) => runtime.startsWith(`${framework} 8.`)),
            `Bloom's installer should have installed ${framework} 8 (installed now: ${JSON.stringify(runtimes)}). ` +
                "Its setup.log in the installed-bloom-logs artifact says what it ran.",
        ).toBe(true);
    expect(
        await installedWebView2Version(),
        "Bloom's installer should have installed WebView2. Its setup.log in the " +
            "installed-bloom-logs artifact says what it ran.",
    ).toBeTruthy();

    // A Bloom that can use WebView2 starts WebView2's own processes for its windows, which a Bloom
    // that cannot never gets to.
    const pid = startInstalledBloom();
    try {
        await expect
            .poll(() => descendantProcessNames(pid), {
                timeout: slowed(120000),
                message: "Bloom should have started WebView2's processes",
            })
            .toContain("msedgewebview2.exe");
    } finally {
        killProcessTree([pid]);
    }
});

test("a Bloom that finds no WebView2 says it needs it, opens a page about it, and quits [Test Case ID 10]", async () => {
    test.setTimeout(slowed(900000));
    console.log(
        `Took WebView2 off the machine again:\nMUTATION: WebView2 left in place`,
    );
    expect(
        getInstalledBloomExe(),
        "the test before this one installed Bloom",
    ).toBeTruthy();

    const pid = startInstalledBloom();
    try {
        const box = await readAndCloseMessageBox(pid, "", slowed(120000));
        expect(box, "Bloom should have shown a message box").toBeDefined();
        const message = box!.texts.join(" ");
        await test
            .info()
            .attach("message", { body: message, contentType: "text/plain" });
        expect(
            message,
            "Bloom should name the WebView2 version that it needs",
        ).toContain(kMinimumWebView2Version);
        // "(Currently 109.0.1518.78)" for a WebView2 that is too old; "(Currently not installed)"
        // here, in whatever language Bloom speaks.
        expect(
            message.match(/\d+\.\d+\.\d+\.\d+/g),
            "the message should say that WebView2 is not installed, not name a version of it",
        ).toEqual([kMinimumWebView2Version]);

        await expect
            .poll(() => isRunning(pid), {
                timeout: slowed(60000),
                message: "Bloom should quit once the person closes its message",
            })
            .toBe(false);
        let browsers: number[] = [];
        await expect
            .poll(
                async () => {
                    browsers =
                        await processesWhoseCommandLineHas(kWebView2HelpPage);
                    return browsers.length > 0;
                },
                {
                    timeout: slowed(60000),
                    message: `Bloom should have opened https://${kWebView2HelpPage} in a browser`,
                },
            )
            .toBe(true);
        killProcessTree(browsers);
    } finally {
        killProcessTree([pid]);
    }
});
