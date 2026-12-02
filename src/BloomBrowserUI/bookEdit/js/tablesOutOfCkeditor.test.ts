import { afterEach, describe, expect, it } from "vitest";
import {
    htmlWithTablePlaceholders,
    keepTablesOutOfCkeditor,
} from "./tablesOutOfCkeditor";
import {
    caretIn,
    childrenOfText,
    element,
    select,
} from "./tablesInTextTestUtils";

type Listener = (evt: { data?: unknown }) => void;

/**
 * Just enough of a box's CKEditor for its undo snapshots: getSnapshot and loadSnapshot events whose
 * listeners run in priority order (lowest first, 10 by default), with the editable's own listeners,
 * which read the box's HTML for a snapshot and write a snapshot's HTML into the box.
 */
class FakeEditor {
    private listeners: {
        eventName: string;
        listener: Listener;
        priority: number;
    }[] = [];

    constructor(box: HTMLElement) {
        this.on("getSnapshot", (evt) => (evt.data = box.innerHTML));
        this.on("loadSnapshot", (evt) => (box.innerHTML = evt.data as string));
    }

    public on(
        eventName: string,
        listener: Listener,
        _scope?: unknown,
        _listenerData?: unknown,
        priority = 10,
    ): void {
        this.listeners.push({ eventName, listener, priority });
    }

    public fire(eventName: string, data?: unknown): unknown {
        const evt = { data };
        this.listeners
            .filter((l) => l.eventName === eventName)
            .sort((a, b) => a.priority - b.priority)
            .forEach((l) => l.listener(evt));
        return evt.data;
    }

    public getSelection(): unknown {
        return "the editor's selection";
    }

    /**
     * Make an undo image as CKEditor's undo plugin does: the snapshot, and the selection that the
     * editor gives it, between beforeUndoImage and afterUndoImage.
     */
    public makeUndoImage(): { contents: string; selection: unknown } {
        this.fire("beforeUndoImage");
        const image = {
            contents: this.getSnapshot(),
            selection: this.getSelection(),
        };
        this.fire("afterUndoImage");
        return image;
    }

    public getSnapshot(): string {
        return this.fire("getSnapshot") as string;
    }

    public loadSnapshot(snapshot: string): void {
        this.fire("loadSnapshot", snapshot);
    }
}

function makeBoxWithTable(): { box: HTMLElement; table: HTMLElement } {
    document.body.innerHTML = `<div class="bloom-editable" id="box"><p>Above</p><div class="bloom-table bloom-tableInText" contenteditable="false"><div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"><p id="cellText">Bird</p></div></div></div></div><p id="below">Below</p></div>`;
    const box = element("box");
    return {
        box,
        table: box.querySelector<HTMLElement>(".bloom-tableInText")!,
    };
}

