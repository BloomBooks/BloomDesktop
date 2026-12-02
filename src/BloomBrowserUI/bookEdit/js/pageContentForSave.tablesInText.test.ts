import { afterEach, describe, it, expect, vi } from "vitest";

// The save asks the canvas element manager whether canvas elements are being edited. The page here
// has none, and the real manager needs the comic library that the unit tests stand in for.
vi.mock(
    "./canvasElementManager/CanvasElementManager",
    async (importOriginal) => ({
        ...(await importOriginal<object>()),
        theOneCanvasElementManager: { isCanvasElementEditingOn: false },
    }),
);

import { getPageContentForSaveWhenReady } from "./bloomEditing";
import { kTableInTextClass } from "./tableInTextConstants";
import { childrenOfText, element } from "./tablesInTextTestUtils";

// A table that ends a box's text has an empty paragraph after it while the page is edited, so that
// the user can type below the table. The page Bloom saves leaves that paragraph out until something
// is typed in it.
describe("the page that Bloom saves, with a table that ends a box's text", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    // A page with one box, whose text is a paragraph, a table, and then `afterTable`.
    function loadPage(afterTable: string): void {
        document.body.innerHTML =
            '<div class="bloom-page"><div class="marginBox">' +
            '<div class="bloom-translationGroup">' +
            '<div class="bloom-editable bloom-content1" lang="en" id="text">' +
            "<p>Above</p>" +
            `<div class="bloom-table ${kTableInTextClass}" contenteditable="false"><div class="bloom-cell"><div class="bloom-translationGroup">` +
            '<div class="bloom-editable bloom-content1" lang="en"><p>Cell</p></div>' +
            "</div></div></div>" +
            afterTable +
            "</div></div></div></div>";
    }

    // The children of the box whose id is "text" in the saved page, with the table shown as
    // [table] and a paragraph as its tag and text.
    async function childrenOfTextInSavedPage(): Promise<string[]> {
        const content = await getPageContentForSaveWhenReady();
        const saved = document.createElement("div");
        saved.innerHTML = content.split("<SPLIT-DATA>")[0];
        const box = saved.querySelector<HTMLElement>("#text");
        if (!box) throw new Error(`The saved page has no box: ${content}`);
        return childrenOfText(box);
    }

    it("leaves out the empty paragraph below the table, but not from the page being edited", async () => {
        loadPage("<p><br></p>");

        expect(
            await childrenOfTextInSavedPage(),
            "The saved page should not have the empty paragraph below the table.",
        ).toEqual(["P:Above", "[table]"]);
        expect(
            element("text").lastElementChild!.outerHTML,
            "The paragraph should stay in the page being edited, for the user to type in.",
        ).toBe("<p><br></p>");
    });

    it("keeps the paragraph below the table once something is typed in it", async () => {
        loadPage("<p>Typed</p>");

        expect(await childrenOfTextInSavedPage()).toEqual([
            "P:Above",
            "[table]",
            "P:Typed",
        ]);
    });
});
