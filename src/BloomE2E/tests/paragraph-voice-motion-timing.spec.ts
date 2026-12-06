// A page's motion lasts as long as its voice recorded by paragraph (the whole text box), in the
// Motion tool's preview and in the BloomPUB preview.
//
// Automates the manual test "Paragraph Voice Motion Timing" (Test Case ID 547): on a page whose
// text is recorded as a whole, the pan and zoom should take exactly as long as the audio of the
// whole page. The case's "Bloom Reader preview" is the BloomPUB screen's preview, which runs Bloom
// Player as Bloom Reader does; it shows motion when it is turned to landscape, as a person turns
// it. Its "Bloom Reader display" (the book on a phone) is not checked here.
//
// Recording needs a microphone, which a test has not got: the test imports a recording for the
// whole text box through the Talking Book tool's Import Recording button, which Bloom offers in
// its By Whole Text Box mode. Bloom learns a recording's length (data-duration) when it plays it,
// so the test listens to the page once, as a person checking the recording does.
//
// What a test can see of the motion: the animated copy of the picture, whose transform changes on
// each frame while it moves. The test notes when it first moves and when it last changes.

import * as fs from "node:fs";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    goToPreviewPage,
    waitForPreviewTurnToFinish,
} from "../helpers/bloomPlayer";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    getPages,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import { setPageSize } from "../helpers/pageSize";
import {
    selectPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { getMotionPreviewOffered } from "../helpers/subscriptionFeatures";
import {
    clickTalkingBookButton,
    getTextBoxRecordingMode,
    importNarration,
    openToolboxWithTalkingBook,
    sampleNarrationFile,
} from "../helpers/talkingBook";
import {
    enableToolForBook,
    expandToolByHeader,
    toolboxFrame,
} from "../helpers/toolbox";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "paragraph-voice-motion-timing",
        languages: ["en"],
        // Motion, whole-text-box recording and publishing a talking book with motion need a
        // subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const FIXTURES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
);
const PICTURE = Path.join(FIXTURES, "images", "bird.png");

/** The page's own text box: not a picture's description. */
const TEXT_GROUP =
    ".bloom-translationGroup:not(.bloom-canvas-element *):not(.bloom-imageDescription)";
const PARAGRAPH = "The bird sings. Then it flies away.";
/**
 * How many copies of the sample recording (about a second) the paragraph's recording is. The page
 * then lasts about seven seconds, well away from the four seconds that the Motion tool gives a page
 * with no recorded length.
 */
const COPIES = 7;
/** How far, in seconds, the motion's length may be from the audio's: a frame or two, and timers. */
const TOLERANCE = 0.6;

/**
 * Start noting, in `frame`, when the element that `selector` finds is first given a transform and
 * when its transform last changed. Read it with readMotionTimes.
 */
