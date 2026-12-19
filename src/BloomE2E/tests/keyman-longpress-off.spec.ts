// Long-press (holding a letter down to choose one of its special characters) is off while a
// keyboarding program such as Keyman is the active input method, and on again once it is not.
// Automates the first two steps of the manual case "Keyman Tests" (Test Case ID 292).
//
// A page asks Bloom as it loads (keyboarding/useLongpress, answered by InputProcessorDetector in
// KeyboardingConfigApi.cs) and attaches long-press only when the answer is true
// (activateLongPressFor in longPressSetup.ts). The test routes that request and answers it
// itself, as Bloom would with Keyman on and off, so it runs the same on a machine with or without
// Keyman. Bloom noticing a real Keyman keyboard is left for a person: no test here can switch
// Windows' input method.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
} from "../helpers/bookMaking";
import {
    chooseLongPressCharacterWithShortcut,
    holdKeyUntilLongPressPanelShows,
} from "../helpers/longPress";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "keyman-longpress-off", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const LANG = "en";

/** The request a page makes to ask whether to use long-press. */
const USE_LONGPRESS = "**/bloom/api/keyboarding/useLongpress*";

/** The letter held down, and the special character of it that is chosen when long-press is on. */
const HELD_KEY = "a";
const SPECIAL = "à";

/**
 * Wait until the page being edited has Bloom's answer to whether to use long-press. The page's
 * own record of what it fetched says so, which leaves out the requests of the page shown before
 * it and of the toolbox.
 */
async function waitForPageToHaveLongPressAnswer(page: Page): Promise<void> {
    const frame = editablePageFrame(page);
    await expect
        .poll(
            () =>
                frame.evaluate(() =>
                    performance
                        .getEntriesByType("resource")
                        .some(
                            (entry) =>
                                entry.name.includes(
                                    "/bloom/api/keyboarding/useLongpress",
                                ) &&
                                (entry as PerformanceResourceTiming)
                                    .responseEnd > 0,
                        ),
                ),
            {
                timeout: slowed(30000),
                message:
                    "The page being edited never got Bloom's answer to whether to use long-press.",
            },
        )
        .toBe(true);
    // The page acts on the answer a moment later, in a promise callback. Nothing waits for that:
    // with the answer false the callback attaches nothing whenever it runs, and with true
    // holdKeyUntilLongPressPanelShows waits until long-press is attached.
}

/** Whether long-press is attached to the text box. */
async function isLongPressAttached(box: Locator): Promise<boolean> {
    return box.evaluate((element) =>
        (
            window as unknown as {
                editablePageBundle: {
                    isLongPressAttachedTo: (element: Element) => boolean;
                };
            }
        ).editablePageBundle.isLongPressAttachedTo(element),
    );
}

/** Click in the page's text box and put the caret at the end of its text. */
async function clickAtEndOfBox(page: Page): Promise<Locator> {
    const box = await clickInGroup(page, GROUP, LANG);
    await box.press("Control+End");
    return box;
}

test("long-press is off while a keyboarding program such as Keyman is active, and on again once it is not [Test Case ID 292]", async ({
    page,
}) => {
    // What Bloom answers when the page asks whether to use long-press: true with no keyboarding
    // program active, false with one.
    let useLongpress = true;
    await page.route(USE_LONGPRESS, (route: Route) =>
        route.fulfill({
            status: 200,
            contentType: "text/plain",
            body: useLongpress ? "true" : "false",
        }),
    );

    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    await goToPage(page, (await getContentPages(page))[0].id);
    await waitForPageToHaveLongPressAnswer(page);

    await test.step("with no keyboarding program active, holding a letter offers its special characters", async () => {
        const box = await clickAtEndOfBox(page);
        const offered = await holdKeyUntilLongPressPanelShows(page, HELD_KEY);
        expect(
            offered,
            `Long-press should offer "${SPECIAL}" for "${HELD_KEY}".`,
        ).toContain(SPECIAL);
        await chooseLongPressCharacterWithShortcut(page, HELD_KEY, SPECIAL);
        await expect(
            box,
            `Choosing "${SPECIAL}" should have put it in place of the "${HELD_KEY}" held down.`,
        ).toHaveText(SPECIAL);
    });

    await test.step("with a keyboarding program active, holding a letter just types it again", async () => {
        useLongpress = false;
        await reloadPageBeingEdited(page);
        await waitForPageToHaveLongPressAnswer(page);
        const box = await clickAtEndOfBox(page);
        expect(
            await isLongPressAttached(box),
            "Bloom should not attach long-press to a text box while a keyboarding program is active.",
        ).toBe(false);

        await page.keyboard.down(HELD_KEY);
        // The key repeating, which is what opens the panel when long-press is on.
        await page.keyboard.down(HELD_KEY);
        await page.keyboard.up(HELD_KEY);
        await expect(
            box,
            `Holding "${HELD_KEY}" with long-press off should type it once for each key down.`,
        ).toHaveText(SPECIAL + HELD_KEY + HELD_KEY);
        await expect(
            editablePageFrame(page).locator(".long-press-popup"),
            "No long-press panel should show while a keyboarding program is active.",
        ).toHaveCount(0);
    });

    await test.step("once the keyboarding program is no longer active, long-press is on again", async () => {
        useLongpress = true;
        await reloadPageBeingEdited(page);
        await waitForPageToHaveLongPressAnswer(page);
        const box = await clickAtEndOfBox(page);
        await holdKeyUntilLongPressPanelShows(page, HELD_KEY);
        await chooseLongPressCharacterWithShortcut(page, HELD_KEY, SPECIAL);
        await expect(
            box,
            `With long-press on again, choosing "${SPECIAL}" should put it at the end of the text.`,
        ).toHaveText(SPECIAL + HELD_KEY + HELD_KEY + SPECIAL);
    });
});
