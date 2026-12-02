import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    onTestFinished,
    vi,
} from "vitest";
import {
    decideTableGuard,
    deleteAllButTables,
    getInsertTableMenuItem,
    insertTableInText,
    pasteTableIntoText,
    removeTableEditingFromSnapshotHtml,
    setUpCopiedTablesInText,
    selectionTouchesTableInText,
    setupTablesInText,
} from "./tablesInText";
import { EditableDivUtils } from "./editableDivUtils";
import { AttachNewTableAndSetUpItsCells } from "./tableEditing";
import {
    kTableInTextClass,
    removeUnusedParagraphsBelowTables,
    tableInTextMayShowItsButtons,
} from "./tableInTextConstants";
import { caretIn, childrenOfText, element } from "./tablesInTextTestUtils";
import { getActiveDelayIds } from "./pageContentDelays";

// Which ids the book's other pages use, as Bloom answers editView/idsUsedOnOtherPages; each test
// that needs some sets it.
let idsUsedOnOtherPages: string[] = [];
vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../utils/bloomApi")>()),
    postJsonAsync: vi.fn(async (url: string, data: { ids: string[] }) => {
        if (url !== "editView/idsUsedOnOtherPages")
            throw new Error(`Unexpected post to ${url}`);
        return {
            data: data.ids.filter((id) => idsUsedOnOtherPages.includes(id)),
        };
    }),
}));
// Attaching a table needs the bloom-table library and Bloom's page setup, which these tests are
// not about; they check where the table goes and what the menu offers. A pasted table loses the
// mark that it is attached, as a saved one does.
vi.mock("./tableEditing", () => ({
    AttachNewTableAndSetUpItsCells: vi.fn(),
    removeTableEditingMarkupFromClone: (clone: HTMLElement) =>
        clone
            .querySelectorAll(".bloom-table")
            .forEach((table) => table.removeAttribute("data-table-attached")),
}));

function setupPage(): void {
    document.body.innerHTML = `
        <div class="bloom-page" data-page-id="tables-in-text-test">
            <div class="bloom-translationGroup normal-style" id="group">
                <div class="bloom-editable normal-style bloom-content1" lang="en" id="text"><p id="first">First half and second half.</p><p id="second">Last paragraph.</p></div>
            </div>
            <div class="bloom-canvas">
                <div class="bloom-canvas-element">
                    <div class="bloom-translationGroup">
                        <div class="bloom-editable"><p id="canvasParagraph">Canvas text</p></div>
                    </div>
                </div>
            </div>
        </div>`;
}

