import { afterEach, describe, expect, it, vi } from "vitest";
import $ from "jquery";
import { localizePageUi } from "./localizePageUi";

describe("localizePageUi", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        document.body.innerHTML = "";
    });

    // The page is saved with whatever the localization writes into it, so a label that it
    // translated would stay in the book translated (BL-17415).
    it("localizes the page's UI text but not its label", () => {
        document.body.innerHTML = `
            <div class="bloom-page">
                <div class="pageLabel" data-i18n="TemplateBooks.PageLabel.Side-by-side images">Side-by-side images</div>
                <div class="marginBox">
                    <span id="hint" data-i18n="EditTab.SomeHint">Some hint</span>
                </div>
            </div>`;
        const localized: string[] = [];
        vi.spyOn($.fn, "localize").mockImplementation(function (this: JQuery) {
            this.each((_i, element) => {
                localized.push(element.getAttribute("data-i18n") ?? "");
            });
        });

        localizePageUi(document.body);

        expect(localized).toEqual(["EditTab.SomeHint"]);
    });
});
