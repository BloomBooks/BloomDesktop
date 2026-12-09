// A book whose first language is written right to left reads from right to left in its ePUB. The
// ePUB's spine says so (page-progression-direction "rtl", EpubMaker.cs), the ePUB screen previews it
// in Readium's right-to-left reader (Readium/indexRtl.html), whose left arrow turns to the next page
// and right arrow to the one before, and every page of the ePUB is marked dir="rtl"
// (EpubMaker.SetDirAttributes), so its text runs from the right edge of each box.
//
// Automates the manual test "Readium ePUB RTL Page Order" (Test Case ID 724). The case marks an
// Arabic collection's language right to left, makes a derivative of an Arabic book from Bloom
// Library, previews its ePUB, and checks that the pages go the right-to-left way and that the text
// on each page is aligned to the right. Its notes say that an English book behaves the same as long
// as the first language is marked right to left, so the test makes its own English book rather than
// downloading one. The language is marked right to left by rewriting the collection's settings and
// starting Bloom again; going through the Settings dialog to do that is what "RTL ePUB Navigation
// Arrows" (Test Case ID 163, epub-right-to-left-page-turns.spec.ts) tests. The same book is first
// previewed while the language is left to right, so that the test also shows that the alignment
// it checks follows the setting.
//
// The text checked is the words typed on the book's two content pages. The front and back matter's
// text is centred whichever way the language runs, so it is not checked.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    kEnterpriseSubscriptionCode,
    restartWithCollectionSettings,
    type ICollectionSettings,
} from "../helpers/collectionSettings";
import {
    clickEpubPreviewArrow,
    getEpubPreviewPageAddress,
    getEpubPreviewSpine,
    getEpubPreviewTextPlacements,
    isEpubPreviewReaderRightToLeft,
    openEpubPublishScreen,
    showEpubPreview,
    showEpubPreviewPage,
    type IEpubPreviewTextPlacement,
} from "../helpers/epubPublish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

const SETTINGS: ICollectionSettings = {
    languages: ["en"],
    // Publishing an ePUB needs Pro.
    subscriptionCode: kEnterpriseSubscriptionCode,
};

test.use({
    collectionSpec: {
        name: "epub-rtl-page-order",
        ...SETTINGS,
    },
});

const GROUP = ".bloom-translationGroup";
/** The words typed on each content page: short enough to leave most of the line empty. */
const WORDS = ["Page one.", "Page two."];
/**
 * How far from its box's edge a line of words may end and still count as against that edge: a
 * little more than the rounding of a font's side bearings.
 */
const AGAINST_EDGE = 2;
/** How far from the other edge the words must stay, to show the line is not simply full. */
const CLEAR_OF_EDGE = 50;