describe("insertTableInText", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    it("splits the paragraph at a caret in the middle of it", () => {
        expect(element("first").textContent).toBe(
            "First half and second half.",
        );
        insertTableInText(element("text"), caretIn("first", 10));
        expect(childrenOfText()).toEqual([
            "P:First half ",
            "[table]",
            "P:and second half.",
            "P:Last paragraph.",
        ]);
    });

    it("gives the second half of a paragraph it splits no first-line indent, since it goes on with the first", () => {
        element("first").classList.add("special-style");
        insertTableInText(element("text"), caretIn("first", 10));
        const secondHalf = element("text").children[2];
        expect(secondHalf.textContent).toBe("and second half.");
        expect(secondHalf.classList.contains("bloom-noIndent")).toBe(true);
        expect(secondHalf.classList.contains("special-style")).toBe(true);
        expect(element("first").classList.contains("bloom-noIndent")).toBe(
            false,
        );
    });

    it("leaves an id only in the first half of a recorded sentence that the table splits", () => {
        element("first").innerHTML =
            "<span id='sentence' class='audio-sentence'>First half and second half.</span>";
        insertTableInText(element("text"), caretIn("sentence", 10));

        const halves = Array.from(
            element("text").querySelectorAll<HTMLElement>(
                "span.audio-sentence",
            ),
        );
        expect(halves.map((half) => half.textContent)).toEqual([
            "First half ",
            "and second half.",
        ]);
        expect(halves.map((half) => half.id)).toEqual(["sentence", ""]);
    });

    it("keeps the id of a recorded sentence that the table goes just before", () => {
        element("first").innerHTML =
            "<span id='one' class='audio-sentence'>First sentence. </span><span id='two' class='audio-sentence'>Second sentence.</span>";

        insertTableInText(element("text"), caretIn("two", 0));

        const sentences = Array.from(
            element("text").querySelectorAll<HTMLElement>(
                "span.audio-sentence",
            ),
        );
        expect(sentences.map((s) => `${s.id}:${s.textContent}`)).toEqual([
            "one:First sentence. ",
            "two:Second sentence.",
        ]);
        expect(childrenOfText()).toEqual([
            "P:First sentence. ",
            "[table]",
            "P:Second sentence.",
            "P:Last paragraph.",
        ]);
    });

    it("keeps the id of a recorded sentence that the table goes just after", () => {
        element("first").innerHTML =
            "<span id='one' class='audio-sentence'>First sentence.</span><span id='two' class='audio-sentence'> Second sentence.</span>";

        insertTableInText(element("text"), caretIn("one", 15));

        const sentences = Array.from(
            element("text").querySelectorAll<HTMLElement>(
                "span.audio-sentence",
            ),
        );
        expect(sentences.map((s) => `${s.id}:${s.textContent}`)).toEqual([
            "one:First sentence. ",
            "two:Second sentence.",
        ]);
        expect(childrenOfText()).toEqual([
            "P:First sentence. ",
            "[table]",
            "P:Second sentence.",
            "P:Last paragraph.",
        ]);
    });

    it("gives a recorded sentence's id to the half with its words when the other half is only a line break", () => {
        element("first").innerHTML =
            "<span id='one' class='audio-sentence'><span class='bloom-linebreak'></span>\u200CGood morning.</span>";
        // After the zero-width non-joiner that Shift+Enter puts after its line break.
        const words = element("one").lastChild as Text;
        const caret = document.createRange();
        caret.setStart(words, 1);
        caret.collapse(true);

        const table = insertTableInText(element("text"), caret);

        expect(
            table.previousElementSibling!.querySelector("span.bloom-linebreak"),
        ).not.toBeNull();
        expect(element("one").textContent).toBe("Good morning.");
        expect(table.nextElementSibling!.contains(element("one"))).toBe(true);
    });

    it.each([
        [
            "after",
            "Words.<span class='bloom-inlineImage'><img src='a.png'></span>",
        ],
        [
            "before",
            "<span class='bloom-inlineImage'><img src='a.png'></span>Words.",
        ],
    ])(
        "keeps an inline picture that is all of the paragraph %s the caret",
        (side, html) => {
            element("first").innerHTML = html;
            const words = Array.from(element("first").childNodes).find(
                (node) => node.nodeType === Node.TEXT_NODE,
            ) as Text;
            const caret = document.createRange();
            caret.setStart(words, side === "after" ? words.length : 0);
            caret.collapse(true);

            insertTableInText(element("text"), caret);

            expect(element("text").querySelectorAll("img").length).toBe(1);
            expect(childrenOfText()).toContain("[table]");
        },
    );

    it.each([
        ["<br>", "br"],
        ["<span class='bloom-linebreak'></span>", "span.bloom-linebreak"],
    ])(
        "keeps a line break (%s) that is all the split leaves of a recorded sentence",
        (lineBreak, lineBreakSelector) => {
            element("first").innerHTML =
                `<span id='one' class='audio-sentence'>First sentence.${lineBreak}</span><span id='two' class='audio-sentence'>Second.</span>`;
            const sentenceText = element("one").firstChild as Text;
            const caret = document.createRange();
            caret.setStart(sentenceText, sentenceText.length);
            caret.collapse(true);

            const table = insertTableInText(element("text"), caret);

            // The line break was after the caret, so it is in the second half, in that half's part of
            // the sentence, and not a placeholder added for an empty paragraph.
            expect(
                table.nextElementSibling!.querySelector(
                    `span.audio-sentence ${lineBreakSelector}`,
                ),
            ).not.toBeNull();
            expect(
                element("text").querySelectorAll(lineBreakSelector).length,
            ).toBe(1);
        },
    );

    it("keeps the id of a recorded sentence when the table goes in at the start of its bold text", () => {
        element("first").innerHTML =
            "<span id='one' class='audio-sentence'>First sentence. </span><span id='two' class='audio-sentence'><strong id='bold'>Bold</strong> rest.</span>";

        insertTableInText(element("text"), caretIn("bold", 0));

        const sentences = Array.from(
            element("text").querySelectorAll<HTMLElement>(
                "span.audio-sentence",
            ),
        );
        expect(sentences.map((s) => `${s.id}:${s.textContent}`)).toEqual([
            "one:First sentence. ",
            "two:Bold rest.",
        ]);
        expect(childrenOfText()).toEqual([
            "P:First sentence. ",
            "[table]",
            "P:Bold rest.",
            "P:Last paragraph.",
        ]);
    });

    it("splits a heading like a paragraph, and the second half stays a heading", () => {
        element("text").innerHTML =
            "<h2 id='heading'>Heading text</h2><p id='second'>Last paragraph.</p>";

        insertTableInText(element("text"), caretIn("heading", 7));

        expect(childrenOfText()).toEqual([
            "H2:Heading ",
            "[table]",
            "H2:text",
            "P:Last paragraph.",
        ]);
    });

    it("adds no empty paragraph between a table and a heading next to it", () => {
        element("text").innerHTML =
            "<h2 id='heading'>Heading text</h2><p id='second'>Last paragraph.</p>";

        insertTableInText(element("text"), caretIn("heading", 12));

        expect(childrenOfText()).toEqual([
            "H2:Heading text",
            "[table]",
            "P:Last paragraph.",
        ]);
    });

    it("puts the table before the paragraph for a caret at its start", () => {
        insertTableInText(element("text"), caretIn("second", 0));
        // A paragraph before the table already exists, so no empty one is added.
        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "[table]",
            "P:Last paragraph.",
        ]);
    });

    it("puts the table after the paragraph for a caret at its end, with no empty paragraph between", () => {
        insertTableInText(element("text"), caretIn("first", 27));
        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "[table]",
            "P:Last paragraph.",
        ]);
    });

    it("adds an empty paragraph after a table that ends the text, so the caret can get there", () => {
        insertTableInText(element("text"), caretIn("second", 15));
        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });

    it("adds an empty paragraph before a table that starts the text", () => {
        insertTableInText(element("text"), caretIn("first", 0));
        expect(childrenOfText()).toEqual([
            "P:",
            "[table]",
            "P:First half and second half.",
            "P:Last paragraph.",
        ]);
    });

    it("puts the table at the end of the text when there is no caret", () => {
        insertTableInText(element("text"), undefined);
        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });

    it("makes the table one unit in the text, so the browser does not edit into it", () => {
        const table = insertTableInText(element("text"), caretIn("first", 10));
        expect(table.getAttribute("contenteditable")).toBe("false");
        expect(table.classList.contains("bloom-table")).toBe(true);
    });
});

