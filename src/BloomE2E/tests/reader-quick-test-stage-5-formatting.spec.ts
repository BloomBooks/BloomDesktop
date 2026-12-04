// "Stage 5" of the French Decodable Leveled pack in the manual test "Decodable Reader and Leveled
// Reader Quick Test" (Test Case ID 414): the book is A4 Landscape and at stage 5; text typed on its
// page 1 takes the formatting that the page's pictures show (40 pt bold, line spacing 2, wide word
// spacing, an indented first line, left aligned, a line's space between paragraphs); and its
// format gear shows "Sorry, Reader Templates do not allow changes to formatting." in place of the
// formatting controls, because the pack's books lock their formatting.
//
// Not checked: the font, Corbel in the pictures. The font comes from the collection's settings,
// which a BloomPack does not carry, so the test's collection has its own.
//
// The pack's book is copied into the test's collection with the pack's reader settings, in place
// of installing the BloomPack and making a derivative (see helpers/readerToolsPacks.ts).

import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    goToPage,
    typeInGroup,
} from "../helpers/bookMaking";
import { openFormatDialog } from "../helpers/formatDialog";
import {
    getReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import { openReaderToolsPackBook } from "../helpers/readerToolsPacks";
import { getUiString } from "../helpers/api";

test.use({
    collectionSpec: { name: "french-stage-5", languages: ["fr"] },
});

const kPage1 = "55996683-a251-4e5c-9940-964b5047536e";
const kTextGroup = ".bloom-translationGroup:not(.bloom-imageDescription)";

/** A computed length in CSS px ("53.3333px"), in points (1 pt is 4/3 px), to 0.1 pt. */
function inPoints(px: string): number {
    return Math.round(((parseFloat(px) * 3) / 4) * 10) / 10;
}

test("Stage 5 is an A4 Landscape stage 5 book whose locked formatting applies to typed text [Test Case ID 414]", async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "French Decodable Leveled",
        "Stage 5",
    );
    await waitForReaderToolToRestore(page, "decodableReader", book);
    await goToPage(page, kPage1);

    await test.step("the book is A4 Landscape, at stage 5", async () => {
        await expect(
            editablePageFrame(page).locator(".bloom-page"),
            "Stage 5's page 1 should be A4 Landscape.",
        ).toHaveClass(/\bA4Landscape\b/);
        expect(
            await getReaderPhase(page, "decodableReader"),
            "Stage 5 should open at stage 5 of the Decodable Reader.",
        ).toBe(5);
    });

    await test.step("two typed paragraphs take the formatting that the page's pictures show", async () => {
        await typeInGroup(page, kTextGroup, "fr", "la bête\nle bébé");
        const shown = await editablePageFrame(page)
            .locator(`${kTextGroup} .bloom-editable[lang="fr"] p`)
            .evaluateAll((paragraphs) =>
                paragraphs.map((p) => {
                    const style = getComputedStyle(p);
                    return {
                        text: p.textContent,
                        fontSize: style.fontSize,
                        fontWeight: style.fontWeight,
                        wordSpacing: style.wordSpacing,
                        lineHeight: style.lineHeight,
                        textIndent: style.textIndent,
                        marginBottom: style.marginBottom,
                        textAlign: style.textAlign,
                    };
                }),
            );
        const inPointsAll = (p: (typeof shown)[number]) => ({
            text: p.text,
            fontSize: inPoints(p.fontSize),
            fontWeight: p.fontWeight,
            wordSpacing: inPoints(p.wordSpacing),
            lineHeight: inPoints(p.lineHeight),
            textIndent: inPoints(p.textIndent),
            textAlign: p.textAlign,
        });
        const expected = (text: string) => ({
            text,
            fontSize: 40,
            fontWeight: "700",
            wordSpacing: 5,
            lineHeight: 80,
            textIndent: 20,
            textAlign: "start",
        });
        expect(
            shown.map(inPointsAll),
            "Both paragraphs should be 40 pt bold, with wide (5 pt) word spacing, line spacing 2, a 20 pt first-line indent, and left aligned.",
        ).toEqual([expected("la bête"), expected("le bébé")]);
        // Space between paragraphs 1: a line (1em) after each paragraph but the last.
        expect(
            inPoints(shown[0].marginBottom),
            "There should be a line's space (40 pt) between the two paragraphs.",
        ).toBe(40);
    });

    await test.step('the format gear says "Sorry..." in place of the formatting controls', async () => {
        await openFormatDialog(page);
        const dialog = editablePageFrame(page).locator("#format-toolbar");
        const sorry = dialog.locator(
            '[data-i18n="BookEditor.FormattingDisabled"]',
        );
        await expect(
            sorry,
            "The Format dialog of a book whose formatting is locked should show its Sorry message.",
        ).toBeVisible();
        await expect(sorry).toHaveText(
            await getUiString(
                page,
                "BookEditor.FormattingDisabled",
                "Sorry, Reader Templates do not allow changes to formatting.",
            ),
        );
        await expect(
            dialog.locator("#tabRoot"),
            "The Format dialog of a book whose formatting is locked should not offer its formatting controls.",
        ).toBeHidden();
    });
});
