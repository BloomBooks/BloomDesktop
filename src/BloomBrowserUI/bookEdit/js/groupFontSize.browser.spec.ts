import { afterEach, beforeEach, describe, expect, it } from "vitest";
// Runs in the browser vitest project: these tests read inherited computed font sizes
// (getComputedStyle), which jsdom does not work out.
import { SetupThingsSensitiveToStyleChanges } from "./bloomEditing";

// Like editMode.css, the page names a size for Heading 1 but none for Normal, so a box in
// Normal takes its size from its ancestors.
const kStyles =
    ".testPage { font-size: 16px; }" +
    "div.bloom-editable.Heading1-style { font-size: 16pt; }";

describe("SetupThingsSensitiveToStyleChanges", () => {
    let styleElement: HTMLStyleElement;
    let page: HTMLElement;
    let group: HTMLElement;
    let box: HTMLElement;

    beforeEach(() => {
        styleElement = document.createElement("style");
        styleElement.textContent = kStyles;
        document.head.appendChild(styleElement);
        page = document.createElement("div");
        page.className = "bloom-page testPage";
        page.innerHTML =
            "<div class='bloom-translationGroup'>" +
            "<div class='bloom-editable normal-style bloom-content1' lang='en'><p>Some text</p></div>" +
            "</div>";
        document.body.appendChild(page);
        group = page.querySelector<HTMLElement>(".bloom-translationGroup")!;
        box = page.querySelector<HTMLElement>(".bloom-editable")!;
    });

    afterEach(() => {
        page.remove();
        styleElement.remove();
    });

    function switchStyle(from: string, to: string) {
        box.classList.replace(from, to);
        SetupThingsSensitiveToStyleChanges(page);
    }

    it("gives the group its main box's size, which follows the box to Heading 1 and back to Normal (BL-17240)", () => {
        SetupThingsSensitiveToStyleChanges(page);
        expect(group.style.fontSize).toBe("16px");

        switchStyle("normal-style", "Heading1-style");
        expect(getComputedStyle(box).fontSize).toBe("21.3333px");
        expect(group.style.fontSize).toBe("21.3333px");

        switchStyle("Heading1-style", "normal-style");
        expect(getComputedStyle(box).fontSize).toBe("16px");
        expect(group.style.fontSize).toBe("16px");
    });

    // Like the Picture Dictionary's titles, whose main box is 140% of its group.
    it("keeps a box sized in percent at one size however often it runs", () => {
        styleElement.textContent +=
            ".testPage .bloom-content1 { font-size: 140%; }";
        SetupThingsSensitiveToStyleChanges(page);
        const firstSize = getComputedStyle(box).fontSize;
        const firstGroupSize = group.style.fontSize;
        expect(firstSize).not.toBe("16px"); // sanity check: the 140% took effect
        expect(firstGroupSize).toBe("22.4px"); // the group got the box's 140% of 16px

        SetupThingsSensitiveToStyleChanges(page);
        SetupThingsSensitiveToStyleChanges(page);

        expect(group.style.fontSize).toBe(firstGroupSize);
        expect(getComputedStyle(box).fontSize).toBe(firstSize);
    });
});