describe("getInsertTableMenuItem", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    it("is offered in the text of an ordinary text box", () => {
        expect(getInsertTableMenuItem(element("first"), () => {})?.l10nId).toBe(
            "EditTab.TableInText.InsertTable",
        );
    });

    it("is not offered in a canvas element", () => {
        expect(
            getInsertTableMenuItem(element("canvasParagraph"), () => {}),
        ).toBeUndefined();
    });

    it("is not offered in a table's cells", () => {
        const table = insertTableInText(element("text"), caretIn("first", 10));
        // The table library builds the cells; this one stands in for what it builds.
        table.innerHTML = `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"><p id="cellParagraph">Cell</p></div></div></div>`;
        expect(
            getInsertTableMenuItem(element("cellParagraph"), () => {}),
        ).toBeUndefined();
    });

    it("puts the table where the caret was when the menu opened, not where it is when chosen", () => {
        const selection = document.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(caretIn("first", 10));
        const item = getInsertTableMenuItem(element("first"), () => {});
        // Choosing a command from the menu moves the focus; the caret is no longer in the text.
        selection.removeAllRanges();
        item!.onClick!(undefined as never);
        expect(childrenOfText()).toEqual([
            "P:First half ",
            "[table]",
            "P:and second half.",
            "P:Last paragraph.",
        ]);
    });
});

// What Copy Table puts on the clipboard: the HTML of a table in a canvas element, as its live
// editing leaves it (attached, its cell's box editable, CKEditor's classes on it), with a recorded
// sentence whose id is `sentenceId`.
function copiedTableHtml(sentenceId: string): string {
    return `<div class="bloom-table" data-table-attached="1" data-column-widths="fill" data-row-heights="fill"><div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable cke_editable cke_focus" contenteditable="true" lang="en"><p><span id="${sentenceId}" class="audio-sentence" data-duration="1.5" recordingmd5="abc">Cell text</span></p></div></div></div></div>`;
}

// Put the focus in the box with id "text", with the caret `offset` characters into the paragraph
// with id `paragraphId`.
function focusTextWithCaretIn(paragraphId: string, offset: number): void {
    element("text").setAttribute("tabindex", "0");
    element("text").focus();
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(caretIn(paragraphId, offset));
    expect(document.activeElement).toBe(element("text"));
}

