import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import $ from "jquery";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";
import { addLanguageTagsToBoxes } from "./bloomEditing";
import { languageNameForBox } from "./languageName";
import StyleEditor from "../StyleEditor/StyleEditor";

// See languageName.ts: an AI translation's stored language name must win over Bloom's lookup,
// which names "tum-x-senga-x-ai-alpha2" after its base language.
const kAiTag = "tum-x-senga-x-ai-alpha2";

// The HTML of an editable text box in language `lang`, with `storedName` as its stored name.
function editableBox(lang: string, storedName?: string): string {
    const nameAttr =
        storedName === undefined
            ? ""
            : ` data-languageTipContent="${storedName}"`;
    return `<div class="bloom-editable normal-style" contenteditable="true" lang="${lang}"${nameAttr}></div>`;
}

beforeEach(() => {
    // The lookup names the AI tag by its base language, as LibPalaso does.
    vi.spyOn(theOneLocalizationManager, "getLanguageName").mockImplementation(
        (langTag: string) => {
            if (langTag === kAiTag) return "Tumbuka";
            if (langTag === "en") return "English";
            return "";
        },
    );
});
afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

describe("languageNameForBox", () => {
    function nameFor(boxHtml: string): string {
        document.body.innerHTML = boxHtml;
        return languageNameForBox(document.body.firstElementChild!);
    }

    it("names an AI translation by its stored name", () => {
        expect(nameFor(editableBox(kAiTag, "✨ Senga"))).toBe("✨ Senga");
    });

    it("falls back to the lookup for an AI translation with no stored name", () => {
        expect(nameFor(editableBox(kAiTag))).toBe("Tumbuka");
        expect(nameFor(editableBox(kAiTag, ""))).toBe("Tumbuka");
    });

    it("ignores the name stored on an ordinary language's box", () => {
        expect(nameFor(editableBox("en", "Tumbuka"))).toBe("English");
    });

    it("shows the tag of a language the lookup can't name", () => {
        expect(nameFor(editableBox("xyz"))).toBe("xyz");
    });
});

describe("addLanguageTagsToBoxes with an AI translation", () => {
    it("keeps the AI translation's stored name but relabels an ordinary box", () => {
        // Boxes in a canvas element are not measured, so jsdom's zero widths don't hide their tags.
        document.body.innerHTML =
            `<div class="bloom-canvas-element"><div class="bloom-translationGroup">` +
            editableBox(kAiTag, "✨ Senga") +
            editableBox("en", "Tumbuka") +
            `</div></div>`;
        const boxes = $(document.body).find(".bloom-editable");

        addLanguageTagsToBoxes(boxes);

        expect(boxes[0].getAttribute("data-languageTipContent")).toBe(
            "✨ Senga",
        );
        expect(boxes[1].getAttribute("data-languageTipContent")).toBe(
            "English",
        );
    });

    // A box that gets no tag (too narrow, or under bloom-hideLanguageNameDisplay) has its
    // attribute removed, and the page save would then drop the name from the book.
    it("keeps the stored name on an AI box that would otherwise get no tag", () => {
        document.body.innerHTML =
            `<div class="bloom-translationGroup">${editableBox(kAiTag, "✨ Senga")}</div>` +
            `<div class="bloom-hideLanguageNameDisplay bloom-canvas-element">${editableBox(kAiTag, "✨ Senga")}</div>` +
            `<div class="bloom-hideLanguageNameDisplay bloom-canvas-element">${editableBox("en", "English")}</div>`;
        const boxes = $(document.body).find(".bloom-editable");
        // Sanity check: outside a canvas element jsdom measures every box as 0 wide, which is
        // too narrow for a tag.
        expect($(boxes[0]).width()).toBe(0);

        addLanguageTagsToBoxes(boxes);

        // An ordinary box under bloom-hideLanguageNameDisplay loses its tag...
        expect(boxes[2].hasAttribute("data-languageTipContent")).toBe(false);
        // ...but neither AI box loses its stored name.
        expect(boxes[0].getAttribute("data-languageTipContent")).toBe(
            "✨ Senga",
        );
        expect(boxes[1].getAttribute("data-languageTipContent")).toBe(
            "✨ Senga",
        );
    });
});

describe("Format dialog description of an AI translation's box", () => {
    it("names the language by its stored name", () => {
        expect(formatDescriptionFor("✨ Senga").textContent).toBe(
            "This formatting is for all ✨ Senga text boxes with 'normal' style.",
        );
    });

    // The stored name comes from the book, so markup in it must show as text.
    it("shows markup in the stored name as text", () => {
        const description = formatDescriptionFor("<b>Senga</b>");

        expect(description.querySelector("b")).toBeNull();
        expect(description.textContent).toBe(
            "This formatting is for all <b>Senga</b> text boxes with 'normal' style.",
        );
    });

    // The Format dialog's description of a box holding an AI translation with `storedName`.
    // (vitest.setup.ts's GetSettings gives "en" as the language for new text boxes, so the
    // description is the language-specific one.)
    function formatDescriptionFor(storedName: string): HTMLElement {
        document.body.innerHTML =
            `<div id="formatCharDesc"></div>` + editableBox(kAiTag, storedName);
        const editor = new StyleEditor("/bloom/bookEdit");
        editor.boxBeingEdited = document.querySelector(
            `[lang="${kAiTag}"]`,
        ) as HTMLElement;
        // Fills in the English synchronously, so the description is set before we read it.
        vi.spyOn(theOneLocalizationManager, "asyncGetText").mockImplementation(
            (_id: string, english: string, _comment: string, ...args) =>
                $.Deferred()
                    .resolve(
                        args.reduce(
                            (text: string, arg, index) =>
                                text.replace(`{${index}}`, String(arg)),
                            english,
                        ),
                    )
                    .promise(),
        );

        editor.updateLabelsWithStyleName();

        return document.getElementById("formatCharDesc")!;
    }
});
