// The web addresses that the Bloom under test has handed to the system browser.
//
// Bloom's browser does not open a website itself: when a page of Bloom's asks to go to an address
// outside Bloom (http or https, but not localhost), WebView2Browser.cs cancels that navigation and
// passes the address to ProcessExtra.SafeStartInFront, which starts the system browser on it. A
// test cannot drive or read the system browser, but SafeStartInFront writes each address that it
// starts to Bloom's log, as `DEBUG SafeStartInFront("<address>")`, on every channel but Release
// (ProcessExtra.LogDebugInfo); the Bloom that the suite builds from source is on the Developer
// channel. So a test reads the addresses there.

import type { IBloomApp } from "../fixtures/bloomTest";
import { readBloomLogLines } from "./bloomLog";

const kStartLine = /DEBUG SafeStartInFront\("(.*)"\)\s*$/;

/**
 * Every address and command that the Bloom of `bloomApp` has started outside itself so far
 * (ProcessExtra.SafeStartInFront), oldest first: the websites it sent to the system browser, and
 * any file or folder it opened in another program. Bloom writes the line just before it starts
 * the program, so poll for the one you expect.
 */
export function getAddressesStartedOutsideBloom(bloomApp: IBloomApp): string[] {
    const started: string[] = [];
    for (const line of readBloomLogLines(bloomApp)) {
        const match = kStartLine.exec(line);
        if (match) started.push(match[1]);
    }
    return started;
}
