// TEMPORARY diagnostic for Test Case 712, to be removed before review: logs the titles of the
// updater's windows while an update installs, with Windows' culture es-MX. Asserts nothing about
// their language.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    installedUpdaterExe,
    installPublishedAlpha,
    kInstallTimeoutMs,
    restartToUpdate,
    windowsCulture,
} from "../helpers/installedBloom";
import {
    describeUpdateWindowSample,
    openOtherProgramWindow,
    startUpdateWindowRecording,
    type IUpdateWindowSample,
} from "../helpers/updateProgressWindow";
import { waitForUpdateReady } from "../helpers/updates";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "tc712-diag", languages: ["en"] },
});

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    await installPublishedAlpha(1);
});

test("DIAG TC-712: titles of the updater's windows", async ({ bloomApp }) => {
    test.setTimeout(slowed(600000));
    console.log(`DIAG TC-712 culture: ${await windowsCulture()}`);
    await chooseCheckForNewVersionFromHelpMenu(bloomApp.page);
    const newVersion = await waitForUpdateReady(bloomApp.page, slowed(180000));
    const other = await openOtherProgramWindow();
    let samples: IUpdateWindowSample[] = [];
    try {
        const recording = await startUpdateWindowRecording(
            installedUpdaterExe(),
            other.hwnd,
        );
        try {
            expect(await restartToUpdate(bloomApp)).toBe(newVersion);
        } finally {
            samples = await recording.stop();
        }
    } finally {
        await other.close();
    }
    const titles = [
        ...new Set(samples.filter((s) => s.visible).map((s) => s.title)),
    ];
    console.log(`DIAG TC-712 updater window titles: ${JSON.stringify(titles)}`);
    console.log(
        `DIAG TC-712 first samples:\n${samples.slice(0, 5).map(describeUpdateWindowSample).join("\n")}`,
    );
});
