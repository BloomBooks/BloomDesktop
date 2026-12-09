import { afterEach, describe, expect, it, vi } from "vitest";
import $ from "jquery";

vi.mock("../../react_components/featureStatus", () => ({
    getFeatureStatusAsync: () => Promise.resolve(undefined),
}));
vi.mock("./workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./workspaceFrames")>()),
    isLiveEditTabPage: () => false,
}));

import { setupOrigami } from "./origami";

describe("setupOrigami", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        document.body.innerHTML = "";
    });

    // A Custom page's label is saved with the page, so setupOrigami must not translate it
    // into the UI language either (BL-17415).
    it("localizes a Custom page's UI text but not its label", async () => {
        document.body.innerHTML = `
            <div class="bloom-page customPage">
                <div class="pageLabel" data-i18n="TemplateBooks.PageLabel.Just Text">Just Text</div>
                <div class="marginBox">
                    <span data-i18n="EditTab.SomeHint">Some hint</span>
                </div>
            </div>`;
        const localized: string[] = [];
        vi.spyOn($.fn, "localize").mockImplementation(function (this: JQuery) {
            this.each((_i, element) => {
                localized.push(element.getAttribute("data-i18n") ?? "");
            });
            return this;
        });

        setupOrigami();
        await vi.waitFor(() => expect(localized).toContain("EditTab.SomeHint"));

        expect(localized).not.toContain("TemplateBooks.PageLabel.Just Text");
    });
});
