// What a person sees when the .bloomCollection file of a collection is damaged: Bloom says that it
// had a problem loading that collection, offers to report it, and then shows the Choose Collection
// dialog, so that the person can go on. The notice is a plain WinForms window, so the test reads
// and closes it over UI Automation, and it presses OK, never Report, so nothing is sent.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test, type Browser } from "@playwright/test";
import { connectOverCdpWithRetry } from "../fixtures/bloomTest";
import {
    LAUNCH_DEADLINE_MS,
    launchBloomIntoChooser,
    launchWithDontDisturb,
    writeNewCollection,
    type ILaunchedChooserBloom,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { realClick } from "../helpers/realClick";
import { findPageShowing } from "../helpers/joinTeamCollection";
import {
    killBloomsWithCommandLine,
    readAndCloseBloomProblemBox,
} from "../helpers/winformsProblemBox";

// Under --e2e Bloom quits where it would show the notice, so this Bloom runs without it, and its
// notice and its Choose Collection dialog take the developer's keyboard. It runs where Bloom
// behaves as it does for a user: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
test.skip(
    launchWithDontDisturb(),
    "The notice would take the developer's keyboard; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
);

test("a corrupt collection file gets a notice and the Choose Collection dialog, at startup and when chosen there [Test Case ID 48]", async () => {
    test.setTimeout(LAUNCH_DEADLINE_MS + slowed(240000));
    const tempRoot = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-corrupt-"),
    );
    // A name of its own, so that the notice can only be about this collection, and so that the
    // command line that holds it picks out this test's Bloom.
    const name = `corrupt-${randomUUID()}`;
    const collectionFile = Path.join(
        writeNewCollection(tempRoot, { name, languages: ["en"] }),
        `${name}.bloomCollection`,
    );
    // Cut the file off half way, as a full disk or an interrupted sync leaves one.
    const whole = fs.readFileSync(collectionFile, "utf8");
    const corrupt = whole.slice(0, whole.length / 2);
    fs.writeFileSync(collectionFile, corrupt, "utf8");

    const expectNoticeAndPressOk = async (when: string, timeoutMs: number) => {
        const notice = await readAndCloseBloomProblemBox([name], timeoutMs);
        expect(
            notice,
            `Bloom should say that the collection did not load, ${when}`,
        ).toBeDefined();
        expect(notice!.texts.join(" ")).toContain(
            `Bloom had a problem loading the ${name} collection.`,
        );
        expect(
            notice!.buttons,
            `The notice should offer to report the problem, ${when}`,
        ).toContain("Report");
    };

    let launched: ILaunchedChooserBloom | undefined;
    let browser: Browser | undefined;
    // The Choose Collection dialog's card for the corrupt collection.
    const card = `[role="dialog"] button:has(p:text-is("${name}"))`;
    const launching = launchBloomIntoChooser(
        { name: "unused", languages: ["en"] },
        { startOnUnloadableCollection: collectionFile },
    );
    try {
        // Both at once: the launch is over only after the notice is closed. allSettled, so that a
        // missing notice still leaves a launched Bloom to stop.
        const [launch, startupNotice] = await Promise.allSettled([
            launching,
            expectNoticeAndPressOk("at startup", LAUNCH_DEADLINE_MS),
        ]);
        if (launch.status === "fulfilled") launched = launch.value;
        if (startupNotice.status === "rejected") throw startupNotice.reason;
        if (launch.status === "rejected") throw launch.reason;

        // Bloom goes on to the Choose Collection dialog, which offers the collection again.
        browser = await connectOverCdpWithRetry(launched!.cdpPort);
        const chooser = await findPageShowing(browser, card);
        const chooserClosed = chooser.waitForEvent("close", {
            timeout: slowed(60000),
        });
        // Bloom may close the dialog before Playwright hears that the click landed.
        await realClick(chooser.locator(card)).catch((error) => {
            if (!/closed/i.test(String(error))) throw error;
        });
        await chooserClosed;
        await expectNoticeAndPressOk(
            "when it is chosen in the Choose Collection dialog",
            slowed(60000),
        );

        // That failure too leads back to the dialog, and Bloom changed nothing in the file.
        await findPageShowing(browser, card);
        expect(
            fs.readFileSync(collectionFile, "utf8"),
            "Bloom should leave the corrupt file as it was, so that it can still be repaired",
        ).toBe(corrupt);
    } finally {
        try {
            await browser?.close();
            await launched?.stop();
        } finally {
            killBloomsWithCommandLine([name]);
            fs.rmSync(tempRoot, { recursive: true, force: true });
        }
    }
});
