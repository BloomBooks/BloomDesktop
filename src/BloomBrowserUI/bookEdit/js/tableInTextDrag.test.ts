import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { dropTargetFor, moveTableInText } from "./tableInTextDrag";
import { insertTableInText } from "./tablesInText";
import { kTableInTextClass } from "./tableInTextConstants";

// Attaching a table needs the bloom-table library and Bloom's page setup, which these tests are
// not about; they check where a dragged table goes.
vi.mock("./tableEditing", () => ({
    AttachNewTableAndSetUpItsCells: vi.fn(),
}));

let table: HTMLElement;

// A box whose text is "First half ", a table, "and second half.", "Last paragraph.", and a second
// box with text of its own.
beforeEach(() => {
    document.body.innerHTML = `
        <div class="bloom-page">
            <div class="bloom-translationGroup">
                <div class="bloom-editable" lang="en" id="text"><p id="first">First half and second half.</p><p id="last">Last paragraph.</p></div>
                <div class="bloom-editable" lang="fr" id="otherBox"><p id="otherText">Autre texte.</p></div>
            </div>
        </div>`;
    const caret = document.createRange();
    caret.setStart(element("first").firstChild!, 10);
    caret.collapse(true);
    table = insertTableInText(element("text"), caret);
    // Stands in for what the table library builds.
    table.innerHTML = `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en" tabindex="0" id="cellBox"><p id="cellText">In the cell</p></div></div></div>`;
});
afterEach(() => (document.body.innerHTML = ""));

function element(id: string): HTMLElement {
    const result = document.getElementById(id);
    if (!result)
        throw new Error(`test setup is broken: no element with id ${id}`);
    return result;
}

function caretIn(id: string, offset: number): Range {
    const range = document.createRange();
    range.setStart(element(id).firstChild!, offset);
    range.collapse(true);
    return range;
}

function childrenOfText(): string[] {
    return Array.from(element("text").children).map((child) =>
        child.classList.contains(kTableInTextClass)
            ? "[table]"
            : `${child.tagName}:${child.textContent}`,
    );
}

describe("dropTargetFor", () => {
    it("splits a paragraph for a caret in the middle of it", () => {
        expect(
            dropTargetFor(element("text"), table, caretIn("last", 4))?.kind,
        ).toBe("split");
    });

    it("shows a line for a caret at the start or end of a paragraph", () => {
        expect(
            dropTargetFor(element("text"), table, caretIn("last", 0))?.kind,
        ).toBe("line");
        expect(
            dropTargetFor(element("text"), table, caretIn("last", 15))?.kind,
        ).toBe("line");
    });

    it("refuses a drop inside the table itself", () => {
        expect(
            dropTargetFor(element("text"), table, caretIn("cellText", 3)),
        ).toBeUndefined();
    });

    it("refuses a drop in another box", () => {
        expect(
            dropTargetFor(element("text"), table, caretIn("otherText", 3)),
        ).toBeUndefined();
    });
});

describe("moveTableInText", () => {
    it("moves the same table into the middle of a later paragraph, splitting it", () => {
        expect(childrenOfText()).toEqual([
            "P:First half ",
            "[table]",
            "P:and second half.",
            "P:Last paragraph.",
        ]);

        moveTableInText(element("text"), table, caretIn("last", 4));

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last ",
            "[table]",
            "P:paragraph.",
        ]);
        // The very element, so the table library and its cells' text boxes still work on it.
        expect(element("text").querySelector("." + kTableInTextClass)).toBe(
            table,
        );
        expect(element("cellText").textContent).toBe("In the cell");
    });

    it("keeps the focus in the table, so that it stays selected", () => {
        element("cellBox").focus();
        expect(document.activeElement).toBe(element("cellBox"));

        moveTableInText(element("text"), table, caretIn("last", 4));

        expect(document.activeElement).toBe(element("cellBox"));
    });

    it("moves the table to the end of the text, with a paragraph after it, joining the paragraph it had split", () => {
        moveTableInText(element("text"), table, caretIn("last", 15));

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });

    it("joins the paragraph it had split and splits the one it is dropped in, whose second half has no indent", () => {
        const last = element("last");
        moveTableInText(element("text"), table, caretIn("last", 4));

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last ",
            "[table]",
            "P:paragraph.",
        ]);
        expect(element("first").classList.contains("bloom-noIndent")).toBe(
            false,
        );
        expect(last.classList.contains("bloom-noIndent")).toBe(false);
        expect(
            table.nextElementSibling!.classList.contains("bloom-noIndent"),
        ).toBe(true);
    });

    it("dropped further into the paragraph it had split, leaves that paragraph split only once", () => {
        expect(childrenOfText()).toEqual([
            "P:First half ",
            "[table]",
            "P:and second half.",
            "P:Last paragraph.",
        ]);

        moveTableInText(element("text"), table, caretIn("first", 5));

        expect(childrenOfText()).toEqual([
            "P:First ",
            "[table]",
            "P:half and second half.",
            "P:Last paragraph.",
        ]);
    });

    it("dropped into the second half of the paragraph it had split, moves the split there", () => {
        const secondHalf = table.nextElementSibling as HTMLElement;
        secondHalf.id = "secondHalf";

        moveTableInText(element("text"), table, caretIn("secondHalf", 4));

        expect(childrenOfText()).toEqual([
            "P:First half and ",
            "[table]",
            "P:second half.",
            "P:Last paragraph.",
        ]);
    });

    it("does not join a paragraph that the person chose not to indent, which no split made", () => {
        // A table between two whole paragraphs; the second has "Do Not Indent This Paragraph".
        element("text").innerHTML =
            `<p id="above">Above.</p><p id="below" class="bloom-noIndent">Below.</p><p id="last">Last paragraph.</p>`;
        element("above").after(table);
        expect(childrenOfText()).toEqual([
            "P:Above.",
            "[table]",
            "P:Below.",
            "P:Last paragraph.",
        ]);

        moveTableInText(element("text"), table, caretIn("last", 15));

        expect(childrenOfText()).toEqual([
            "P:Above.",
            "P:Below.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });

    it("does not join the second half once the person has turned its indent back on", () => {
        (table.nextElementSibling as HTMLElement).classList.remove(
            "bloom-noIndent",
        );

        moveTableInText(element("text"), table, caretIn("last", 15));

        expect(childrenOfText()).toEqual([
            "P:First half ",
            "P:and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });

    it("joining a second half to a first half whose text was deleted leaves no empty line", () => {
        element("first").innerHTML = "<br>";

        moveTableInText(element("text"), table, caretIn("last", 15));

        expect(element("first").innerHTML).toBe("and second half.");
    });

    it("does not join a paragraph after the table to a heading before it", () => {
        element("text").innerHTML =
            `<h2 id="heading">A heading</h2><p id="body" class="bloom-noIndent">Unindented text.</p><p id="last">Last paragraph.</p>`;
        element("heading").after(table);
        expect(childrenOfText()).toEqual([
            "H2:A heading",
            "[table]",
            "P:Unindented text.",
            "P:Last paragraph.",
        ]);

        moveTableInText(element("text"), table, caretIn("last", 15));

        expect(childrenOfText()).toEqual([
            "H2:A heading",
            "P:Unindented text.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });
});
