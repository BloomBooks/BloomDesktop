// The ABC-BARMM branding shows a book's grade, worked out from its Leveled Reader level, in three
// places. Automates the manual test "Branding that shows Grade Levels" [Test Case ID 125]:
//
// - A book that is not leveled is a kindergarten book: no grade on the front cover or the title
//   page, and "Kindergarten" on the back cover.
// - A leveled book at levels 1 to 6 is "Grade 1" with a blue circle on the front cover, at levels 7
//   and 8 "Grade 2" with a red circle, at level 9 "Grade 3" with a red circle. The grade shows on
//   the front cover's circle, on the title page ("Grade N") and in the back cover's "Grade:" row.
//
// A person gets the branding by entering its subscription code in the Settings dialog, which also
// puts the collection on the ABC Reader front and back matter pack. A test cannot use a real code
// (each carries a checksum, and this one is a customer's), so it uses the e2e/setBranding hook, as
// branding-slots.spec.ts does: the hook brings the book up to date with the branding, which puts it
// in the ABC Reader pack (the branding's "xmatter" preset). It is set from the Collection tab
// because the Edit tab would save the page it is showing, in the old pack, back over the new one.
//
// The circle's colours are compared with each other rather than with fixed values: grades 2 and 3
// must be drawn in a colour that is not grade 1's.
//
// The case's collection has nine levels ("Level 7 of 9"), so the test gives it nine. It steps the
// level up one at a time, as a person does, and waits for Bloom to save each level in the book
// before the next: the pack works out the grade from the level on the book's body.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getAbcGradeShown, type IAbcGradeShown } from "../helpers/abcReader";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { goToXmatterPage } from "../helpers/branding";
import { selectBook } from "../helpers/collection";
import { setBranding } from "../helpers/collectionSettings";
import { changeSavedReaderSettings } from "../helpers/readerSetup";
import {
    expandReaderTool,
    makeBookLeveled,
    setReaderPhase,
    waitForLevelToBeRecordedInTheBook,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import { enableToolForBook } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "abc-branding-grade-levels", languages: ["en"] },
});

const LEVEL_COUNT = 9;

// The grade the case gives for each level it names, and for the levels at either side of a change.
const GRADE_AT_LEVEL: Record<number, number> = { 1: 1, 6: 1, 7: 2, 8: 2, 9: 3 };

// The pages that show the grade, by their data-xmatter-page.
const FRONT_COVER = "frontCover";
const TITLE_PAGE = "titlePage";
const BACK_COVER = "outsideBackCover";

/** What each of the three pages shows. */
async function getGradesShown(
    page: Page,
): Promise<Record<string, IAbcGradeShown>> {
    const shown: Record<string, IAbcGradeShown> = {};
    for (const xmatterPage of [FRONT_COVER, TITLE_PAGE, BACK_COVER]) {
        await goToXmatterPage(page, xmatterPage);
        shown[xmatterPage] = await getAbcGradeShown(page);
    }
    return shown;
}

test("ABC-BARMM branding shows the grade of a book's level [TC-125]", async ({
    page,
}) => {
    // Nine level steps, each waiting up to 15 s for Bloom's save, and 18 visits to front and back
    // matter pages, on top of making the book; a run here takes about 3 minutes.
    test.setTimeout(slowed(6 * 60 * 1000));

    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    // After makeBookFromTemplate: the settings endpoint needs a current book.
    await changeSavedReaderSettings(page, (settings) => {
        const first = settings.levels?.[0];
        if (!first)
            throw new Error(
                "The collection's reader settings have no levels to copy.",
            );
        settings.levels = Array.from({ length: LEVEL_COUNT }, (_, i) => ({
            ...first,
            name: String(i + 1),
        }));
    });

    await switchTab(page, "collection");
    await selectBook(page, bookFolder);
    await setBranding(page, "ABC-BARMM");
    await switchTab(page, "edit");

    // Not leveled: kindergarten.
    const kindergarten = await getGradesShown(page);
    expect(
        kindergarten[FRONT_COVER].text,
        "A book that is not leveled should show no grade on its front cover.",
    ).toBe("");
    expect(
        kindergarten[FRONT_COVER].circle,
        "A book that is not leveled should show no grade circle on its front cover: the circle should be transparent and its GRADE label hidden.",
    ).toEqual({ color: "rgba(0, 0, 0, 0)", labelShows: false });
    expect(
        kindergarten[TITLE_PAGE].text,
        "A book that is not leveled should show no grade on its title page.",
    ).toBe("");
    expect(
        kindergarten[BACK_COVER].text,
        "A book that is not leveled should say Kindergarten in its back cover's Grade row.",
    ).toBe("Kindergarten");

    await makeBookLeveled(page);
    await enableToolForBook(page, bookFolder, "leveledReader");
    await expandReaderTool(page, "leveledReader");
    await waitForReaderToolToRestore(page, "leveledReader", bookFolder);

    let grade1Color: string | undefined;
    let redColor: string | undefined;
    for (let level = 1; level <= LEVEL_COUNT; level++) {
        await setReaderPhase(page, "leveledReader", level);
        await waitForLevelToBeRecordedInTheBook(page, bookFolder);
        const grade = GRADE_AT_LEVEL[level];
        if (grade === undefined) continue;

        const shown = await getGradesShown(page);
        const at = `At Leveled Reader level ${level}`;
        expect(
            shown[FRONT_COVER].text,
            `${at}, the front cover's circle should show grade ${grade}.`,
        ).toBe(String(grade));
        expect(
            shown[TITLE_PAGE].text,
            `${at}, the title page should say Grade ${grade}.`,
        ).toBe(`Grade ${grade}`);
        expect(
            shown[BACK_COVER].text,
            `${at}, the back cover's Grade row should show ${grade}.`,
        ).toBe(String(grade));

        const circle = shown[FRONT_COVER].circle!;
        expect(
            circle.labelShows,
            `${at}, the front cover's circle should show its GRADE label.`,
        ).toBe(true);
        expect(
            circle.color,
            `${at}, the front cover's circle should be filled in.`,
        ).not.toBe("rgba(0, 0, 0, 0)");
        if (grade === 1) {
            grade1Color ??= circle.color;
            expect(
                circle.color,
                `${at}, the grade 1 circle should be the same colour as at level 1.`,
            ).toBe(grade1Color);
        } else {
            expect(
                circle.color,
                `${at}, the grade ${grade} circle should not be grade 1's colour (blue).`,
            ).not.toBe(grade1Color);
            redColor ??= circle.color;
            expect(
                circle.color,
                `${at}, the grade ${grade} circle should be the same red as grade 2's at level 7.`,
            ).toBe(redColor);
        }
    }
});
