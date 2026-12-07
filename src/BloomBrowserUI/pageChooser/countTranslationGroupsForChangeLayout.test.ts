import { describe, it, expect } from "vitest";
import { countTranslationGroupsForChangeLayout } from "./PageChooserDialog";

describe("countTranslationGroupsForChangeLayout", () => {
    it("does not count the groups in the cells of a table in a text box's text", () => {
        const page = document.createElement("div");
        page.innerHTML = `
            <div class="bloom-translationGroup">
                <div class="bloom-editable" lang="en">
                    <p>Text above.</p>
                    <div class="bloom-table bloom-tableInText">
                        <div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"></div></div></div>
                        <div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"></div></div></div>
                    </div>
                    <p>Text below.</p>
                </div>
            </div>
            <div class="bloom-translationGroup"><div class="bloom-editable" lang="en"></div></div>`;
        expect(page.querySelectorAll(".bloom-translationGroup").length).toBe(4); // sanity check

        expect(countTranslationGroupsForChangeLayout(page)).toBe(2);
    });

    it("still counts the groups in the cells of a table that is not in a text box", () => {
        const page = document.createElement("div");
        page.innerHTML = `
            <div class="bloom-table">
                <div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"></div></div></div>
                <div class="bloom-cell"><div class="bloom-translationGroup"><div class="bloom-editable" lang="en"></div></div></div>
            </div>`;

        expect(countTranslationGroupsForChangeLayout(page)).toBe(2);
    });
});
