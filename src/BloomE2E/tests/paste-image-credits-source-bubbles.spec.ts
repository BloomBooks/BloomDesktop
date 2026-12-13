// "Paste Image Credits" in the source bubble of the title page's contributions box, while the
// funding box below it has a source bubble too. Automates the manual test "Paste Credits From
// BL-9901" (Test Case ID 277).
//
// When the book's contributions and funding boxes hold text in a language that the collection no
// longer shows there, each box gets a source bubble, and the two bubbles overlap. The "Paste Image
// Credits" link is then on the bubble's "i" (hint) tab. A click on that tab takes the focus from the
// contributions box, and before BL-9901 the box's blur handler shrank the bubble back to its
// passive size, under the funding box's bubble, so that the click on the link landed on the funding
// bubble and nothing was pasted. BloomSourceBubbles.SetupTooltips now leaves a bubble alone when
// the focus went into the bubble itself (it has the class "qtip-focus").
//
// The test follows the steps on the card: a collection whose Language 2 is English, a book with
// English text in both boxes, then Language 2 changed to Spanish, so that the English text moves
// into the source bubbles of the boxes that now show Spanish.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    editBook,
    getContentPages,
    getPages,
    goToPage,
    groupTextBox,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    expectImageInfoButton,
    imageInfoButton,
    pictureCanvasOf,
} from "../helpers/canvasElements";
import { restartWithCollectionSettings } from "../helpers/collectionSettings";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { chooseImageFile, FIRST_IMAGE } from "../helpers/images";
import { realClick } from "../helpers/realClick";
import { getSourceBubble } from "../helpers/sourceBubbles";
import { getOriginalContributions, goToTitlePage } from "../helpers/titlePage";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "paste-image-credits-source-bubbles";

test.use({
    // One language: Bloom then treats Language 2 as English too, as on the card.
    collectionSpec: { name: kCollectionName, languages: ["en"] },
});

// The language that Language 2 becomes, so that the English text goes into source bubbles.
const kNewLanguage2 = "es";

// The copyright holder of the book's picture. Unusual enough that finding it cannot be a
// coincidence.
const kHolder = "Kingfisher Pictures";

// One short line in each box is enough to make the bubbles overlap (the card's steps).
const kContributions = "Written by Ana Lopez.";
const kFunding = "Funded by the Rainbow Fund.";

/** The translation group of the title page field whose boxes have this data-book key. */
function fieldSelector(key: string): string {
    return `.bloom-translationGroup:has(> .bloom-editable[data-book="${key}"])`;
}
const kContributionsGroup = fieldSelector("originalContributions");
const kFundingGroup = fieldSelector("funding");

/** The path of a picture in the suite's fixtures/images folder. */
function fixtureImage(name: string): string {
    return Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );
}

/** The source bubble (a qTip) that Bloom ties to a translation group by aria-describedby. */
async function sourceBubbleOf(page: Page, groupSelector: string) {
    const bubbleId = await editablePageFrame(page)
        .locator(groupSelector)
        .first()
        .getAttribute("aria-describedby");
    if (!bubbleId)
        throw new Error(`The group "${groupSelector}" has no source bubble.`);
    return editablePageFrame(page).locator(`[id="${bubbleId}"]`);
}

