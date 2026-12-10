// The tests of overflow marks at Windows display scaling above 100% (BL-17118). A worker option such
// as displayScaling can be set only at the top of a spec file, so each scaling has a spec file of its
// own that calls defineOverflowAtDisplayScalingTests.
//
// At 125%, unlocking the sentence about the original book on a derivative's credits page marked it
// "This box has more text than will fit" when it took two lines, though it fit: its box is as tall
// as its lines, a fraction of a pixel that the overflow check rounded the wrong way. These tests
// check that text that fits is not marked and text that does not fit still is. The text is French
// because the sentence takes two lines in French ("Adapté de l'original, ...").

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromSourceBook,
    makeBookFromTemplate,
} from "./bookMaking";
import {
    goToCreditsPage,
    unlockedOriginalCopyrightBox,
    unlockOriginalCopyrightSentence,
} from "./creditsPage";
import { runPowerShell } from "./fileExplorer";
import { emptyTextBox } from "./overflowMarks";
import { slowed } from "../fixtures/slowMode";

/**
 * Fail unless the page being edited draws at `scale` device pixels per CSS pixel. The display
 * scaling reaches Bloom's browser as --force-device-scale-factor among the switches Bloom starts
 * it with (ILaunchBloomOptions.displayScaling), so a failure says which switches the browser was
 * started with (BL-17273).
 */
async function expectDisplayScaling(page: Page, scale: number): Promise<void> {
    const ratio = await editablePageFrame(page).evaluate(
        () => window.devicePixelRatio,
    );
    let message =
        "test setup: the page should be drawn at the display scaling the test asked for";
    if (ratio !== scale)
        message += `\n  The browser's command line: ${await getBrowserCommandLine(page)}`;
    expect(ratio, message).toBe(scale);
}

/**
 * The command line that Bloom's browser process was started with, as Windows has it, or why it
 * could not be read. Chromium's own Browser.getBrowserCommandLine answers only a browser started
 * with --enable-automation, which Bloom's is not, so this asks Chromium which process is the
 * browser and Windows for that process's command line. Only for a failure message, so a failure
 * to read it is reported in the text rather than thrown over the failure it explains.
 */
async function getBrowserCommandLine(page: Page): Promise<string> {
    const browser = page.context().browser();
    if (!browser) return "(not known: the page has no browser)";
    try {
        const session = await browser.newBrowserCDPSession();
        let browserPid: number | undefined;
        try {
            const info = await session.send("SystemInfo.getProcessInfo");
            browserPid = info.processInfo.find((p) => p.type === "browser")?.id;
        } finally {
            await session.detach();
        }
        if (browserPid === undefined)
            return "(not known: Chromium listed no browser process)";
        return await runPowerShell(
            '(Get-CimInstance Win32_Process -Filter "ProcessId=$env:BLOOM_E2E_PID" -ErrorAction Stop).CommandLine',
            { BLOOM_E2E_PID: String(browserPid) },
            slowed(30000),
        );
    } catch (e) {
        return `(could not read it: ${e instanceof Error ? e.message : String(e)})`;
    }
}

/**
 * Have Bloom check `box`, which has the focus, for overflow now, and wait until it has and found
 * that the text fits. Bloom checks a box a moment after a key comes up in it (not an arrow or
 * Home/End key), and takes the box's "overflow" class off when its text fits. So this puts that
 * class on while Shift, a key that types nothing, is down: its going is the sign both that a check
 * ran after that and what it found.
 */
async function expectBloomFindsTextBoxFits(
    page: Page,
    box: Locator,
    what: string,
): Promise<void> {
    await expect(
        box,
        `test setup: ${what} should have the focus, or Shift would go elsewhere`,
    ).toBeFocused({ timeout: slowed(15000) });
    await page.keyboard.down("Shift");
    await box.evaluate((e) => e.classList.add("overflow"));
    await page.keyboard.up("Shift");
    await expect
        .poll(() => box.evaluate((e) => e.classList.contains("overflow")), {
            timeout: slowed(15000),
            message: `Bloom marked ${what} as overflowing, or never checked it after Shift was pressed in it.`,
        })
        .toBe(false);
}

/**
 * Where the last line of a text box ends, against the bottom of the box's content area and of its
 * padding, in the page's pixels, and the height of a line.
 */