describe("pasteTableIntoText", () => {
    beforeEach(() => {
        setupPage();
        idsUsedOnOtherPages = [];
    });
    afterEach(() => (document.body.innerHTML = ""));

    it("puts a copied table into the text at the caret, ready to be set up again", async () => {
        focusTextWithCaretIn("first", 10);

        const pasting = pasteTableIntoText(copiedTableHtml("newSentence"));
        expect(pasting).toBeDefined();
        await pasting;

        expect(childrenOfText()).toEqual([
            "P:First half ",
            "[table]",
            "P:and second half.",
            "P:Last paragraph.",
        ]);
        const table = element("text").querySelector<HTMLElement>(
            "." + kTableInTextClass,
        )!;
        expect(table.getAttribute("contenteditable")).toBe("false");
        expect(table.hasAttribute("data-table-attached")).toBe(false);
        // The column widths and row heights it was copied with.
        expect(table.getAttribute("data-row-heights")).toBe("fill");
        const box = table.querySelector(".bloom-editable")!;
        expect(box.hasAttribute("contenteditable")).toBe(false);
        expect(box.className).toBe("bloom-editable");
        expect(box.textContent).toBe("Cell text");
        // No element of the book has this id (a table that was cut), so the sentence keeps it, and
        // its recording.
        const sentence = table.querySelector(".audio-sentence")!;
        expect(sentence.id).toBe("newSentence");
        expect(sentence.getAttribute("data-duration")).toBe("1.5");
    });

    it("gives a new id, without its recording, to a sentence whose id something on the page has", async () => {
        focusTextWithCaretIn("first", 10);
        expect(document.getElementById("second")).not.toBeNull();

        await pasteTableIntoText(copiedTableHtml("second"));

        const table = element("text").querySelector("." + kTableInTextClass)!;
        const sentence = table.querySelector(".audio-sentence")!;
        expect(sentence.id).not.toBe("");
        expect(sentence.id).not.toBe("second");
        expect(sentence.hasAttribute("data-duration")).toBe(false);
        expect(sentence.hasAttribute("recordingmd5")).toBe(false);
        expect(document.querySelectorAll("#second").length).toBe(1);
    });

    it("gives a new id, without its recording, to a sentence whose id another page of the book has", async () => {
        focusTextWithCaretIn("first", 10);
        idsUsedOnOtherPages = ["onAnotherPage"];
        expect(document.getElementById("onAnotherPage")).toBeNull(); // sanity check

        await pasteTableIntoText(copiedTableHtml("onAnotherPage"));

        const sentence = element("text").querySelector(
            `.${kTableInTextClass} .audio-sentence`,
        )!;
        expect(sentence.id).not.toBe("onAnotherPage");
        expect(sentence.id).not.toBe("");
        expect(sentence.hasAttribute("data-duration")).toBe(false);
        expect(sentence.hasAttribute("recordingmd5")).toBe(false);
    });

    it("keeps the page from being saved until the table is in", async () => {
        focusTextWithCaretIn("first", 10);
        expect(getActiveDelayIds()).toEqual([]); // sanity check

        const pasting = pasteTableIntoText(copiedTableHtml("newSentence"));
        expect(getActiveDelayIds()).toEqual(["pasteTableIntoText"]);
        expect(
            element("text").querySelector("." + kTableInTextClass),
        ).toBeNull();

        await pasting;
        expect(getActiveDelayIds()).toEqual([]);
        expect(
            element("text").querySelector("." + kTableInTextClass),
        ).not.toBeNull();
    });

    it("puts the table in place of the selected text", async () => {
        focusTextWithCaretIn("first", 10);
        const selection = document.getSelection()!;
        const range = selection.getRangeAt(0);
        range.setEnd(element("first").firstChild!, 14);
        expect(range.toString()).toBe(" and");

        await pasteTableIntoText(copiedTableHtml("newSentence"));

        expect(childrenOfText()).toEqual([
            "P:First half ",
            "[table]",
            "P:second half.",
            "P:Last paragraph.",
        ]);
    });

    it("leaves a paste that is not a table alone", () => {
        focusTextWithCaretIn("first", 10);
        expect(
            pasteTableIntoText(`<p class="bloom-table-ish">Some text</p>`),
        ).toBeUndefined();
        expect(
            pasteTableIntoText(`Before ${copiedTableHtml("newSentence")}`),
        ).toBeUndefined();
        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
        ]);
    });

    it("leaves a paste where Insert Table is not offered alone", () => {
        const canvasBox = element("canvasParagraph")
            .parentElement as HTMLElement;
        canvasBox.setAttribute("tabindex", "0");
        canvasBox.focus();
        expect(document.activeElement).toBe(canvasBox);

        expect(
            pasteTableIntoText(copiedTableHtml("newSentence")),
        ).toBeUndefined();
        expect(document.querySelector(".bloom-table")).toBeNull();
    });
});