test("Paste Image Credits works from the contributions box's source bubble when the funding box's bubble overlaps it [Test Case ID 277]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(400000));

    // The Copyright and License dialog's fields and buttons are found by their English wording,
    // and a freshly launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    let page = bloomApp.page;

    let bookFolder = "";
    await step(
        "Make a Basic Book with a picture that has a copyright",
        async () => {
            bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await chooseImageFile(page, fixtureImage("bird.png"));
            const picture = editablePageFrame(page)
                .locator(FIRST_IMAGE)
                .first();
            const pictureBox = pictureCanvasOf(picture);
            // A picture with no copyright gets the red "missing information" button, which always
            // shows; that is the button a person clicks.
            await expectImageInfoButton(
                page,
                { showing: true, missingInfo: true },
                "The new picture, which has no copyright yet, does not show the red image information button.",
                pictureBox,
            );
            await realClick(imageInfoButton(page, pictureBox));
            await setCopyrightHolder(page, kHolder);
            await expect
                .poll(
                    async () =>
                        picture.evaluate(
                            (img) => img.getAttribute("data-copyright") ?? "",
                        ),
                    {
                        timeout: slowed(30000),
                        message:
                            "OK in the Copyright and License dialog did not put the copyright on the picture.",
                    },
                )
                .toContain(kHolder);
        },
    );

    await step(
        "Type English into the title page's contributions and funding boxes",
        async () => {
            await goToTitlePage(page);
            await typeInGroup(page, kContributionsGroup, "en", kContributions);
            await typeInGroup(page, kFundingGroup, "en", kFunding);
            // Leaving the page saves it.
            const cover = (await getPages(page)).find((p) =>
                /cover/i.test(p.caption),
            );
            if (!cover) throw new Error("The book has no front cover page.");
            await goToPage(page, cover.id);
        },
    );

    await step(
        `Change Language 2 to "${kNewLanguage2}" and open the book's title page again`,
        async () => {
            page = await restartWithCollectionSettings(bloomApp, {
                languages: ["en", kNewLanguage2],
            });
            await editBook(page, bookFolder);
            await goToTitlePage(page);
        },
    );

    // Bloom fills a field's new box with the text of another language
    // (bloom-copyFromOtherLanguageIfNecessary), so the Spanish contributions box starts with a
    // copy of the English.
    let contributionsBefore: string[] = [];
    await step(
        "Check that both boxes now show Spanish, with the English in overlapping source bubbles",
        async () => {
            contributionsBefore = await getOriginalContributions(page);
            for (const [group, text] of [
                [kFundingGroup, kFunding],
                [kContributionsGroup, kContributions],
            ]) {
                const bubble = await getSourceBubble(
                    page,
                    group,
                    kNewLanguage2,
                );
                expect(
                    bubble.shown,
                    `The box of "${group}" should show a source bubble.`,
                ).toBe(true);
                expect(bubble.texts).toContainEqual({ lang: "en", text });
            }
            // getSourceBubble left the focus in the contributions box, so its bubble is the full
            // one; the funding box's bubble is passive. The bug needs the two to overlap.
            const contributionsBox = await (
                await sourceBubbleOf(page, kContributionsGroup)
            ).boundingBox();
            const fundingBox = await (
                await sourceBubbleOf(page, kFundingGroup)
            ).boundingBox();
            expect(contributionsBox).not.toBeNull();
            expect(fundingBox).not.toBeNull();
            const overlap =
                contributionsBox!.x < fundingBox!.x + fundingBox!.width &&
                fundingBox!.x < contributionsBox!.x + contributionsBox!.width &&
                contributionsBox!.y < fundingBox!.y + fundingBox!.height &&
                fundingBox!.y < contributionsBox!.y + contributionsBox!.height;
            expect(
                overlap,
                `Sanity check: the contributions box's source bubble (${JSON.stringify(contributionsBox)}) and the funding box's (${JSON.stringify(fundingBox)}) should overlap, as in BL-9901.`,
            ).toBe(true);
        },
    );

    let credits: string[] = [];
    await step(
        'Click the contributions bubble\'s "i" tab, then its "Paste Image Credits" link',
        async () => {
            await clickInGroup(page, kContributionsGroup, kNewLanguage2);
            const bubble = await sourceBubbleOf(page, kContributionsGroup);
            // Real clicks, at the point where a person clicks: what BL-9901 broke is which
            // bubble is on top at that point.
            await realClick(bubble.locator("li#hint a.sourceTextTab"));
            const link = bubble.locator("a[href*='PasteImageCredits']");
            await expect(
                link,
                'The "i" tab of the contributions box\'s source bubble shows no "Paste Image Credits" link.',
            ).toBeVisible({ timeout: slowed(15000) });
            // Playwright's click presses on a point of the link that it has checked the link
            // receives, and fails if another element, such as the funding box's bubble, is on top
            // of it there. Bloom pastes only when the click leaves the link focused
            // (EditableDivUtils.pasteImageCredits reads document.activeElement).
            await link.click({ timeout: slowed(15000) });
            await expect
                .poll(
                    async () => (await getOriginalContributions(page)).length,
                    {
                        timeout: slowed(30000),
                        message:
                            'Clicking "Paste Image Credits" put nothing into the Spanish contributions box.',
                    },
                )
                .toBeGreaterThan(contributionsBefore.length);
            credits = await getOriginalContributions(page);
        },
    );

    await step(
        "Check that the picture's credit went into the Spanish contributions box only",
        async () => {
            expect(
                credits.slice(0, contributionsBefore.length),
                "Pasting the credits should keep what the contributions box held.",
            ).toEqual(contributionsBefore);
            const pasted = credits.slice(contributionsBefore.length);
            expect(
                pasted,
                "The book has one picture, so Bloom should paste one line of credits.",
            ).toHaveLength(1);
            expect(pasted[0]).toContain(kHolder);
            await expect(
                groupTextBox(page, kFundingGroup, kNewLanguage2),
                "Pasting the credits should put nothing into the funding box.",
            ).not.toContainText(kHolder);
        },
    );
});