describe("keepTablesOutOfCkeditor", () => {
    afterEach(() => (document.body.innerHTML = ""));

    it("gives the editor's snapshots a placeholder for each table, so that what changes in a table does not change them", () => {
        const { box, table } = makeBoxWithTable();
        const editor = new FakeEditor(box);
        keepTablesOutOfCkeditor(editor, box);
        const before = editor.getSnapshot();

        document.getElementById("cellText")!.textContent = "Bird typed";
        table.setAttribute("data-table-attached", "1");
        table.querySelector(".bloom-editable")!.classList.add("overflow");
        const after = editor.getSnapshot();

        expect(before).not.toContain("Bird");
        expect(before).toContain("<p>Above</p>");
        expect(before).toContain('<p id="below">Below</p>');
        expect(after).toBe(before);
    });

    it("leaves the snapshots of a box without a table as the editor makes them", () => {
        document.body.innerHTML = `<div class="bloom-editable" id="box"><p>Only text</p></div>`;
        const box = document.getElementById("box")!;
        const editor = new FakeEditor(box);
        keepTablesOutOfCkeditor(editor, box);

        expect(editor.getSnapshot()).toBe("<p>Only text</p>");
    });

    it("puts the live table back where the snapshot had it, as it is now, when Undo puts back a snapshot", () => {
        const { box, table } = makeBoxWithTable();
        const editor = new FakeEditor(box);
        keepTablesOutOfCkeditor(editor, box);
        const snapshot = editor.getSnapshot();
        // Drag the table below the last paragraph, and type in a cell and in the text.
        box.appendChild(table);
        document.getElementById("cellText")!.textContent = "Bird typed";
        document.getElementById("below")!.textContent = "Below typed";
        expect(childrenOfText(box)).toEqual([
            "P:Above",
            "P:Below typed",
            "[table]",
        ]); // sanity check

        editor.loadSnapshot(snapshot);

        expect(childrenOfText(box)).toEqual(["P:Above", "[table]", "P:Below"]);
        expect(box.querySelector(".bloom-tableInText")).toBe(table);
        expect(table.textContent).toBe("Bird typed");
    });

    it("puts back a table that has left the box since the snapshot, and passes the tables it put back on", () => {
        const { box, table } = makeBoxWithTable();
        const editor = new FakeEditor(box);
        const putBack: HTMLElement[][] = [];
        keepTablesOutOfCkeditor(editor, box, (tables) => putBack.push(tables));
        const snapshot = editor.getSnapshot();
        table.remove();

        editor.loadSnapshot(snapshot);

        expect(childrenOfText(box)).toEqual(["P:Above", "[table]", "P:Below"]);
        expect(box.querySelector(".bloom-tableInText")).toBe(table);
        expect(putBack).toEqual([[table]]);
    });
});

describe("keepTablesOutOfCkeditor and the selection in undo images", () => {
    afterEach(() => (document.body.innerHTML = ""));

    it("gives an undo image taken while the selection is in a table no selection", () => {
        const { box } = makeBoxWithTable();
        const editor = new FakeEditor(box);
        keepTablesOutOfCkeditor(editor, box);
        select(caretIn("cellText", 4));

        expect(editor.makeUndoImage().selection).toBeNull();
        // Only while the image is made.
        expect(editor.getSelection()).toBe("the editor's selection");
    });

    it("gives an undo image taken while the selection is in the box's own text the editor's selection", () => {
        const { box } = makeBoxWithTable();
        const editor = new FakeEditor(box);
        keepTablesOutOfCkeditor(editor, box);
        select(caretIn("below", 2));

        expect(editor.makeUndoImage().selection).toBe("the editor's selection");
    });
});

describe("htmlWithTablePlaceholders", () => {
    afterEach(() => (document.body.innerHTML = ""));

    it("gives the box's HTML as innerHTML does, except for the placeholder in place of a table", () => {
        const { box, table } = makeBoxWithTable();
        box.insertBefore(
            document.createTextNode("a < b & c > d"),
            box.firstChild,
        );
        box.appendChild(document.createComment(" a comment "));
        box.insertAdjacentHTML(
            "beforeend",
            `<p class="x" style="color: red;">One&nbsp;&amp;<b>two</b></p>`,
        );

        const html = htmlWithTablePlaceholders(box);

        expect(html).not.toContain("Bird");
        expect(
            html.replace(
                /<div data-bloom-table-placeholder="\d+"><\/div>/,
                table.outerHTML,
            ),
        ).toBe(box.innerHTML);
    });

    // The toolbox frame reads the boxes of the page frame, whose elements are not instances of the
    // toolbox's own HTMLElement.
    it("writes out the box's paragraphs with their text when the box is in another frame's document", () => {
        const iframe = document.createElement("iframe");
        document.body.appendChild(iframe);
        const pageDoc = iframe.contentDocument!;
        pageDoc.body.innerHTML =
            '<div class="bloom-editable" id="box"><p>Above</p>' +
            '<div class="bloom-table bloom-tableInText" contenteditable="false"><div class="bloom-cell"><p>Bird</p></div></div>' +
            "<p>Below</p></div>";
        const box = pageDoc.getElementById("box")!;
        // Sanity check: this box's paragraphs belong to another frame.
        expect(box.firstChild instanceof HTMLElement).toBe(false);

        const html = htmlWithTablePlaceholders(box);

        expect(html).toMatch(
            /^<p>Above<\/p><div data-bloom-table-placeholder="\d+"><\/div><p>Below<\/p>$/,
        );
    });
});
