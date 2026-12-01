import { afterEach, describe, it, expect } from "vitest";
import { removeEditorChromeFromClone } from "./editorChromeCleanup";

// A clone of an xmatter page as it looks once the editor has finished waking up on it, with what
// CKEditor and qTip added inside it. (Their toolbars and bubbles go in the body, outside the page,
// so they are never in the clone.) Wrapped in a div so the tests can find the page in it.
function makeClonedBodyWithChrome(): HTMLElement {
    const body = document.createElement("div");
    body.innerHTML = `
        <div class="bloom-page cover" id="p1">
            <div class="marginBox">
                <div class="bloom-canvas">
                    <button class="changeImageButton imageButton bloom-ui"></button>
                    <div class="ui-resizable-handle ui-resizable-se"></div>
                    <img src="cover.jpg" alt="">
                </div>
                <div class="bloom-translationGroup" data-hasqtip="true"
                     aria-describedby="qtip-2">
                    <div class="bloom-editable normal-style cke_editable cke_focus"
                         lang="en" data-hasqtip="true" aria-describedby="qtip-0">
                        <p>The title</p>
                    </div>
                    <div class="cke_widget_wrapper"></div>
                </div>
                <div id="formatButton" class="bloom-ui"></div>
            </div>
        </div>`;
    return body;
}