async function startTimingMotion(
    frame: Frame,
    selector: string,
): Promise<void> {
    await frame.evaluate((s) => {
        const w = window as unknown as {
            e2eMotion?: { first?: number; last?: number; value: string };
        };
        const record: { first?: number; last?: number; value: string } = {
            value: "",
        };
        w.e2eMotion = record;
        const sample = () => {
            if (w.e2eMotion !== record) return;
            const element = document.querySelector(s) as HTMLElement | null;
            const value = element ? element.style.transform : "";
            if (value && value !== record.value) {
                const now = performance.now();
                if (record.first === undefined) record.first = now;
                record.last = now;
            }
            record.value = value;
            requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
    }, selector);
}

interface IMotionTimes {
    /** Seconds from the first transform to the last change of it. */
    seconds: number;
    /** Seconds since the transform last changed. */
    stillFor: number;
}

async function readMotionTimes(frame: Frame): Promise<IMotionTimes | null> {
    return frame.evaluate(() => {
        const record = (
            window as unknown as {
                e2eMotion: { first?: number; last?: number };
            }
        ).e2eMotion;
        if (record.first === undefined || record.last === undefined)
            return null;
        return {
            seconds: (record.last - record.first) / 1000,
            stillFor: (performance.now() - record.last) / 1000,
        };
    });
}

/**
 * Wait until the motion that startTimingMotion noted in `frame` has run and stopped, and return how
 * many seconds it lasted.
 */
async function waitForMotionToEnd(
    frame: Frame,
    where: string,
): Promise<number> {
    let times: IMotionTimes | null = null;
    await expect
        .poll(
            async () => {
                times = await readMotionTimes(frame);
                return times !== null && times.stillFor > 1.5;
            },
            {
                timeout: slowed(60000),
                message: `${where}: the picture should move and then come to rest.`,
            },
        )
        .toBe(true);
    return (times as unknown as IMotionTimes).seconds;
}

/** The length, in seconds, that Bloom noted for the page's text box recording. */
async function getRecordedLength(page: Page): Promise<number | null> {
    const value = await editablePageFrame(page)
        .locator(TEXT_GROUP)
        .first()
        .locator('.bloom-editable[lang="en"]')
        .getAttribute("data-duration");
    return value ? parseFloat(value) : null;
}

async function getFrontCoverId(page: Page): Promise<string> {
    const [cover] = await getPages(page);
    if (!cover || cover.isContentPage)
        throw new Error("The book's first page is not its front cover.");
    return cover.id;
}

test("pan and zoom take as long as the page's paragraph recording, in both previews [Test Case ID 547]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    // The Publish tab's screens are found by their English names, and a fresh Bloom takes the
    // operating system's UI language. Switching it replaces the page.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const recording = test.info().outputPath("paragraph.mp3");
    fs.writeFileSync(
        recording,
        Buffer.concat(Array(COPIES).fill(fs.readFileSync(sampleNarrationFile))),
    );

    const pageId = await step(
        "Make a Device book with a picture and a paragraph, recorded as a whole",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await setPageSize(page, "Device16x9Portrait");
            await enableToolForBook(page, bookFolder, "motion");
            const id = await addPageAndGetId(page, "Basic Text & Image");
            await goToPage(page, id);
            await chooseImageFile(page, PICTURE);
            await typeInGroup(page, TEXT_GROUP, "en", PARAGRAPH);
            await openToolboxWithTalkingBook(page);
            await importNarration(
                page,
                bookFolder,
                TEXT_GROUP,
                "en",
                recording,
            );
            expect(
                await getTextBoxRecordingMode(page, TEXT_GROUP, "en"),
                "The paragraph should be recorded as a whole text box.",
            ).toBe("TextBox");
            return id;
        },
    );
    if (!pageId) throw new Error("The book was never made.");

    const total = await step(
        "Listen to the page, so that Bloom learns the recording's length",
        async () => {
            // Coming back to the page makes the Talking Book tool look for its recordings again.
            await goToPage(page, await getFrontCoverId(page));
            await goToPage(page, pageId);
            await clickTalkingBookButton(page, "Listen");
            let length: number | null = null;
            await expect
                .poll(async () => (length = await getRecordedLength(page)), {
                    timeout: slowed(30000),
                    message:
                        "Listening to the page should note the recording's length.",
                })
                .not.toBeNull();
            // The recording is whole copies of a sample of about a second.
            expect(
                length!,
                `The recording's length (${length}) should be about ${COPIES} seconds.`,
            ).toBeGreaterThan(COPIES * 0.7);
            return length!;
        },
    );
    if (total === undefined)
        throw new Error("The page's length was never read.");

    await step("Turn on motion for the page", async () => {
        await expandToolByHeader(page, "motion");
        await expect(
            editablePageFrame(page).locator(".bloom-canvas[data-initialrect]"),
            "Opening the Motion tool on a page with a picture should turn motion on for it.",
        ).toHaveCount(1, { timeout: slowed(30000) });
    });

    await step(
        "The Motion tool's preview pans and zooms for as long as the page's audio",
        async () => {
            const frame = editablePageFrame(page);
            await startTimingMotion(
                frame,
                ".bloom-animationPreview .bloom-canvas",
            );
            const preview = toolboxFrame(page).locator("#motion-preview");
            await preview.click();
            await expect(
                preview,
                "The Motion tool's Preview button should show that it is playing.",
            ).toHaveClass(/playing/, { timeout: slowed(10000) });
            const seconds = await waitForMotionToEnd(
                frame,
                "Motion tool preview",
            );
            expect(
                Math.abs(seconds - total),
                `Motion tool preview: the motion lasted ${seconds.toFixed(2)} s; the page's audio lasts ${total.toFixed(2)} s.`,
            ).toBeLessThan(TOLERANCE);
        },
    );

    // Leaving the page is what writes it to the book.
    await goToPage(page, await getFrontCoverId(page));

    await step(
        "The BloomPUB preview, turned to landscape, pans and zooms for as long as the page's audio",
        async () => {
            await selectPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            expect(
                await getMotionPreviewOffered(page),
                "A motion book's preview should offer to turn sideways.",
            ).toBe(true);
            await page
                .locator(".deviceAndControls .orientation-button.landscape")
                .click();
            await expect(
                page.locator(".deviceFrame.fullSize.landscape"),
                "Clicking the landscape button should turn the preview sideways.",
            ).toHaveCount(1, { timeout: slowed(10000) });
            await startTimingMotion(
                player,
                ".swiper-slide-active .bloom-ui-animationWrapper .bloom-canvas",
            );
            await goToPreviewPage(page, player, pageId);
            await waitForPreviewTurnToFinish(player);
            const seconds = await waitForMotionToEnd(
                player,
                "BloomPUB preview",
            );
            expect(
                Math.abs(seconds - total),
                `BloomPUB preview: the motion lasted ${seconds.toFixed(2)} s; the page's audio lasts ${total.toFixed(2)} s.`,
            ).toBeLessThan(TOLERANCE);
        },
    );
});
