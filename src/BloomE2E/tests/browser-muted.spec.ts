// The narration and music that tests play would otherwise come out of the speakers of whoever is at
// the machine, so under --e2e Bloom mutes its browsers, unless BLOOM_E2E_MUTE_AUDIO is 0
// (WebView2Browser.MuteAudioForE2eTests).
//
// This spec checks that the browser really gets Chromium's switch for that. It is infrastructure,
// so it has no "[Test Case ID N]" tag.

import { expect, test } from "../fixtures/bloomTest";
import { readLogLines } from "../helpers/bloomLog";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "browser-muted", languages: ["en"] },
});

test("Bloom's browser is muted, unless the run asks to be heard", async ({
    bloomApp,
}) => {
    // Under --e2e Bloom logs the command line that Windows gives for its browser process.
    const browserCommandLine = () =>
        readLogLines(bloomApp.logPaths().at(-1)!).find((line) =>
            /WebView2 browser process \d+ command line: .*--remote-debugging-port/.test(
                line,
            ),
        );
    await expect
        .poll(browserCommandLine, {
            timeout: slowed(30000),
            message: "Bloom never logged its browser's command line.",
        })
        .toBeDefined();

    expect(browserCommandLine()!.includes("--mute-audio")).toBe(
        process.env.BLOOM_E2E_MUTE_AUDIO !== "0",
    );
});