describe("replaceContentKeepingLiveImagesAndTables", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    it("fills an empty scratch div with HTML that holds a table, as Talking Book does with CKEditor's data", () => {
        insertTableInText(element("text"), caretIn("first", 10));
        const html = element("text").innerHTML;
        const scratch = document.createElement("div");
        // Sanity check: the HTML has a table and the scratch div has none to keep.
        expect(html).toContain(kTableInTextClass);

        EditableDivUtils.replaceContentKeepingLiveImagesAndTables(
            scratch,
            html,
        );

        expect(scratch.querySelectorAll(`.${kTableInTextClass}`).length).toBe(
            1,
        );
        expect(scratch.textContent).toContain("Last paragraph.");
    });

    it("keeps the live table, with what was typed in its cells, in place of the copy in the new HTML", () => {
        const table = insertTableInText(element("text"), caretIn("first", 10));
        table.innerHTML = `<div class="bloom-cell"><p>typed in the cell</p></div>`;
        // HTML from before the cell was typed in, as CKEditor's copy of the box would be.
        const olderHtml = element("text").innerHTML.replace(
            "typed in the cell",
            "",
        );
        expect(olderHtml).not.toContain("typed in the cell");

        EditableDivUtils.replaceContentKeepingLiveImagesAndTables(
            element("text"),
            olderHtml.replace("Last paragraph.", "Last paragraph, edited."),
        );

        // The same element is back, so the table library and the cells' setup still work on it.
        expect(element("text").querySelector("." + kTableInTextClass)).toBe(
            table,
        );
        expect(table.textContent).toBe("typed in the cell");
        // And the rest of the HTML did replace the box's content.
        expect(childrenOfText()).toEqual([
            "P:First half ",
            "[table]",
            "P:and second half.",
            "P:Last paragraph, edited.",
        ]);
    });

    it("refuses HTML whose tables do not match the box's", () => {
        insertTableInText(element("text"), caretIn("first", 10));
        expect(() =>
            EditableDivUtils.replaceContentKeepingLiveImagesAndTables(
                element("text"),
                "<p>No table here</p>",
            ),
        ).toThrow();
    });
});

describe("decideTableGuard", () => {
    // The box after insertTableInText at "First half|": "First half ", [table], "and second half.",
    // Last paragraph.
    let table: HTMLElement;
    beforeEach(() => {
        setupPage();
        table = insertTableInText(element("text"), caretIn("first", 10));
        table.innerHTML = `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"><p id="cellParagraph">Cell text</p></div></div></div>`;
    });
    afterEach(() => (document.body.innerHTML = ""));

    const paragraphAfter = () => table.nextElementSibling as HTMLElement;
    const caretAt = (node: Node, offset: number) => {
        const range = document.createRange();
        range.setStart(node, offset);
        range.collapse(true);
        return range;
    };

    it("blocks Backspace at the start of the paragraph after a table", () => {
        expect(paragraphAfter().textContent).toBe("and second half.");
        expect(
            decideTableGuard(
                element("text"),
                caretAt(paragraphAfter().firstChild!, 0),
                "Backspace",
                false,
            ),
        ).toBe("block");
    });

    it("allows Backspace anywhere else in that paragraph", () => {
        expect(
            decideTableGuard(
                element("text"),
                caretAt(paragraphAfter().firstChild!, 4),
                "Backspace",
                false,
            ),
        ).toBe("allow");
    });

    it("blocks Delete at the end of the paragraph before a table", () => {
        expect(
            decideTableGuard(
                element("text"),
                caretAt(element("first").firstChild!, 10),
                "Delete",
                false,
            ),
        ).toBe("block");
    });

    it("allows Backspace at the start of a paragraph that does not follow a table", () => {
        expect(
            decideTableGuard(
                element("text"),
                caretAt(element("second").firstChild!, 0),
                "Backspace",
                false,
            ),
        ).toBe("allow");
    });

    it("deletes around the table for Backspace on a selection that takes it in, and blocks typing over it", () => {
        const range = document.createRange();
        range.setStart(element("first").firstChild!, 5);
        range.setEnd(paragraphAfter().firstChild!, 4);
        expect(
            decideTableGuard(element("text"), range, "Backspace", false),
        ).toBe("deleteAroundTables");
        expect(decideTableGuard(element("text"), range, "a", false)).toBe(
            "block",
        );
        expect(decideTableGuard(element("text"), range, "x", true)).toBe(
            "block",
        );
        // Copying does not change the text.
        expect(decideTableGuard(element("text"), range, "c", true)).toBe(
            "allow",
        );
    });

    it("blocks Shift+Insert, which pastes, over a selection that takes in the table", () => {
        const range = document.createRange();
        range.setStart(element("first").firstChild!, 5);
        range.setEnd(paragraphAfter().firstChild!, 4);
        expect(decideTableGuard(element("text"), range, "Insert", false)).toBe(
            "block",
        );
        // Ctrl+Insert copies.
        expect(decideTableGuard(element("text"), range, "Insert", true)).toBe(
            "allow",
        );
    });

    it("leaves a selection inside one cell alone", () => {
        const cellText = element("cellParagraph").firstChild!;
        const range = document.createRange();
        range.setStart(cellText, 0);
        range.setEnd(cellText, 4);
        expect(
            decideTableGuard(element("text"), range, "Backspace", false),
        ).toBe("allow");
    });
});

