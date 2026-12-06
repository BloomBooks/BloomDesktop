// A page whose picture has an image description shows its text box's source bubble as soon as
// Bloom shows the page after "Choose Different Layout", without the person first clicking away and
// back into the box.
//
// Automates the manual test "Source Bubbles With Image Description" (Test Case ID 756), which came
// from BL-14264: on a page with an image description, a text box that does not fill the page's
// width (as on "Picture on Left") showed no source bubble until the person clicked outside the page
// and back into the box. The image description is a translation group of its own, inside the
// picture and hidden while the Image Description tool is closed, so it must not take the place of
// the page's text box.
//
// The case has the tester make a book from "A Family Learns about Immunisations" in the Sample
// Shells Bloom installs, change page 2 to "Picture on Left" (which Bloom now calls "Image on Left"), and hover over the text box. The test
// does that in a Spanish collection, so the shell's English text goes into the source bubble.
//
// Which bubble shows is read from Bloom's own markup: the qTip each group's aria-describedby names,
// and whether Bloom has cut it down ("passive-bubble").

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { chooseDifferentLayout } from "../helpers/addPageDialog";
import {
    editablePageFrame,
    getContentPages,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import { pageFrameOrigin } from "../helpers/formatDialog";
import { waitForClickToSettle } from "../helpers/realClick";
import {
    clickIntoGroup,
    clickOutsidePage,
    expectSourceBubbleStates,
    getFocusedGroupIndex,
    getSourceBubble,
    type SourceBubbleState,
} from "../helpers/sourceBubbles";
import { runPageMenuCommand, selectPage } from "../helpers/pageThumbnails";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "source-bubble-image-description",
        languages: ["es"],
    },
});

const kShell = "A Family Learns about Immunisations";

/** The language the collection translates into; the book's boxes in it start empty. */
const kVernacular = "es";

const kImageDescription = ".bloom-imageDescription";

/** The page's translation groups, in document order, as each is an image description or not. */
async function getGroupKinds(page: Page): Promise<boolean[]> {
    return editablePageFrame(page).evaluate(
        (selector) =>
            Array.from(
                document.querySelectorAll(".bloom-translationGroup"),
            ).map((group) => group.matches(selector)),
        kImageDescription,
    );
}

/**
 * The bubble states the page's groups are in when only the text box's bubble shows (`shown` is
 * "full") or none does ("none"): an image description's bubble never shows while the Image
 * Description tool is closed.
 */
function statesWithTextBox(
    kinds: boolean[],
    shown: SourceBubbleState,
): SourceBubbleState[] {
    return kinds.map((isImageDescription) =>
        isImageDescription ? "none" : shown,
    );
}

/** Rest the pointer over the middle of one translation group, without pressing a button. */
async function hoverOverGroup(page: Page, groupIndex: number): Promise<void> {
    const frame = editablePageFrame(page);
    const group = frame.locator(".bloom-translationGroup").nth(groupIndex);
    const rect = await group.evaluate((element) => {
        const r = element.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const origin = await pageFrameOrigin(page);
    await page.mouse.move(origin.x + rect.x, origin.y + rect.y, { steps: 5 });
    await expect
        .poll(() => group.evaluate((element) => element.matches(":hover")), {
            timeout: slowed(15000),
            message: "The pointer is not over the text box after moving to it.",
        })
        .toBe(true);
    await waitForClickToSettle(frame);
}

test("a text box beside a picture with an image description shows its source bubble after Choose Different Layout, without clicking away and back [Test Case ID 756]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    // The page menu's command and the layout dialog's pages are found by their English labels.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const pageId = await step(
        `Make a book from "${kShell}" and select its page 2`,
        async () => {
            await makeBookFromSourceBook(page, "Sample Shells", kShell);
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                `test setup: "${kShell}" should have at least two content pages`,
            ).toBeGreaterThanOrEqual(2);
            const id = contentPages[1].id;
            await selectPage(page, id);
            return id;
        },
    );
    if (!pageId) throw new Error("No book was made from the shell.");

    await step(
        'Change page 2\'s layout to "Image on Left" from the page menu',
        async () => {
            await runPageMenuCommand(page, pageId, "Choose Different Layout");
            await chooseDifferentLayout(page, "Image on Left", "Basic Book");
            await expect(
                editablePageFrame(page).locator(".bloom-page .pageLabel"),
                "The page's layout did not change to Image on Left.",
            ).toHaveText("Image on Left");
        },
    );

    const kinds = await step(
        "The page has a text box beside the picture, and the picture has an image description",
        async () => {
            const groupKinds = await getGroupKinds(page);
            expect(
                groupKinds.filter((isImageDescription) => !isImageDescription)
                    .length,
                "test setup: an Image on Left page should have one text box",
            ).toBe(1);
            const description = editablePageFrame(page).locator(
                `${kImageDescription} .bloom-editable[lang="en"]`,
            );
            await expect(
                description,
                "test setup: the picture should have an image description",
            ).toHaveCount(1);
            expect(
                ((await description.textContent()) ?? "").trim(),
                "test setup: the picture's image description should have English text",
            ).not.toBe("");
            const textBox = editablePageFrame(page)
                .locator(".bloom-translationGroup")
                .nth(groupKinds.indexOf(false));
            const widths = await textBox.evaluate((group) => ({
                box: group.getBoundingClientRect().width,
                page: document
                    .querySelector(".bloom-page .marginBox")!
                    .getBoundingClientRect().width,
            }));
            expect(
                widths.box,
                "test setup: the text box should not fill the page's width",
            ).toBeLessThan(widths.page * 0.75);
            return groupKinds;
        },
    );
    if (!kinds) throw new Error("The page's groups were not read.");
    const textGroup = kinds.indexOf(false);

    await step("Hover over the text box: its source bubble shows", async () => {
        const says =
            "Without any click since the layout changed, the text box's source bubble should show.";
        await expect
            .poll(() => getFocusedGroupIndex(page), {
                timeout: slowed(30000),
                message: `${says} Bloom did not put the insertion point in the text box.`,
            })
            .toBe(textGroup);
        await hoverOverGroup(page, textGroup);
        await expectSourceBubbleStates(
            page,
            statesWithTextBox(kinds, "full"),
            says,
        );
    });

    await step(
        "Click outside the page, then inside the text box: its source bubble shows",
        async () => {
            await clickOutsidePage(page);
            await expectSourceBubbleStates(
                page,
                statesWithTextBox(kinds, "none"),
                "After a click outside the page, no source bubble should show.",
            );
            await clickIntoGroup(page, textGroup, kVernacular);
            await expectSourceBubbleStates(
                page,
                statesWithTextBox(kinds, "full"),
                "After a click inside the text box, its source bubble should show.",
            );
            const bubble = await getSourceBubble(
                page,
                ".bloom-translationGroup",
                kVernacular,
                textGroup,
            );
            expect(
                bubble.texts.map((text) => text.lang),
                "The text box's source bubble should offer the shell's English.",
            ).toContain("en");
        },
    );
});
