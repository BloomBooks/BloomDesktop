import { describe, it, expect, beforeAll } from "vitest";
// Runs in the browser vitest project, because it loads the real CKEditor that Bloom ships
// (lib/ckeditor), which needs a real browser to build its editors.
import { attachToCkEditor } from "./bloomEditing";
import { kInlineImageClass } from "./inlineImageConstants";
import {
    getEditorFor,
    loadCkEditor,
    waitForInstanceReady,
} from "./ckEditorTestUtils";

/** The src of the inline image in the HTML that the editor's getData() returns. */
function getInlineImageSrcInData(editor: CKEDITOR.editor): string | null {
    const data = document.createElement("div");
    data.innerHTML = editor.getData();
    const img = data.querySelector(`.${kInlineImageClass} img`);
    if (!img)
        throw new Error(
            `getData() returned no inline image: ${editor.getData()}`,
        );
    return img.getAttribute("src");
}

describe("an inline image in a box that CKEditor manages", () => {
    beforeAll(async () => {
        await loadCkEditor();
    });

    it("is saved by getData() with the picture it was changed to after the editor loaded", async () => {
        document.body.innerHTML =
            '<div class="bloom-page"><div class="marginBox">' +
            '<div class="bloom-translationGroup">' +
            '<div class="bloom-editable bloom-content1" lang="en" contenteditable="true">' +
            `<div class="${kInlineImageClass}" contenteditable="false"><img src="old.png" alt=""></div>` +
            "<p>Some text</p>" +
            "</div></div></div></div>";
        const editable = document.querySelector(
            ".bloom-editable",
        ) as HTMLElement;

        attachToCkEditor(editable);
        const editor = getEditorFor(editable);
        await waitForInstanceReady(editor);

        // sanity check: the editor loaded the box with the old picture
        expect(getInlineImageSrcInData(editor)).toBe("old.png");

        // This is how changeImageInfo in bloomEditing.ts gives the img its new picture.
        const img = editable.querySelector(
            `.${kInlineImageClass} img`,
        ) as HTMLImageElement;
        img.setAttribute("src", "new.png");

        expect(
            getInlineImageSrcInData(editor),
            "CKEditor's getData() should write the picture's current src, not the src it had when the editor loaded the box",
        ).toBe("new.png");
    });
});
