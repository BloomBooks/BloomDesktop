import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import {
    applyHeadingTemplates,
    removeHeadingTemplates,
} from "./HeadingTemplate";
import BloomField from "../bloomField/BloomField";

// The vernacular editable is the one Bloom marks bloom-visibility-code-on; everything else
// in the group is what the translator sees in the source bubble.
function group(sourceBlocks: string, vernacularBlocks = ""): string {
    return `<div class="bloom-translationGroup">
        <div class="bloom-editable" lang="z" contenteditable="true"></div>
        <div class="bloom-editable bloom-contentNational1" lang="en" contenteditable="true">${sourceBlocks}</div>
        <div class="bloom-editable bloom-visibility-code-on bloom-content1" lang="tpi" contenteditable="true">${vernacularBlocks}</div>
    </div>`;
}

function vernacular(root: HTMLElement): HTMLElement {
    return root.getElementsByClassName(
        "bloom-visibility-code-on",
    )[0] as HTMLElement;
}

function shape(editable: HTMLElement): string {
    return Array.from(editable.children)
        .map((c) => c.tagName.toLowerCase())
        .join(",");
}

describe("HeadingTemplate", () => {
    let root: HTMLElement;

    beforeEach(() => {
        root = getTestRoot();
        root.innerHTML = "";
    });

    afterAll(removeTestRoot);

    it("gives an empty box the source's leading headings, and a paragraph for the body", () => {
        root.innerHTML = group(
            "<h1>Caring for a Newborn</h1><h2>The first thirty days</h2><p>Keep the baby warm.</p>",
        );
        applyHeadingTemplates(root);

        const target = vernacular(root);
        expect(shape(target)).toBe("h1,h2,p");
        expect(target.children[0].getAttribute("data-source-text")).toBe(
            "Caring for a Newborn",
        );
        expect(target.children[1].getAttribute("data-source-text")).toBe(
            "The first thirty days",
        );
        // The seeded headings carry the same named style the toolbar buttons apply.
        expect(target.children[0].classList).toContain("Heading1-style");
        expect(target.children[1].classList).toContain("Heading2-style");
    });

    it("adds no text to the book, so nothing can be published untranslated", () => {
        root.innerHTML = group(
            "<h1>Signs of Danger</h1><p>Go to the clinic.</p>",
        );
        applyHeadingTemplates(root);

        expect(vernacular(root).textContent!.trim()).toBe("");
    });

    it("leaves a box the translator has already worked in completely alone", () => {
        root.innerHTML = group(
            "<h1>Washing</h1><p>Use clean water.</p>",
            "<p>Wasim han bilong yu.</p>",
        );
        applyHeadingTemplates(root);

        expect(shape(vernacular(root))).toBe("p");
    });

    it("stops at the first block that is not a heading", () => {
        root.innerHTML = group(
            "<h1>Title</h1><p>Body.</p><h2>A later section</h2><p>More body.</p>",
        );
        applyHeadingTemplates(root);

        // Only the leading run: the interior h2's position depends on how many body
        // paragraphs the translator writes, so we don't try to guess it.
        expect(shape(vernacular(root))).toBe("h1,p");
    });

    it("does nothing when the source has no heading", () => {
        root.innerHTML = group("<p>Just a paragraph.</p>");
        applyHeadingTemplates(root);

        expect(shape(vernacular(root))).toBe("");
    });

    it("marks each seeded block blank, and unmarks one once it has text", async () => {
        root.innerHTML = group("<h1>Title</h1><h2>Subtitle</h2><p>Body.</p>");
        applyHeadingTemplates(root);

        const target = vernacular(root);
        expect(target.children[0].classList).toContain("bloom-blank-block");
        expect(target.children[1].classList).toContain("bloom-blank-block");

        // Typing in the title must clear its prompt and leave the subtitle's showing.
        // A MutationObserver does this, so give it a turn of the event loop.
        target.children[0].textContent = "Lukautim Nupela Bebi";
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(target.children[0].classList).not.toContain("bloom-blank-block");
        expect(target.children[1].classList).toContain("bloom-blank-block");
    });

    it("drops untouched slots on cleanup and keeps the ones that were filled in", () => {
        root.innerHTML = group("<h1>Title</h1><h2>Subtitle</h2><p>Body.</p>");
        applyHeadingTemplates(root);

        const target = vernacular(root);
        target.children[0].textContent = "Lukautim Nupela Bebi";
        removeHeadingTemplates(root);

        expect(shape(target)).toBe("h1,p");
        expect(target.children[0].hasAttribute("data-source-text")).toBe(false);
        expect(target.children[0].textContent).toBe("Lukautim Nupela Bebi");
    });

    it("survives BloomField's field management, which strips <br> and enforces blocks", () => {
        root.innerHTML = group("<h1>Title</h1><h2>Subtitle</h2><p>Body.</p>");
        applyHeadingTemplates(root);

        const target = vernacular(root);
        BloomField.ManageField(target);

        // EnsureParagraphsPresent must not decide the box is empty and replace our slots
        // with a single <p>.
        expect(shape(target)).toBe("h1,h2,p");
    });
});
