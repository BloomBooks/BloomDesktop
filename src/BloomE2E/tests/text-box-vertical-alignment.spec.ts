// A text box's vertical alignment, chosen on the Alignment tab of Change Layout's Text Box
// Properties, moves the box's text to the top, the middle or the bottom of the box, and stays as
// chosen once the author leaves the page and comes back. Automates the manual test "Text Box
// Vertical Alignment" [Test Case ID 370].
//
// The test makes a book with a Just Text page, whose one text box fills the page, and types a line
// into it, so the box has far more room than the text needs. For each alignment it measures the
// gap between the text and the top of the box and the gap between the text and its bottom: top
// leaves no gap above, center leaves the two gaps equal, and bottom leaves no gap below. It then
// goes to another page and back, measures again, and reopens Text Box Properties, which must show
// the same alignment selected. It chooses center, bottom and top in turn, so each choice starts
// from a different one and the last proves that top can be chosen again.
//
// On a Debug build this test fails while BL-17169 is open: each time Text Box Properties opens,
// a Debug build reports that one of the dialog's strings cannot be localized, and the fixture
// fails a test during which Bloom reports a problem. A Release build, which the nightly runs,
// reports nothing.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { setChangeLayoutMode } from "../helpers/origami";
import {
    closeTextBoxProperties,
    openTextBoxProperties,
    setTextBoxVerticalAlignment,
} from "../helpers/textBoxProperties";
import type { VerticalAlignment } from "../helpers/textBoxScrollBars";
import { slowed } from "../fixtures/slowMode";

const LANG = "en";

test.use({
    collectionSpec: { name: "text-box-vertical-alignment", languages: [LANG] },
});

/** The one text group of a Just Text page. */
const kGroup = ".marginBox .bloom-translationGroup";
const kText = "The goat climbed the hill.";
/**
 * How much of the box's spare room (its height less the text's) a gap that should be nothing, or
 * the difference between two gaps that should be equal, may take. The box's own padding and the
 * paragraph's line height leave a few pixels; a wrong alignment is off by most of the room.
 */
const kTolerance = 0.1;

interface ITextGaps {
    /** From the top of the box's content to the top of its text, in CSS pixels. */
    above: number;
    /** From the bottom of its text to the bottom of the box's content, in CSS pixels. */
    below: number;
}

/**
 * The gaps above and below the text of the page's one text box, measured on the text itself (the
 * rectangle of a range round the shown language's editable), inside the box's padding.
 */
async function getTextGaps(page: Page): Promise<ITextGaps> {
    return editablePageFrame(page)
        .locator(kGroup)
        .evaluate((group, lang): ITextGaps => {
            const editable = group.querySelector(
                `.bloom-editable[lang="${lang}"]`,
            );
            if (!editable)
                throw new Error(`The text box has no ${lang} editable.`);
            const range = document.createRange();
            range.selectNodeContents(editable);
            const text = range.getBoundingClientRect();
            const box = group.getBoundingClientRect();
            const style = getComputedStyle(group);
            const top =
                box.top +
                parseFloat(style.borderTopWidth) +
                parseFloat(style.paddingTop);
            const bottom =
                box.bottom -
                parseFloat(style.borderBottomWidth) -
                parseFloat(style.paddingBottom);
            return { above: text.top - top, below: bottom - text.bottom };
        }, LANG);
}

/** Whether `gaps` put the text where `alignment` should. */
function isAligned(gaps: ITextGaps, alignment: VerticalAlignment): boolean {
    const room = gaps.above + gaps.below;
    switch (alignment) {
        case "top":
            return gaps.above < room * kTolerance;
        case "center":
            return Math.abs(gaps.above - gaps.below) < room * kTolerance;
        case "bottom":
            return gaps.below < room * kTolerance;
    }
}

/** Wait until the page's text box shows its text where `alignment` puts it. */
async function expectTextAligned(
    page: Page,
    alignment: VerticalAlignment,
    when: string,
): Promise<void> {
    let gaps: ITextGaps = { above: 0, below: 0 };
    // The poll answers with the gaps when they are wrong, so a failure shows the last ones seen.
    await expect
        .poll(
            async () => {
                gaps = await getTextGaps(page);
                return isAligned(gaps, alignment)
                    ? alignment
                    : `gap above ${Math.round(gaps.above)}px, below ${Math.round(gaps.below)}px`;
            },
            {
                message: `${when}, the text should sit at the ${alignment} of its box`,
                timeout: slowed(15000),
            },
        )
        .toBe(alignment);
    // The test is pointless unless the box has room to move the text in.
    expect(
        gaps.above + gaps.below,
        "test setup: the text box should be much taller than its one line of text",
    ).toBeGreaterThan(100);
}

/** Which alignment the Alignment tab of the open Text Box Properties dialog shows selected. */
async function getSelectedAlignmentInDialog(
    page: Page,
): Promise<VerticalAlignment[]> {
    await setChangeLayoutMode(page, true);
    const dialog = await openTextBoxProperties(page);
    await dialog
        .locator('h2.tab[data-i18n="EditTab.TextBoxProperties.Alignment"]')
        .click();
    const selected: VerticalAlignment[] = [];
    for (const alignment of ["top", "center", "bottom"] as const) {
        const button = dialog.locator(`#align-${alignment}`);
        await expect(button).toBeVisible();
        if (
            ((await button.getAttribute("class")) ?? "")
                .split(/\s+/)
                .includes("selectedIcon")
        )
            selected.push(alignment);
    }
    await closeTextBoxProperties(page);
    await setChangeLayoutMode(page, false);
    return selected;
}

test("a text box's vertical alignment from Text Box Properties moves its text and is kept [Test Case ID 370]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;
    let textPageId = "";
    let otherPageId = "";

    await step(
        "Make a book with two Just Text pages, and type a line on the first: it starts at the top",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            textPageId = await addPageAndGetId(page, "Just Text");
            otherPageId = await addPageAndGetId(page, "Just Text");
            await goToPage(page, textPageId);
            await typeInGroup(page, kGroup, LANG, kText);
            await expectTextAligned(
                page,
                "top",
                "Before any alignment is chosen",
            );
        },
    );

    for (const alignment of ["center", "bottom", "top"] as const) {
        await step(
            `Choose ${alignment} alignment in Text Box Properties: the text moves to the ${alignment} of the box`,
            async () => {
                await setTextBoxVerticalAlignment(page, alignment);
                await expectTextAligned(
                    page,
                    alignment,
                    `Once ${alignment} alignment was chosen`,
                );
                await waitForSnapshotStreamIdle(page);
            },
        );

        await step(
            `Go to another page and back: the text is still at the ${alignment}, and Text Box Properties shows ${alignment} selected`,
            async () => {
                await goToPage(page, otherPageId);
                await goToPage(page, textPageId);
                await expectTextAligned(
                    page,
                    alignment,
                    `After going to another page and back with ${alignment} alignment chosen`,
                );
                expect(
                    await getSelectedAlignmentInDialog(page),
                    `Text Box Properties should show only ${alignment} selected on its Alignment tab`,
                ).toEqual([alignment]);
            },
        );
    }
});
