import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import $ from "jquery";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";
import { addLanguageTagsToBoxes } from "./bloomEditing";
import { languageNameForBox } from "./aiLanguageName";
import StyleEditor from "../StyleEditor/StyleEditor";

// See aiLanguageName.ts: an AI translation's stored language name must win over Bloom's lookup,
// which names "tum-x-senga-x-ai-alpha2" after its base language.
const kAiTag = "tum-x-senga-x-ai-alpha2";

function aiBox(storedName?: string): string {
    const nameAttr =
        storedName === undefined
            ? ""
            : ` data-languageTipContent="${storedName}"`;
    return `<div class="bloom-editable normal-style" contenteditable="true" lang="${kAiTag}"${nameAttr}></div>`;
}

beforeEach(() => {
    document.body.innerHTML = "";
    // The lookup names the AI tag by its base language, as LibPalaso does. (vitest.setup.ts
    // fakes the localization manager, and its getLanguageName does not call its getText.)
    const lookUp = (id: string) => {
        if (id === kAiTag) return "Tumbuka";
        if (id === "en") return "English";
        return "";
    };
    vi.spyOn(theOneLocalizationManager, "getText").mockImplementation(lookUp);
    vi.spyOn(theOneLocalizationManager, "getLanguageName").mockImplementation(
        lookUp,
    );
});
afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

describe("languageNameForBox", () => {
    function box(html: string): Element {
        document.body.innerHTML = html;
        return document.body.firstElementChild!;
    }

    it("names an AI translation by its stored name", () => {
        expect(languageNameForBox(box(aiBox("✨ Senga")))).toBe("✨ Senga");
    });

    it("falls back to the lookup for an AI translation with no stored name", () => {
        expect(languageNameForBox(box(aiBox()))).toBe("Tumbuka");
        expect(languageNameForBox(box(aiBox("")))).toBe("Tumbuka");
    });

    it("ignores the name stored on an ordinary language's box", () => {
        expect(
            languageNameForBox(
                box(`<div lang="en" data-languageTipContent="Tumbuka"></div>`),
            ),
        ).toBe("English");
    });

    it("shows the tag of a language the lookup can't name", () => {
        expect(languageNameForBox(box(`<div lang="xyz"></div>`))).toBe("xyz");
    });
});

describe("addLanguageTagsToBoxes with an AI translation", () => {
    it("keeps the AI translation's stored name but relabels an ordinary box", () => {
        // Boxes in a canvas element are not measured, so jsdom's zero widths don't hide their tags.
        document.body.innerHTML =
            `<div class="bloom-canvas-element"><div class="bloom-translationGroup">` +
            aiBox("✨ Senga") +
            `<div class="bloom-editable" contenteditable="true" lang="en" data-languageTipContent="Tumbuka"></div>` +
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
            `<div class="bloom-translationGroup">${aiBox("✨ Senga")}</div>` +
            `<div class="bloom-hideLanguageNameDisplay bloom-canvas-element">${aiBox("✨ Senga")}</div>` +
            `<div class="bloom-hideLanguageNameDisplay bloom-canvas-element">` +
            `<div class="bloom-editable" contenteditable="true" lang="en" data-languageTipContent="English"></div></div>`;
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
        document.body.innerHTML =
            `<div id="formatCharDesc"></div>` + aiBox("✨ Senga");
        const editor = new StyleEditor("/bloom/bookEdit");
        editor.boxBeingEdited = document.querySelector(
            `[lang="${kAiTag}"]`,
        ) as HTMLElement;
        const oldGetSettings = (window as unknown as Record<string, unknown>)
            .GetSettings;
        (window as unknown as Record<string, unknown>).GetSettings = () => ({
            languageForNewTextBoxes: "en",
        });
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

        try {
            editor.updateLabelsWithStyleName();
        } finally {
            (window as unknown as Record<string, unknown>).GetSettings =
                oldGetSettings;
        }

        expect(document.getElementById("formatCharDesc")!.innerHTML).toBe(
            "This formatting is for all ✨ Senga text boxes with 'normal' style.",
        );
    });
});