describe("deleteAllButTables", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    it("deletes the selected text on both sides of the table and keeps the table", () => {
        const table = insertTableInText(element("text"), caretIn("first", 10));
        const range = document.createRange();
        // From "First" through "and " in the paragraph after the table.
        range.setStart(element("first").firstChild!, 5);
        range.setEnd(table.nextElementSibling!.firstChild!, 4);

        deleteAllButTables(element("text"), range);

        expect(childrenOfText()).toEqual([
            "P:First",
            "[table]",
            "P:second half.",
            "P:Last paragraph.",
        ]);
        expect(element("text").querySelector("." + kTableInTextClass)).toBe(
            table,
        );
    });

    it("keeps a paragraph on each side of the table when everything is selected", () => {
        const table = insertTableInText(element("text"), caretIn("first", 10));
        const range = document.createRange();
        range.selectNodeContents(element("text"));

        deleteAllButTables(element("text"), range);

        expect(element("text").textContent).toBe("");
        expect(element("text").querySelector("." + kTableInTextClass)).toBe(
            table,
        );
        expect(table.previousElementSibling?.tagName).toBe("P");
        expect(table.nextElementSibling?.tagName).toBe("P");
    });
});

describe("tableInTextMayShowItsButtons", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    function tableWithACell(): HTMLElement {
        const table = insertTableInText(element("text"), caretIn("first", 10));
        table.innerHTML = `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en" contenteditable="true" id="cellBox"><p>Cell</p></div></div></div>`;
        return table;
    }

    it("hides the buttons of a table in text that is not selected", () => {
        const table = tableWithACell();
        element("text").setAttribute("tabindex", "0");
        element("text").focus();
        expect(table.contains(document.activeElement)).toBe(false);
        expect(tableInTextMayShowItsButtons(table)).toBe(false);
    });

    it("shows them while the focus is in one of its cells", () => {
        const table = tableWithACell();
        element("cellBox").focus();
        expect(document.activeElement).toBe(element("cellBox"));
        expect(tableInTextMayShowItsButtons(table)).toBe(true);
    });

    it("hides them once the focus has left, even with a cell still marked selected", () => {
        const table = tableWithACell();
        // The library leaves this mark on a cell after the focus has moved elsewhere.
        table.querySelector(".bloom-cell")!.classList.add("cell--selected");
        element("text").setAttribute("tabindex", "0");
        element("text").focus();
        expect(tableInTextMayShowItsButtons(table)).toBe(false);
    });

    it("leaves every other table to the library", () => {
        const otherTable = document.createElement("div");
        otherTable.className = "bloom-table";
        document.body.appendChild(otherTable);
        expect(tableInTextMayShowItsButtons(otherTable)).toBe(true);
    });
});

describe("selectionTouchesTableInText", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    const select = (
        start: Node,
        startOffset: number,
        end: Node,
        endOffset: number,
    ) => {
        const range = document.createRange();
        range.setStart(start, startOffset);
        range.setEnd(end, endOffset);
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);
    };

    it("is true for a selection from above a table to below it, and false inside a cell or in plain text", () => {
        const table = insertTableInText(element("text"), caretIn("first", 10));
        table.innerHTML = `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"><p id="cellParagraph">Cell text</p></div></div></div>`;
        const cellText = element("cellParagraph").firstChild!;
        const lastText = element("second").firstChild!;

        select(element("first").firstChild!, 2, lastText, 2);
        expect(selectionTouchesTableInText()).toBe(true);
        select(cellText, 0, cellText, 4);
        expect(selectionTouchesTableInText()).toBe(false);
        select(lastText, 0, lastText, 4);
        expect(selectionTouchesTableInText()).toBe(false);
    });
});