async function getLastLine(box: Locator): Promise<{
    belowContent: number;
    belowPadding: number;
    lineHeight: number;
}> {
    return box.evaluate((element) => {
        const e = element as HTMLElement;
        const style = getComputedStyle(e);
        const rect = e.getBoundingClientRect();
        // The Edit tab scales the page for its zoom, so one of the page's pixels is not one on screen.
        const scale = rect.height / parseFloat(style.height);
        const paragraphs = e.querySelectorAll("p");
        const last = paragraphs[paragraphs.length - 1];
        // A box scrolls to keep the caret in sight, which moves its lines up.
        const lineBottom =
            (last.getBoundingClientRect().bottom - rect.top) / scale +
            e.scrollTop;
        const paddingBottom =
            parseFloat(style.height) - parseFloat(style.borderBottomWidth);
        const lineStyle = getComputedStyle(last);
        const lineHeight = parseFloat(lineStyle.lineHeight);
        return {
            belowContent:
                lineBottom - paddingBottom + parseFloat(style.paddingBottom),
            belowPadding: lineBottom - paddingBottom,
            lineHeight: isNaN(lineHeight)
                ? parseFloat(lineStyle.fontSize) * 1.2
                : lineHeight,
        };
    });
}

/**
 * Define the tests, in a French collection, with Bloom's browser drawing at `scale` (1.25 for
 * Windows' 125%). Call it at the top of a spec file.
 */
export function defineOverflowAtDisplayScalingTests(scale: number): void {
    test.use({
        collectionSpec: {
            name: `overflow-scaling-${scale * 100}`,
            languages: ["fr"],
        },
        displayScaling: scale,
    });

    test("the unlocked sentence about the original book is not marked when it fits", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromSourceBook(
            page,
            "Sample Shells",
            "A Family Learns about Immunisations",
        );
        await goToCreditsPage(page);
        await expectDisplayScaling(page, scale);
        // Leaves the caret in the sentence.
        await unlockOriginalCopyrightSentence(page);
        const sentence = unlockedOriginalCopyrightBox(page);
        const layout = await sentence.evaluate((e) => {
            const style = getComputedStyle(e);
            return {
                lines: parseFloat(style.height) / parseFloat(style.lineHeight),
                scrollHeight: e.scrollHeight,
                clientHeight: e.clientHeight,
            };
        });
        expect(
            Math.round(layout.lines),
            "test setup: the sentence should take two lines, which is when it was marked",
        ).toBe(2);
        expect(
            layout.scrollHeight,
            "test setup: the sentence's text should reach past its box's whole-pixel height, as the rounding at this scaling makes it, which is what the overflow check misread",
        ).toBeGreaterThan(layout.clientHeight);
        // Bloom checks every box a second after the page loads, the timer for which it keeps on
        // the box (OverflowChecker.AdjustSizeOrMarkOverflowSoon) and clears when the check runs.
        // It sets the timer before the page reports itself loaded, which the unlock waits for.
        await expect
            .poll(
                () =>
                    sentence.evaluate(
                        (e) =>
                            (e as unknown as { overflowCheckTimeout?: number })
                                .overflowCheckTimeout === undefined,
                    ),
                {
                    timeout: slowed(15000),
                    message:
                        "Bloom never ran its check of the sentence after the page loaded.",
                },
            )
            .toBe(true);
        expect(
            await sentence.evaluate((e) => e.classList.contains("overflow")),
            "Bloom marked the sentence as overflowing when the page loaded with it unlocked.",
        ).toBe(false);
        await expectBloomFindsTextBoxFits(
            page,
            sentence,
            "the unlocked sentence about the original book",
        );
    });

    test("a text box filled a line at a time is marked when a line stops fitting, and not before", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image");
        const [contentPage] = await getContentPages(page);
        await goToPage(page, contentPage.id);
        await expectDisplayScaling(page, scale);
        const box = await clickInGroup(page, ".bloom-translationGroup", "fr");
        await emptyTextBox(box);

        // A line that ends inside the content area fits. One that runs half a line past the
        // padding, all the room Bloom allows, does not. In between, a line is cut off only by
        // how its letters are drawn, which is not what this test is about, so it types on.
        let linesThatFit = 0;
        for (let line = 1; line <= 60; line++) {
            if (line > 1) await box.press("Enter");
            await page.keyboard.insertText(`Line ${line}`);
            const last = await getLastLine(box);
            if (last.belowContent <= 0) {
                await expectBloomFindsTextBoxFits(
                    page,
                    box,
                    `the text box holding ${line} lines that all fit`,
                );
                linesThatFit = line;
            } else if (last.belowPadding >= last.lineHeight / 2) {
                expect(
                    linesThatFit,
                    "test setup: several lines should fit first, so several heights are checked",
                ).toBeGreaterThanOrEqual(3);
                // A key that types nothing, so that Bloom checks the box.
                await box.press("Shift");
                await expect
                    .poll(
                        () =>
                            box.evaluate((e) =>
                                e.classList.contains("overflow"),
                            ),
                        {
                            timeout: slowed(15000),
                            message: `Line ${line} is half out of the box, but Bloom never marked the box as overflowing.`,
                        },
                    )
                    .toBe(true);
                return;
            }
        }
        throw new Error(
            "60 lines never ran past the bottom of the text box, so it is not a box of fixed height.",
        );
    });
}
