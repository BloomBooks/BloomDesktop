// The web addresses that the Bloom under test has handed to the system browser.
//
// Bloom's browser does not open a website itself: when a page of Bloom's asks to go to an address
// outside Bloom (http or https, but not localhost), WebView2Browser.cs cancels that navigation and
// passes the address to ProcessExtra.SafeStartInFront, which starts the system browser on it. A
// test cannot drive or read the system browser, but SafeStartInFront writes each address that it
// starts to Bloom's log, as `DEBUG SafeStartInFront("<address>")`, on every channel but Release
// (ProcessExtra.LogDebugInfo); the Bloom that the suite builds from source is on the Developer
// channel. So a test reads the addresses there.
//
// Bloom logs to %TEMP%\SIL\Bloom\Log.txt, which every Bloom on the machine shares, so a test that
// reads the addresses gives its Bloom a temp folder of its own with test.use({ tempFolderName }).

import * as fs from "node:fs";
import * as Path from "node:path";
import type { IBloomApp } from "../fixtures/bloomTest";

const kStartLine = /DEBUG SafeStartInFront\("(.*)"\)\s*$/;

/**
 * Every address and command that the Bloom of `bloomApp` has started outside itself so far
 * (ProcessExtra.SafeStartInFront), oldest first: the websites it sent to the system browser, and
 * any file or folder it opened in another program. Bloom writes the line just before it starts
 * the program, so poll for the one you expect.
 */
export function getAddressesStartedOutsideBloom(bloomApp: IBloomApp): string[] {
    if (!bloomApp.tempDir)
        throw new Error(
            "Reading what Bloom started needs test.use({ tempFolderName }): without a temp " +
                "folder of its own, this Bloom shares its log with every other Bloom on the machine.",
        );
    const logPath = Path.join(bloomApp.tempDir, "SIL", "Bloom", "Log.txt");
    if (!fs.existsSync(logPath)) return [];
    const started: string[] = [];
    for (const line of fs.readFileSync(logPath, "utf8").split(/\r?\n/)) {
        const match = kStartLine.exec(line);
        if (match) started.push(match[1]);
    }
    return started;
}
