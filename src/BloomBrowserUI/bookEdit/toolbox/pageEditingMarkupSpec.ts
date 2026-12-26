import { describe, it, expect } from "vitest";
import {
    cleanUpNbsps,
    editableMightBeRewritten,
    removeCommentsFromEditableHtml,
} from "./pageEditingMarkup";
import {
    kInlineImageClass,
    kInlineImageIdAttr,
} from "../js/inlineImageConstants";

describe("pageEditingMarkup tests", () => {
    // This gate decides whether we take a ckeditor bookmark, which splits the text node the
    // user is typing in. Saying "no" when one of the clean-ups would in fact rewrite the box
    // would lose the user's insertion point, so it must catch everything they act on.
    it("editableMightBeRewritten says no for ordinary text", () => {
        const div = document.createElement("div");
        div.innerHTML = "<p>overflow</p><p>plain text, nothing to clean up</p>";

        expect(editableMightBeRewritten(div)).toBe(false);
    });

    it("editableMightBeRewritten says yes for anything the clean-ups act on", () => {
        const withComment = document.createElement("div");
        withComment.innerHTML = "<p>text</p>";
        withComment.firstChild!.appendChild(document.createComment("x"));
        // sanity check: this is the case removeCommentsFromEditableHtml rewrites
        expect(withComment.innerHTML).toContain("<!--");
        expect(editableMightBeRewritten(withComment)).toBe(true);

        const withNbsp = document.createElement("div");
        withNbsp.innerHTML = "<p>a&nbsp;b</p>";
        // sanity check: the nbsp really did survive into the html cleanUpNbsps scans
        expect(withNbsp.innerHTML).toContain("&nbsp;");
        expect(editableMightBeRewritten(withNbsp)).toBe(true);
    });

    it("removeCommentsFromEditableHtml removes comments correctly including ones with new lines", () => {
        const p = document.createElement("p");
        const span1 = document.createElement("span");
        span1.appendChild(document.createTextNode("text"));
        p.appendChild(span1);
        p.appendChild(document.createComment("comment"));
        const span2 = document.createElement("span");
        span2.appendChild(document.createComment("another \r\ncomment"));
        span2.appendChild(document.createTextNode("more "));
        span2.appendChild(document.createComment(""));
        span2.appendChild(document.createTextNode("text"));
        p.appendChild(span2);

        // validate our setup
        expect(p.innerHTML).toBe(
            "<span>text</span><!--comment--><span><!--another \r\ncomment-->more <!---->text</span>",
        );

        removeCommentsFromEditableHtml(p);
        expect(p.innerHTML).toBe("<span>text</span><span>more text</span>");
    });

    function runNbspTest(input: string, expectedOutput: string | null = null) {
        if (expectedOutput === null) expectedOutput = input;

        const div = document.createElement("div");
        div.innerHTML = `<p>${input}</p>`;
        cleanUpNbsps(div);
        expect(div.innerHTML).toBe(`<p>${expectedOutput}</p>`);
    }

    it("cleanUpNbsps does not modify when no errant nbsp", () => {
        runNbspTest("text and more"); //vanilla

        runNbspTest("&nbsp;A b"); //leading
        runNbspTest("A b&nbsp;"); //trailing
        runNbspTest("A b &nbsp;C"); //space before
        runNbspTest("A b&nbsp; C"); //space after
        runNbspTest("A b &nbsp; "); //between spaces
        runNbspTest("A b &nbsp;&nbsp; C"); //2 nbsp between spaces

        runNbspTest("<span>A&nbsp; b</span>"); //in span

        // Real, complex talking book scenario; bookmark ok
        runNbspTest(
            '<span class="bloom-ui-current-audio-marker bloom-ui"></span><span id="i98d2ec63-7472-4f10-964a-e6ed9c7daf45" class="audio-sentence ui-audioCurrent" recordingmd5="undefined">A.</span> <span id="i686c601d-f814-4fdd-9a90-280e2d426437" class="audio-sentence" recordingmd5="undefined">B. dd <span id="cke_bm_49C" style="display: none;">&nbsp;</span><strong>C</strong></span>',
        );

        //hidden span in middle, keep preceding nbsp
        runNbspTest(
            'A&nbsp;<span data-cke-bookmark="1" id="cke_bm_67C" style="display: none;">&nbsp;</span> B',
        );
        //hidden span at beginning, keep following nbsp
        runNbspTest(
            '<span data-cke-bookmark="1" id="cke_bm_68C" style="display: none;">&nbsp;</span>&nbsp;A',
        );
        //hidden span at end, after ending nbsp; keep ending nbsp
        runNbspTest(
            'A&nbsp;<span data-cke-bookmark="1" id="cke_bm_68D" style="display: none;">&nbsp;</span>',
        );
    });

    it("cleanUpNbsps keeps nbsp for French scenarios", () => {
        runNbspTest("Comment vas-tu&nbsp;?");
        runNbspTest("Salut Jeanne&nbsp;!");
        runNbspTest("«&nbsp;Ah, salut Pierre.&nbsp;»");
        runNbspTest("—&nbsp;Ah, salut Pierre.");
        runNbspTest("Il a dit&nbsp;: «&nbsp;Hi.&nbsp;»");
        runNbspTest("Go&nbsp;; do likewise.");
    });

    it("cleanUpNbsps replaces nbsp when not next to a regular space", () => {
        // nbsp surrounded by non-space characters
        runNbspTest("A&nbsp;B", "A B");
        runNbspTest("<span>A&nbsp;B</span>", "<span>A B</span>");

        // 2 nbsp together; could remove either one, but this mimics typing
        runNbspTest("A b&nbsp;&nbsp;C", "A b &nbsp;C");

        // 2 nbsp together at the end
        runNbspTest("A b&nbsp;&nbsp;", "A b &nbsp;");

        // 3 nbsp together; could remove 1st or 2nd, but this mimics typing
        runNbspTest("A b&nbsp;&nbsp;&nbsp;", "A b &nbsp;&nbsp;");

        // 3 nbsp together after a space, at the end
        runNbspTest("A b &nbsp;&nbsp;&nbsp;", "A b &nbsp; &nbsp;");

        // 3 nbsp together before a space
        // We don't think this scenario will happen in production.
        runNbspTest("A b&nbsp;&nbsp;&nbsp; ", "A b &nbsp;&nbsp; ");

        // Verifying non-French punctuation does not trigger nbsp retention
        runNbspTest("“&nbsp;Hi Jean!&nbsp;”", "“ Hi Jean! ”");
        runNbspTest("¿&nbsp;Huh?", "¿ Huh?");
        runNbspTest("Uh&nbsp;, yeah&nbsp;.", "Uh , yeah .");

        // bookmark doesn't cause problem
        runNbspTest(
            'A<span data-cke-bookmark="1" id="cke_bm_70E" style="display: none;">&nbsp;</span>&nbsp;B',
            'A<span data-cke-bookmark="1" id="cke_bm_70E" style="display: none;">&nbsp;</span> B',
        );

        // Real, complex talking book scenario; bookmark doesn't cause problem
        runNbspTest(
            '<span class="bloom-ui-current-audio-marker bloom-ui"></span><span id="i98d2ec63-7472-4f10-964a-e6ed9c7daf45" class="audio-sentence ui-audioCurrent" recordingmd5="undefined">A.</span> <span id="i686c601d-f814-4fdd-9a90-280e2d426437" class="audio-sentence" recordingmd5="undefined">B. dd&nbsp;<span id="cke_bm_49C" style="display: none;">&nbsp;</span><strong>C</strong></span>',
            '<span class="bloom-ui-current-audio-marker bloom-ui"></span><span id="i98d2ec63-7472-4f10-964a-e6ed9c7daf45" class="audio-sentence ui-audioCurrent" recordingmd5="undefined">A.</span> <span id="i686c601d-f814-4fdd-9a90-280e2d426437" class="audio-sentence" recordingmd5="undefined">B. dd <span id="cke_bm_49C" style="display: none;">&nbsp;</span><strong>C</strong></span>',
        );
    });

    it("cleanUpNbsps doesn't crash, makes no change in pathological case", () => {
        // In theory, someone could do something really nasty... put a nbsp inside an attribute.
        runNbspTest('<span data-attr="&nbsp;yuck!">A B</span>');
        runNbspTest('<span data-attr="&nbsp;yuck!">A&nbsp; B</span>');
        runNbspTest(
            '<span data-attr="&nbsp;yuck!">A&nbsp; <span id="cke_bm_99F" style="display: none;">&nbsp;</span>B</span>',
        );

        // Ideally, we would remove the nbsp here, but in this corner case, the most
        // important thing is to do no harm.
        runNbspTest('<span data-attr="&nbsp;yuck!">A&nbsp;B</span>');
    });

    // runNbspTest only compares serialized html, which cannot tell "we left the DOM alone" apart
    // from "we rebuilt it into something that serializes the same". These two check the actual
    // nodes, because rebuilding matters: the reader tools' violation highlights and the Talking
    // Book tool's audio highlights are live Ranges, and replacing a text node collapses any Range
    // pointing into it. See the note where handlePageEditing() calls cleanUpNbsps.
    it("cleanUpNbsps keeps the same text node when there is nothing to convert", () => {
        const div = document.createElement("div");
        div.innerHTML = "<p>A b&nbsp;</p>"; // trailing nbsp, so nothing to convert
        const textNodeBefore = div.querySelector("p")!.firstChild;
        // Sanity check the setup: we mean to be watching a text node.
        expect(textNodeBefore?.nodeType).toBe(Node.TEXT_NODE);

        cleanUpNbsps(div);

        expect(div.innerHTML).toBe("<p>A b&nbsp;</p>");
        expect(div.querySelector("p")!.firstChild).toBe(textNodeBefore);
    });

    it("cleanUpNbsps keeps the live table in the box's text when it rebuilds the content", () => {
        const div = document.createElement("div");
        div.innerHTML =
            "<p>A&nbsp;b c</p><div class='bloom-table bloom-tableInText'><p>cell</p></div><p>After</p>";
        const liveTable = div.querySelector(".bloom-tableInText");
        // Sanity check the setup: there is an nbsp to convert, so the box is rebuilt.
        expect(div.querySelector("p")!.textContent).toBe("A b c");

        cleanUpNbsps(div);

        expect(div.querySelector("p")!.textContent).toBe("A b c");
        expect(div.querySelector(".bloom-tableInText")).toBe(liveTable);
    });

    it("cleanUpNbsps leaves the box alone when the only nbsp to convert is in a table's cell", () => {
        const div = document.createElement("div");
        div.innerHTML =
            "<p>Before</p><div class='bloom-table bloom-tableInText'><p>A&nbsp;b c</p></div><p>After</p>";
        const textNodeBefore = div.querySelector("p")!.firstChild;
        // Sanity check: the cell holds an nbsp that would be converted anywhere else.
        expect(div.innerHTML).toContain("A&nbsp;b c");

        cleanUpNbsps(div);

        expect(div.querySelector("p")!.firstChild).toBe(textNodeBefore);
        expect(div.innerHTML).toContain("A&nbsp;b c");
    });

    it("removeCommentsFromEditableHtml keeps the live table in the box's text", () => {
        const div = document.createElement("div");
        div.innerHTML =
            "<p>Before<!-- a comment --></p><div class='bloom-table bloom-tableInText'><p>cell</p></div>";
        const liveTable = div.querySelector(".bloom-tableInText");

        removeCommentsFromEditableHtml(div);

        expect(div.innerHTML).not.toContain("<!--");
        expect(div.querySelector(".bloom-tableInText")).toBe(liveTable);
    });

    // Neither clean-up changes what a table in the box's text holds, so what is in its cells must
    // not make every pass bookmark or rewrite the box.
    it("editableMightBeRewritten says no when the only comment and nbsp are in a table's cell", () => {
        const div = document.createElement("div");
        div.innerHTML =
            "<p>Before</p><div class='bloom-table bloom-tableInText'><p>A&nbsp;b<!-- a comment --></p></div><p>After</p>";
        // Sanity check: the box's HTML does hold both, inside the table.
        expect(div.innerHTML).toContain("&nbsp;");
        expect(div.innerHTML).toContain("<!--");

        expect(
            editableMightBeRewritten(div),
            "A comment or an nbsp in a cell should not count: the clean-ups leave the table alone.",
        ).toBe(false);
    });

    it("removeCommentsFromEditableHtml leaves the box alone when the only comment is in a table's cell", () => {
        const div = document.createElement("div");
        div.innerHTML =
            "<p>Before</p><div class='bloom-table bloom-tableInText'><p>cell<!-- a comment --></p></div>";
        const textNodeBefore = div.querySelector("p")!.firstChild;
        // Sanity check: we mean to be watching the text node of the box's own paragraph.
        expect(textNodeBefore?.nodeType).toBe(Node.TEXT_NODE);

        removeCommentsFromEditableHtml(div);

        expect(
            div.querySelector("p")!.firstChild,
            "The box was rewritten, for a comment that the rewrite could not take out of the table.",
        ).toBe(textNodeBefore);
        expect(div.innerHTML).toContain("<!-- a comment -->");
    });

    // The clean-ups run in the toolbox frame on the boxes of the page frame, whose elements are
    // not instances of the toolbox's own HTMLElement.
    describe("on a box with a table, in another frame's document", () => {
        function makeBoxInOtherFrame(ownText: string): HTMLElement {
            const iframe = document.createElement("iframe");
            document.body.appendChild(iframe);
            const pageDoc = iframe.contentDocument!;
            pageDoc.body.innerHTML =
                `<div class="bloom-editable" id="box"><p>${ownText}</p>` +
                "<div class='bloom-table bloom-tableInText'><p>cell</p></div><p>After</p></div>";
            const box = pageDoc.getElementById("box")!;
            // Sanity check: this box's paragraphs belong to another frame.
            expect(box.firstChild instanceof HTMLElement).toBe(false);
            return box;
        }

        it("editableMightBeRewritten still sees an nbsp in the box's own text", () => {
            const box = makeBoxInOtherFrame("A&nbsp;b");

            expect(editableMightBeRewritten(box)).toBe(true);
        });

        it("removeCommentsFromEditableHtml keeps the box's text and its live table", () => {
            const box = makeBoxInOtherFrame("Before<!-- a comment -->");
            const liveTable = box.querySelector(".bloom-tableInText");

            removeCommentsFromEditableHtml(box);

            expect(box.innerHTML).toBe(
                '<p>Before</p><div class="bloom-table bloom-tableInText"><p>cell</p></div><p>After</p>',
            );
            expect(box.querySelector(".bloom-tableInText")).toBe(liveTable);
        });
    });

    // An inline image's menus, toolbar and handles hold the live wrapper, so a rewrite of the box
    // must leave that wrapper on the page rather than a copy of it.
    describe("in a box with an inline image", () => {
        function makeBoxWithInlineImage(paragraphHtml: string): HTMLElement {
            const div = document.createElement("div");
            div.innerHTML =
                `<div class="${kInlineImageClass}" contenteditable="false" ${kInlineImageIdAttr}="pic1"><img src="flower.png"></div>` +
                paragraphHtml;
            return div;
        }

        it("cleanUpNbsps keeps the live inline image when it rebuilds the content", () => {
            const div = makeBoxWithInlineImage("<p>A&nbsp;b c</p>");
            const liveWrapper = div.querySelector(`.${kInlineImageClass}`);
            const textNodeBefore = div.querySelector("p")!.firstChild;

            cleanUpNbsps(div);

            expect(
                div.querySelector("p")!.firstChild,
                "The nbsp should have been converted, which rebuilds the box, or this tests nothing.",
            ).not.toBe(textNodeBefore);
            expect(div.querySelector("p")!.textContent).toBe("A b c");
            expect(
                div.querySelector(`.${kInlineImageClass}`),
                "The rebuilt box should hold the live inline image, not a copy.",
            ).toBe(liveWrapper);
        });

        it("removeCommentsFromEditableHtml keeps the live inline image", () => {
            const div = makeBoxWithInlineImage(
                "<p>Before<!-- a comment --></p>",
            );
            const liveWrapper = div.querySelector(`.${kInlineImageClass}`);
            // Sanity check: there is a comment to remove, so the box is rebuilt.
            expect(div.innerHTML).toContain("<!--");

            removeCommentsFromEditableHtml(div);

            expect(div.innerHTML).not.toContain("<!--");
            expect(
                div.querySelector(`.${kInlineImageClass}`),
                "The rebuilt box should hold the live inline image, not a copy.",
            ).toBe(liveWrapper);
        });
    });

    it("cleanUpNbsps does rebuild the content when there is something to convert", () => {
        const div = document.createElement("div");
        div.innerHTML = "<p>A&nbsp;b c</p>";
        const textNodeBefore = div.querySelector("p")!.firstChild;
        // Sanity check the setup: this nbsp is one we expect to be converted.
        expect(textNodeBefore?.textContent).toBe("A\u00A0b c");

        cleanUpNbsps(div);

        expect(div.innerHTML).toBe("<p>A b c</p>");
        expect(div.querySelector("p")!.firstChild).not.toBe(textNodeBefore);
    });

    // Make div look like a box whose ckeditor is tracking fillingCharNode as its zero-width
    // "filling char" (see EditableDivUtils.removeTrackedCkEditorFillingChar).
    function stubCkEditorTracking(div: HTMLElement, fillingCharNode: Node) {
        let tracked: Node | undefined = fillingCharNode;
        (div as HTMLElement & { bloomCkEditor?: object }).bloomCkEditor = {
            editable: () => ({
                getCustomData: (key: string) =>
                    key === "cke-fillingChar" && tracked
                        ? { $: tracked }
                        : undefined,
                removeCustomData: () => {
                    tracked = undefined;
                },
            }),
        };
    }

    // When the rebuild does happen, the html written back is read from the live DOM, so
    // ckeditor's filling char would be baked in as ordinary text and orphaned - the
    // BL-16490 hazard. It must be taken out first; but a U+200B that is real text (a Thai,
    // Khmer or Myanmar word break) must survive (BL-16843).
    it("cleanUpNbsps takes out ckeditor's filling char, and only that, before rebuilding the box", () => {
        const zwsp = String.fromCharCode(0x200b);
        const div = document.createElement("div");
        const p = document.createElement("p");
        p.appendChild(document.createTextNode(`a${zwsp}b\u00A0c d`));
        const fillingCharNode = document.createTextNode(zwsp);
        p.appendChild(fillingCharNode);
        div.appendChild(p);
        stubCkEditorTracking(div, fillingCharNode);
        // Sanity check the setup: there is an nbsp to convert, so the box will be rebuilt,
        // and both zero-width spaces are in it.
        expect(div.innerHTML).toBe(`<p>a${zwsp}b&nbsp;c d${zwsp}</p>`);

        cleanUpNbsps(div);

        expect(div.innerHTML).toBe(`<p>a${zwsp}b c d</p>`);
    });

    it("cleanUpNbsps leaves ckeditor's filling char alone when there is no nbsp to consider", () => {
        const zwsp = String.fromCharCode(0x200b);
        const div = document.createElement("div");
        const p = document.createElement("p");
        p.appendChild(document.createTextNode("ab"));
        const fillingCharNode = document.createTextNode(zwsp);
        p.appendChild(fillingCharNode);
        div.appendChild(p);
        stubCkEditorTracking(div, fillingCharNode);

        cleanUpNbsps(div);

        // ckeditor still needs it to show the caret; it will remove it itself.
        expect(fillingCharNode.textContent).toBe(zwsp);
        expect(p.childNodes[1]).toBe(fillingCharNode);
    });

    it("removeCommentsFromEditableHtml takes out ckeditor's filling char before rebuilding the box", () => {
        const zwsp = String.fromCharCode(0x200b);
        const div = document.createElement("div");
        const p = document.createElement("p");
        p.appendChild(document.createTextNode(`a${zwsp}b`));
        p.appendChild(document.createComment("x"));
        const fillingCharNode = document.createTextNode(zwsp);
        p.appendChild(fillingCharNode);
        div.appendChild(p);
        stubCkEditorTracking(div, fillingCharNode);
        // sanity check the setup
        expect(div.innerHTML).toBe(`<p>a${zwsp}b<!--x-->${zwsp}</p>`);

        removeCommentsFromEditableHtml(div);

        expect(div.innerHTML).toBe(`<p>a${zwsp}b</p>`);
    });

    it("removeCommentsFromEditableHtml leaves the box (and ckeditor's filling char) alone when there is no comment to remove", () => {
        const zwsp = String.fromCharCode(0x200b);
        const div = document.createElement("div");
        const p = document.createElement("p");
        // "<!--" can appear in serialized html without being a comment node: attribute
        // values don't escape "<". That must not count as something to rewrite.
        p.setAttribute("data-note", "<!-- not a comment");
        const textNode = document.createTextNode("ab");
        p.appendChild(textNode);
        const fillingCharNode = document.createTextNode(zwsp);
        p.appendChild(fillingCharNode);
        div.appendChild(p);
        stubCkEditorTracking(div, fillingCharNode);
        // sanity check the setup
        expect(div.innerHTML).toContain("<!--");

        removeCommentsFromEditableHtml(div);

        expect(p.childNodes[0]).toBe(textNode); // not rebuilt
        expect(fillingCharNode.textContent).toBe(zwsp);
        expect(p.childNodes[1]).toBe(fillingCharNode);
    });
});