describe("removeEditorChromeFromClone", () => {
    it("removes the chrome and leaves the page itself alone", () => {
        const body = makeClonedBodyWithChrome();

        // Sanity check the fixture really is in the "editor is running" state, so that a test
        // which passes because the chrome was never there cannot masquerade as a passing test.
        expect(body.querySelectorAll(".bloom-ui").length).toBe(2);
        expect(body.querySelector(".ui-resizable-handle")).not.toBeNull();

        removeEditorChromeFromClone(body);

        expect(body.querySelectorAll(".bloom-ui").length).toBe(0);
        expect(body.querySelector(".ui-resizable-handle")).toBeNull();
        expect(body.querySelector(".cke_widget_wrapper")).toBeNull();

        // The page's own content survives untouched.
        const page = body.querySelector(".bloom-page")!;
        expect(page).not.toBeNull();
        expect(page.querySelector("img")!.getAttribute("src")).toBe(
            "cover.jpg",
        );
        expect(page.querySelector(".bloom-editable p")!.textContent).toBe(
            "The title",
        );
    });

    it("strips cke_ classes but keeps the classes that mean something to Bloom", () => {
        const body = makeClonedBodyWithChrome();
        const editableBefore = body.querySelector(".bloom-editable")!;
        expect(editableBefore.className).toContain("cke_editable");

        removeEditorChromeFromClone(body);

        const editable = body.querySelector(".bloom-editable")!;
        expect(editable.className).toBe("bloom-editable normal-style");
    });

    it("removes the class attribute entirely when only cke_ classes were on it", () => {
        const body = document.createElement("div");
        body.innerHTML = `<div class="bloom-page"><span class="cke_bogus">x</span></div>`;

        removeEditorChromeFromClone(body);

        const span = body.querySelector("span")!;
        expect(span).not.toBeNull(); // it is kept; only its class goes
        expect(span.hasAttribute("class")).toBe(false);
    });

    it("removes qTip's bookkeeping attributes, which otherwise churn between runs", () => {
        const body = makeClonedBodyWithChrome();
        expect(body.querySelectorAll("[data-hasqtip]").length).toBe(2);

        removeEditorChromeFromClone(body);

        expect(body.querySelectorAll("[data-hasqtip]").length).toBe(0);
        expect(body.querySelectorAll("[aria-describedby]").length).toBe(0);
    });

    it("keeps an aria-describedby that is not qTip's", () => {
        const body = document.createElement("div");
        body.innerHTML = `<div class="bloom-page"><img aria-describedby="figdesc7" src="a.png"></div>`;

        removeEditorChromeFromClone(body);

        expect(
            body.querySelector("img")!.getAttribute("aria-describedby"),
        ).toBe("figdesc7");
    });

    it("drops the regenerated ids from Comical's SVG but keeps the SVG itself", () => {
        // The SVG is saved on purpose -- it is what draws the bubbles for a reader that has no
        // Comical -- but paper.js stamps a fresh GUID into its ids on every redraw, which made
        // every page with a bubble look edited on every visit.
        const body = document.createElement("div");
        body.innerHTML = `<div class="bloom-page"><div class="bloom-canvas">
            <svg class="comical-generated" width="469" height="325">
                <path d="M-3,328v-331h475v331z" id="i39f5d0ed-c643-4bab-b1aa-a1b0095cce95outlineShape 1 1" fill="#000000"></path>
                <path d="M327,136v-109h146v109z" id="i39f5d0ed-c643-4bab-b1aa-a1b0095cce95outlineShape 1" fill="#ffffff"></path>
            </svg></div></div>`;
        expect(body.querySelectorAll("svg.comical-generated [id]").length).toBe(
            2,
        );

        removeEditorChromeFromClone(body);

        const svg = body.querySelector("svg.comical-generated")!;
        expect(svg).not.toBeNull(); // the drawing itself must survive
        expect(svg.querySelectorAll("[id]").length).toBe(0);
        // and the geometry, which is the part that actually means something, is untouched
        expect(svg.querySelectorAll("path").length).toBe(2);
        expect(svg.querySelector("path")!.getAttribute("d")).toBe(
            "M-3,328v-331h475v331z",
        );
    });

    // Two redraws of the same bubble: Comical puts a fresh GUID into the ids each time.
    const guidOfFirstDraw = "39f5d0ed-c643-4bab-b1aa-a1b0095cce95";
    const guidOfSecondDraw = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

    // What Comical (paper.js, then Comical's uniqueIds) saves for a bubble with a gradient
    // background: the shape is filled from a <linearGradient> in <defs> by id.
    function pageWithGradientBubble(
        guid: string,
        bottomColor = "#dfb28b",
    ): string {
        return `<div class="bloom-page" id="page-1"><div class="bloom-canvas">
            <svg class="comical-generated" width="469" height="325">
                <defs><linearGradient x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse" id="i${guid}color-1">
                    <stop offset="0" stop-color="#ffffff"></stop><stop offset="1" stop-color="${bottomColor}"></stop>
                </linearGradient></defs>
                <path d="M327,136v-109h146v109z" id="i${guid}outlineShape 1" fill="url(#i${guid}color-1)"></path>
            </svg></div></div>`;
    }

    // The element a url(#id) fill refers to, looked up the way the browser does: the first
    // element in the document with that id. The tests that use it put their elements in
    // document.body, which afterEach empties.
    function fillTarget(path: Element): Element | null {
        const id = /^url\(#(.+)\)$/.exec(path.getAttribute("fill")!)?.[1];
        return id ? document.getElementById(id) : null;
    }

    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("keeps a gradient bubble's fill pointing at its gradient", () => {
        document.body.innerHTML = pageWithGradientBubble(guidOfFirstDraw);
        const path = document.querySelector("svg.comical-generated path")!;
        expect(fillTarget(path)?.tagName).toBe("linearGradient"); // sanity: valid before

        removeEditorChromeFromClone(document.body);

        expect(fillTarget(path)?.tagName).toBe("linearGradient");
        // the shape's own id is referenced by nothing, so it still goes
        expect(path.hasAttribute("id")).toBe(false);
    });

    it("gives a gradient the same id on every save, whatever GUID Comical used", () => {
        const first = document.createElement("div");
        first.innerHTML = pageWithGradientBubble(guidOfFirstDraw);
        const second = document.createElement("div");
        second.innerHTML = pageWithGradientBubble(guidOfSecondDraw);
        expect(first.innerHTML).not.toBe(second.innerHTML); // sanity: the redraws differ

        removeEditorChromeFromClone(first);
        removeEditorChromeFromClone(second);

        expect(first.innerHTML).toBe(second.innerHTML);
    });

    it("keeps an unsaved copy of a page on its own colors after the original's gradient changes", () => {
        // Duplicate Page copies the saved page, ids and all. Preview and publishing then put
        // both pages in one document, where url(#id) finds the first element with that id.
        const original = document.createElement("div");
        original.innerHTML = pageWithGradientBubble(guidOfFirstDraw);
        removeEditorChromeFromClone(original);
        const copy = original.innerHTML.replace('id="page-1"', 'id="page-2"');
        expect(copy).toContain('id="page-2"'); // sanity: the copy is a separate page

        // The original is edited to a new gradient and saved again.
        original.innerHTML = pageWithGradientBubble(
            guidOfSecondDraw,
            "#4a90d9",
        );
        removeEditorChromeFromClone(original);

        document.body.innerHTML = original.innerHTML + copy;
        const paths = Array.from(document.querySelectorAll("path"));
        expect(paths.length).toBe(2);
        const bottomColors = paths.map((path) =>
            fillTarget(path)
                ?.querySelector("stop[offset='1']")
                ?.getAttribute("stop-color"),
        );
        expect(bottomColors).toEqual(["#4a90d9", "#dfb28b"]);
    });

    it("leaves ids alone on an svg that is not Comical's", () => {
        const body = document.createElement("div");
        body.innerHTML = `<div class="bloom-page"><svg class="hand-drawn"><path id="keep-me"></path></svg></div>`;

        removeEditorChromeFromClone(body);

        expect(body.querySelector("#keep-me")).not.toBeNull();
    });

    it("does not remove CKEditor bookmark spans, whose ids also start with cke_", () => {
        const body = document.createElement("div");
        body.innerHTML = `<div class="bloom-page"><p>a<span id="cke_bm_71S"></span>b</p></div>`;

        removeEditorChromeFromClone(body);

        expect(body.querySelector("#cke_bm_71S")).not.toBeNull();
        expect(body.querySelector("p")!.textContent).toBe("ab");
    });
});
