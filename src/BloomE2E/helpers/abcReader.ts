// Read the grade that the ABC Reader front and back matter (the pack the ABC brandings choose,
// src/content/templates/xMatter/project-specific/ABC-Reader-XMatter) shows on a page.
//
// The pack shows a book's grade in three places: a circle on the front cover, a "Grade N" line on
// the title page, and a "Grade:" row on the outside back cover. Each is a div holding the book's
// leveled-reader level or decodable stage (data-book="levelOrStageNumber"), drawn at font size 0
// so that the number itself never shows. What a reader sees is the pack's CSS ::before and ::after
// content, which the pack's stylesheet works out from the level on the book's body: "1" for levels
// 1 to 6 and for decodable books, "2" for levels 7 and 8, "3" for levels 9 and 10, and on the back
// cover "Kindergarten" for a book with no level or stage. These helpers read that content as the
// Edit tab draws it.

import { type Page } from "@playwright/test";
import { editablePageFrame } from "./bookMaking";

/** The grade one of the ABC Reader's front or back matter pages shows. */
export interface IAbcGradeShown {
    /** The words a reader sees where the page shows the grade, e.g. "Grade 2", "3" or "Kindergarten"; "" when they see none. */
    text: string;
    /**
     * The front cover's circle: its background colour, and whether its "GRADE" label shows.
     * Undefined on the other pages, which have no circle.
     */
    circle?: { color: string; labelShows: boolean };
}

/**
 * The grade that the page the Edit tab shows (the front cover, title page or outside back cover of
 * a book in the ABC Reader pack) shows. Throws when the page has no place for the grade, or more
 * than one.
 */
export async function getAbcGradeShown(page: Page): Promise<IAbcGradeShown> {
    return editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .evaluate((pageDiv) => {
            const view = pageDiv.ownerDocument.defaultView!;
            const places = pageDiv.querySelectorAll(
                '.abcLevel[data-book="levelOrStageNumber"]',
            );
            if (places.length !== 1)
                throw new Error(
                    `The page (${pageDiv.getAttribute("data-xmatter-page")}) has ${places.length} places for the ABC Reader's grade; expected exactly one. Is the book in the ABC Reader pack?`,
                );
            // The content of a pseudo-element, without its quotes; "none" and "normal" draw nothing.
            const drawn = (pseudo: "::before" | "::after") => {
                const content = view.getComputedStyle(
                    places[0],
                    pseudo,
                ).content;
                return /^".*"$/.test(content) ? content.slice(1, -1) : "";
            };
            const shown: {
                text: string;
                circle?: { color: string; labelShows: boolean };
            } = { text: (drawn("::before") + drawn("::after")).trim() };
            const circle = pageDiv.querySelector(".numberCircle");
            if (circle) {
                const label = circle.querySelector(".numberLabel");
                shown.circle = {
                    color: view.getComputedStyle(circle).backgroundColor,
                    labelShows:
                        !!label &&
                        view.getComputedStyle(label).visibility === "visible",
                };
            }
            return shown;
        });
}