// A saved page has no empty paragraph below a table that ends a box's text, and opening the page
// puts it back, so that the author can type below the table.
describe("the empty paragraph below a table that ends the text", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    function insertTableAtEnd(): HTMLElement {
        const last = element("second").firstChild as Text;
        const caret = document.createRange();
        caret.setStart(last, last.length);
        caret.collapse(true);
        return insertTableInText(element("text"), caret);
    }

    it("is removed from the page that is saved, and only that paragraph", () => {
        insertTableAtEnd();
        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
        ]);
    });

    it("is kept when something has been typed in it", () => {
        const table = insertTableAtEnd();
        table.nextElementSibling!.textContent = "Typed below.";

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:Typed below.",
        ]);
    });

    it("is kept when the author has given it a class, such as Do Not Indent", () => {
        const table = insertTableAtEnd();
        table.nextElementSibling!.classList.add("bloom-noIndent");

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });

    it("is removed when it is the emptied second half of a paragraph that the table split", () => {
        const last = element("second").firstChild as Text;
        const caret = document.createRange();
        caret.setStart(last, 4);
        caret.collapse(true);
        const table = insertTableInText(element("text"), caret);
        const below = table.nextElementSibling as HTMLElement;
        expect(below.classList.length).toBeGreaterThan(0); // sanity check: the split marked it
        below.innerHTML = "<br>";

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            // The split moves the space between the halves to the end of the first.
            "P:Last ",
            "[table]",
        ]);
    });

    it("is kept when it holds a Shift+Enter line break", () => {
        const table = insertTableAtEnd();
        table.nextElementSibling!.innerHTML =
            '<span class="bloom-linebreak"></span><br>';

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });

    it("is kept when a heading follows it, since the text does not end there", () => {
        const table = insertTableAtEnd();
        const heading = document.createElement("h2");
        heading.textContent = "Heading";
        table.nextElementSibling!.after(heading);

        removeUnusedParagraphsBelowTables(document.body);

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
            "H2:Heading",
        ]);
    });

    it("is put back when the page is set up", () => {
        insertTableAtEnd();
        removeUnusedParagraphsBelowTables(document.body);
        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
        ]);

        setupTablesInText(document.body);

        expect(childrenOfText()).toEqual([
            "P:First half and second half.",
            "P:Last paragraph.",
            "[table]",
            "P:",
        ]);
    });
});

describe("insertTableInText and undo", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    it("has the box's editor save its content before and after, so the insert is one step to undo", () => {
        // What the box held each time its editor was asked to save it.
        const saved: string[] = [];
        (
            element("text") as unknown as {
                bloomCkEditor: { fire: (name: string) => void };
            }
        ).bloomCkEditor = {
            fire: (name: string) => {
                if (name === "saveSnapshot")
                    saved.push(childrenOfText().join("|"));
            },
        };

        insertTableInText(element("text"), caretIn("first", 10));

        expect(saved).toEqual([
            "P:First half and second half.|P:Last paragraph.",
            "P:First half |[table]|P:and second half.|P:Last paragraph.",
        ]);
    });
});

describe("pasteTableIntoText and undo", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    it("has the box's editor save its content only before and after, so a paste over selected text is one step to undo", async () => {
        const saved: string[] = [];
        (
            element("text") as unknown as {
                bloomCkEditor: { fire: (name: string) => void };
            }
        ).bloomCkEditor = {
            fire: (name: string) => {
                if (name === "saveSnapshot")
                    saved.push(childrenOfText().join("|"));
            },
        };
        focusTextWithCaretIn("first", 10);
        const selection = document.getSelection()!;
        const range = selection.getRangeAt(0);
        range.setEnd(element("first").firstChild!, 14); // " and"
        expect(selection.toString()).toBe(" and"); // sanity check

        await pasteTableIntoText(copiedTableHtml("newSentence"));

        // No snapshot of the text with " and" deleted and no table yet.
        expect(new Set(saved)).toEqual(
            new Set([
                "P:First half and second half.|P:Last paragraph.",
                "P:First half |[table]|P:second half.|P:Last paragraph.",
            ]),
        );
    });
});

describe("keys, pastes and the format button in a cell of a table in text", () => {
    let table: HTMLElement;
    beforeEach(() => {
        setupPage();
        table = insertTableInText(element("text"), caretIn("first", 10));
        // Stands in for what the table library builds.
        table.innerHTML = `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en" contenteditable="true" id="cellBox"><p id="cellText">Cell text</p></div></div></div>`;
    });
    afterEach(() => (document.body.innerHTML = ""));

    it("pressing the mouse on the cell's format button keeps the focus in the cell, and pressing it on the cell's text does not", () => {
        // Where StyleEditor puts the format button: after the box, in its translation group.
        const formatButton = document.createElement("div");
        formatButton.id = "formatButton";
        formatButton.innerHTML = "<img>";
        element("cellBox").after(formatButton);
        const press = (target: Element) => {
            const event = new MouseEvent("mousedown", {
                bubbles: true,
                cancelable: true,
            });
            target.dispatchEvent(event);
            return event;
        };

        expect(press(formatButton.querySelector("img")!).defaultPrevented).toBe(
            true,
        );
        expect(press(element("cellText")).defaultPrevented).toBe(false);
    });

    it("Ctrl+A selects the cell's text, and does not reach the box around the table", () => {
        let reachedOuterBox = false;
        element("text").addEventListener(
            "keydown",
            () => (reachedOuterBox = true),
        );
        const caret = document.createRange();
        caret.setStart(element("cellText").firstChild!, 2);
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(caret);
        expect(document.getSelection()!.toString()).toBe(""); // sanity check

        const event = new KeyboardEvent("keydown", {
            key: "a",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
        });
        element("cellText").dispatchEvent(event);

        expect(document.getSelection()!.toString()).toBe("Cell text");
        expect(event.defaultPrevented).toBe(true);
        expect(reachedOuterBox).toBe(false);
    });

    it("a paste puts in only the clipboard's text, a paragraph for each line", () => {
        const commands: string[] = [];
        const realExecCommand = document.execCommand;
        onTestFinished(() => {
            document.execCommand = realExecCommand;
        });
        document.execCommand = ((
            name: string,
            _ui?: boolean,
            value?: string,
        ) => {
            commands.push(value === undefined ? name : `${name}:${value}`);
            return true;
        }) as typeof document.execCommand;
        const html = `<p>abov</p><div class="bloom-table bloom-tableInText"><p id="x">Bird</p></div>`;
        const event = new Event("paste", {
            bubbles: true,
            cancelable: true,
        }) as ClipboardEvent;
        Object.defineProperty(event, "clipboardData", {
            value: {
                getData: (type: string) =>
                    type === "text/html" ? html : "abov\n\nBird\n\ntyped in\n",
            },
        });

        element("cellText").dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(commands).toEqual([
            "insertText:abov",
            "insertParagraph",
            "insertText:Bird",
            "insertParagraph",
            "insertText:typed in",
        ]);
    });
});

