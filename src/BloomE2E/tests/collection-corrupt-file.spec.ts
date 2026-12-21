// What a person sees when the .bloomCollection file of a collection is damaged: Bloom says that it
// had a problem loading that collection, offers to report it, and then shows the Choose Collection
// dialog, so that the person can go on. The notice at startup is a plain WinForms window, so the test
// reads and closes it over UI Automation. The test never presses Report, so nothing is sent.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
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

/** Click `selector` in `page`, a dialog of Bloom's that closes on the click, and wait until it has. */
async function clickThatClosesItsPage(
    page: Page,
    selector: string,
): Promise<void> {
    const closed = page.waitForEvent("close", { timeout: slowed(60000) });
    // Bloom may close the dialog before Playwright hears that the click landed.
    await realClick(page.locator(selector)).catch((error) => {
        if (!/closed/i.test(String(error))) throw error;
    });
    await closed;
}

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

    const message = `Bloom had a problem loading the ${name} collection.`;
    const expectStartupNoticeAndPressOk = async () => {
        const notice = await readAndCloseBloomProblemBox(
            [name],
            LAUNCH_DEADLINE_MS,
        );
        expect(
            notice,
            "Bloom should say at startup that the collection did not load",
        ).toBeDefined();
        expect(notice!.texts.join(" ")).toContain(message);
        expect(
            notice!.buttons,
            "The notice at startup should offer to report the problem",
        ).toContain("Report");
    };

    let launched: ILaunchedChooserBloom | undefined;
    let browser: Browser | undefined;
    // Each of these dialogs has the only browser that Bloom runs at the time, and that browser ends
    // with its dialog. The next dialog's browser answers on the same port, so each dialog needs a
    // new connection, and one made while the old browser is still ending finds no pages.
    const findDialogShowing = async (selector: string): Promise<Page> => {
        let page: Page | undefined;
        await expect(async () => {
            await browser?.close();
            browser = await connectOverCdpWithRetry(launched!.cdpPort);
            page = await findPageShowing(browser, selector, slowed(5000));
        }).toPass({ timeout: slowed(90000) });
        return page!;
    };
    // The Choose Collection dialog's card for the corrupt collection.
    const card = `button:has(p:text-is("${name}"))`;
    const launching = launchBloomIntoChooser(
        { name: "unused", languages: ["en"] },
        { startOnUnloadableCollection: collectionFile },
    ).then((bloom) => (launched = bloom));
    try {
        // Both at once: the launch is over only after the notice is closed. The first to fail ends
        // the test, so a Bloom that quits in place of showing the notice says why.
        await Promise.all([launching, expectStartupNoticeAndPressOk()]);

        // Bloom goes on to the Choose Collection dialog, which offers the collection again.
        const chooser = await findDialogShowing(card);
        await clickThatClosesItsPage(chooser, card);

        // Bloom's server runs by now, so this time the notice is a web page (NotifyDialog.tsx).
        const noticePage = await findDialogShowing(
            `.problem-dialog .dialog-content:has-text("${message}")`,
        );
        await expect(
            noticePage.locator("#errorReportButton"),
            "The notice should offer to report the problem",
        ).toBeVisible();
        await clickThatClosesItsPage(
            noticePage,
            '.problem-dialog [data-testid="Common.Close"]',
        );

        // That failure too leads back to the dialog, and Bloom changed nothing in the file.
        await findDialogShowing(card);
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
            // With its Bloom gone, a launch still under way fails at once.
            await launching.catch(() => undefined);
            fs.rmSync(tempRoot, { recursive: true, force: true });
        }
    }
});