test("in a book whose language is right to left, the ePUB preview's pages go from right to left and their text is aligned to the right [Test Case ID 724]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));

    // makeBookFromTemplate finds the template by its English title. Switching the UI language can
    // replace the shell page, so the page is read from bloomApp after it.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const made = await step("Make a book with two pages of text", async () => {
        const folder = await makeBookFromTemplate(page, "Basic Book");
        const pageIds: string[] = [];
        for (const words of WORDS) {
            pageIds.push(await addPageAndGetId(page, "Just Text"));
            await typeInGroup(page, GROUP, "en", words);
        }
        return { folder, pageIds };
    });
    if (!made)
        throw new Error("The step that makes the book returned nothing.");

    await step(
        "While the language is left to right, the ePUB preview aligns each page's text to the left",
        async () => {
            await openEpubPublishScreen(page);
            await showEpubPreview(page);
            expect(
                isEpubPreviewReaderRightToLeft(page),
                "sanity check: a left-to-right book is previewed in the left-to-right reader",
            ).toBe(false);
            for (const [i, pageId] of made.pageIds.entries()) {
                await showEpubPreviewPage(page, pageId);
                const box = await getTypedBox(page, WORDS[i]);
                expect(
                    box.direction,
                    `sanity check: "${WORDS[i]}" runs left to right`,
                ).toBe("ltr");
                expectAgainstEdge(box, "left");
            }
        },
    );

    const reopened = await step(
        "Mark the language right to left, start Bloom again, and preview the ePUB again",
        async () => {
            const shell = await restartWithCollectionSettings(bloomApp, {
                ...SETTINGS,
                rightToLeftLanguages: ["en"],
            });
            await selectBook(shell, made.folder);
            await openEpubPublishScreen(shell);
            await showEpubPreview(shell);
            return shell;
        },
    );
    if (!reopened)
        throw new Error("The step that starts Bloom again returned no page.");

    await step(
        "The left arrow turns through every page in the ePUB's order, each text page aligned to the right, and the right arrow turns back",
        async () => {
            expect(
                isEpubPreviewReaderRightToLeft(reopened),
                "A right-to-left book should be previewed in the right-to-left reader.",
            ).toBe(true);
            const spine = await getEpubPreviewSpine(reopened);
            expect(
                spine.direction,
                "The ePUB should tell a reader app that it runs right to left.",
            ).toBe("rtl");
            expect(
                spine.pages.length,
                "sanity check: the ePUB has more pages than its two text pages",
            ).toBeGreaterThan(WORDS.length);
            await expect
                .poll(() => getEpubPreviewPageAddress(reopened), {
                    timeout: slowed(30000),
                    message:
                        "The preview should open on the ePUB's first page.",
                })
                .toBe(spine.pages[0]);

            const checked: string[] = [];
            for (let i = 1; i < spine.pages.length; i++) {
                expect(
                    await clickEpubPreviewArrow(reopened, "left"),
                    `The left arrow should turn from page ${i} of the ePUB to page ${i + 1}.`,
                ).toBe(spine.pages[i]);
                const { pageId } = await getEpubPreviewTextPlacements(reopened);
                const index = made.pageIds.findIndex(
                    (id) => pageId === id || pageId === `i${id}`,
                );
                if (index < 0) continue;
                const box = await getTypedBox(reopened, WORDS[index]);
                expect(
                    box.direction,
                    `"${WORDS[index]}" should run right to left.`,
                ).toBe("rtl");
                expectAgainstEdge(box, "right");
                checked.push(WORDS[index]);
            }
            expect(
                checked,
                "The left arrow should have turned to each text page once.",
            ).toEqual(WORDS);

            expect(
                await clickEpubPreviewArrow(reopened, "right"),
                "The right arrow should turn from the last page back to the one before it.",
            ).toBe(spine.pages[spine.pages.length - 2]);
        },
    );
});

/** The one text box on the preview's page that holds `words`. */
async function getTypedBox(
    page: Page,
    words: string,
): Promise<IEpubPreviewTextPlacement> {
    const { boxes } = await getEpubPreviewTextPlacements(page);
    const matching = boxes.filter((box) => box.text === words);
    expect(
        matching,
        `The page should have one text box holding "${words}". Its boxes: ${JSON.stringify(boxes)}`,
    ).toHaveLength(1);
    return matching[0];
}

/** Expect the box's words to sit against its `side` edge, well clear of the other one. */
function expectAgainstEdge(
    box: IEpubPreviewTextPlacement,
    side: "left" | "right",
): void {
    const near = side === "left" ? box.leftGap : box.rightGap;
    const far = side === "left" ? box.rightGap : box.leftGap;
    const other = side === "left" ? "right" : "left";
    expect(
        Math.abs(near),
        `"${box.text}" should sit against the ${side} edge of its box; it is ${near.toFixed(1)}px from it.`,
    ).toBeLessThanOrEqual(AGAINST_EDGE);
    expect(
        far,
        `"${box.text}" should leave the ${other} part of its line empty; it ends ${far.toFixed(1)}px from the ${other} edge.`,
    ).toBeGreaterThan(CLEAR_OF_EDGE);
}