describe("setUpCopiedTablesInText", () => {
    beforeEach(setupPage);
    afterEach(() => (document.body.innerHTML = ""));

    it("sets up a table that a paste put in the text, without the ids the page already has", () => {
        // A copy of the table at "First half|", pasted after "Last paragraph." with its HTML.
        const original = insertTableInText(
            element("text"),
            caretIn("first", 10),
        );
        original.innerHTML = `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" contenteditable="true" lang="en"><p><span id="recorded" class="audio-sentence">Bird</span></p></div></div></div>`;
        vi.mocked(AttachNewTableAndSetUpItsCells).mockClear();
        element("text").insertAdjacentHTML(
            "beforeend",
            `<div class="bloom-table bloom-tableInText" contenteditable="false" data-table-attached="1">${original.innerHTML.replace("Bird", "Bird copy").replace("<p>", "<p><span id='onlyHere' class='audio-sentence'>New</span>")}</div>`,
        );
        const pasted = element("text").lastElementChild as HTMLElement;
        expect(element("text").querySelectorAll("#recorded").length).toBe(2); // sanity check

        setUpCopiedTablesInText(element("text"));

        expect(pasted.hasAttribute("data-table-attached")).toBe(false);
        expect(
            pasted
                .querySelector(".bloom-editable")!
                .hasAttribute("contenteditable"),
        ).toBe(false);
        expect(element("text").querySelectorAll("#recorded").length).toBe(1);
        expect(original.querySelector("#recorded")).not.toBeNull();
        expect(pasted.querySelector("#onlyHere")).not.toBeNull();
        expect(pasted.nextElementSibling?.tagName).toBe("P");
        // Only the pasted table: the one already set up is left alone.
        expect(vi.mocked(AttachNewTableAndSetUpItsCells).mock.calls).toEqual([
            [pasted],
        ]);
    });
});

describe("removeTableEditingFromSnapshotHtml", () => {
    it("gives the same HTML for a box whose table differs only in editing state", () => {
        const cell = (classes: string, style: string, text: string) =>
            `<div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable${classes}" lang="en"${style}><p>${text}</p></div></div></div>`;
        const plain = `<p>Above</p><div class="bloom-table bloom-tableInText" contenteditable="false">${cell("", "", "Bird")}${cell("", "", "")}</div><p>Below</p>`;
        const whileEditing = `<p>Above</p><div class="bloom-table bloom-tableInText" contenteditable="false" data-table-attached="1">${cell(" overflow", ' style="--bloom-scroll-top: 3px;"', "Bird")}${cell("", ' style=""', "\u200B")}</div><p>Below</p>`;
        expect(whileEditing).not.toBe(plain); // sanity check

        expect(removeTableEditingFromSnapshotHtml(whileEditing)).toBe(
            removeTableEditingFromSnapshotHtml(plain),
        );
    });

    it("keeps the zero-width spaces between words in a cell", () => {
        // Khmer text, for one, has them between its words.
        const html = `<p>Above</p><div class="bloom-table bloom-tableInText"><div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="km"><p>one\u200Btwo</p></div></div></div></div>`;

        expect(removeTableEditingFromSnapshotHtml(html)).toContain(
            "one\u200Btwo",
        );
    });

    it("leaves the text outside the tables alone", () => {
        const html = `<p class="overflow" style="">Above\u200B</p><div class="bloom-table bloom-tableInText"></div>`;

        expect(removeTableEditingFromSnapshotHtml(html)).toBe(html);
    });
});
