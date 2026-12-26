import { afterEach, describe, expect, it } from "vitest";
import { removeUnusedParagraphsBelowTables } from "./tableInTextConstants";
import { childrenOfText } from "./tablesInTextTestUtils";

// A table in a box's text as it is saved: a bloom-table between the box's paragraphs, whose one cell
// holds a text box of its own.
const kTable =
    '<div class="bloom-table bloom-tableInText" contenteditable="false"><div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"><p>Cell</p></div></div></div></div>';

/** A page whose text box, with id "text", holds `html`. */
function setupPage(html: string): void {
    document.body.innerHTML = `
        <div class="bloom-page">
            <div class="bloom-translationGroup">
                <div class="bloom-editable" lang="en" id="text">${html}</div>
            </div>
        </div>`;
}

describe("the empty paragraph below a table that ends the text", () => {
    afterEach(() => (document.body.innerHTML = ""));

    it("is removed from the page that is saved, and only that paragraph", () => {
        setupPage(`<p>First.</p><p>Last.</p>${kTable}<p><br></p>`);
        expect(childrenOfText()).toEqual([
            "P:First.",
            "P:Last.",
            "[table]",
            "P:",
        ]);

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual(["P:First.", "P:Last.", "[table]"]);
    });

    it("is kept when something has been typed in it", () => {
        setupPage(`<p>First.</p>${kTable}<p>Typed below.</p>`);

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First.",
            "[table]",
            "P:Typed below.",
        ]);
    });

    it("is kept when the author has given it a class, such as Do Not Indent", () => {
        setupPage(`<p>First.</p>${kTable}<p class="bloom-noIndent"><br></p>`);

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual(["P:First.", "[table]", "P:"]);
    });

    it("is removed when it is the emptied second half of a paragraph that the table split", () => {
        setupPage(
            `<p>First.</p><p>Last </p>${kTable}<p class="bloom-splitByTable"><br></p>`,
        );

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual(["P:First.", "P:Last ", "[table]"]);
    });

    it("is kept when it holds a Shift+Enter line break", () => {
        setupPage(
            `<p>First.</p>${kTable}<p><span class="bloom-linebreak"></span><br></p>`,
        );

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual(["P:First.", "[table]", "P:"]);
    });

    it("is kept when a heading follows it, since the text does not end there", () => {
        setupPage(`<p>First.</p>${kTable}<p><br></p><h2>Heading</h2>`);

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First.",
            "[table]",
            "P:",
            "H2:Heading",
        ]);
    });

    // The same for anything after it that is part of the text, such as another table.
    it("is kept when another table follows it, since the text does not end there", () => {
        setupPage(`<p>First.</p>${kTable}<p><br></p>${kTable}`);

        removeUnusedParagraphsBelowTables(document.body);

        expect(
            childrenOfText(),
            "The blank line between the two tables was taken out of the saved page.",
        ).toEqual(["P:First.", "[table]", "P:", "[table]"]);
    });

    it("is removed when only the box's format button follows it", () => {
        setupPage(
            `<p>First.</p>${kTable}<p><br></p><div id="formatButton" class="bloom-ui" contenteditable="false"></div>`,
        );

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual(["P:First.", "[table]", "DIV:"]);
    });

    it("leaves an empty paragraph that does not follow a table", () => {
        setupPage(`<p>First.</p>${kTable}<p>Below.</p><p><br></p>`);

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First.",
            "[table]",
            "P:Below.",
            "P:",
        ]);
    });
});
