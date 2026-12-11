import { describe, it, expect, vi } from "vitest";

vi.mock("../../react_components/featureStatus", () => ({
    getFeatureStatusAsync: () => Promise.resolve({ enabled: true }),
}));
vi.mock("../../lib/localizationManager/localizationManager", () => ({
    default: { getText: (_id: string, english: string) => english },
}));
vi.mock("../../utils/bloomApi", () => ({
    getString: () => {},
}));

import { SetupWidgetEditing } from "./bloomWidgets";
import { removeEditorChromeFromClone } from "./editorChromeCleanup";

describe("the Choose Widget button", () => {
    // A page saved while the pointer was over the widget box kept the button, and the widget was
    // then gone from the box when the page was shown again (BL-17301).
    it("is left out of a page saved while the pointer is over the widget box", async () => {
        const body = document.createElement("div");
        body.innerHTML = `
            <div class="bloom-page" id="p1">
                <div class="bloom-widgetContainer bloom-leadingElement"><iframe src="activities/counter/index.html"></iframe></div>
            </div>`;
        document.body.appendChild(body);
        const box = body.querySelector(".bloom-widgetContainer")!;

        SetupWidgetEditing(body);
        await vi.waitFor(() => {
            box.dispatchEvent(new MouseEvent("mouseenter"));
            expect(box.querySelector(".chooseWidgetButton")).not.toBeNull();
        });

        const clone = body
            .querySelector(".bloom-page")!
            .cloneNode(true) as HTMLElement;
        removeEditorChromeFromClone(clone);

        expect(clone.querySelector(".chooseWidgetButton")).toBeNull();
        expect(
            clone
                .querySelector(".bloom-widgetContainer iframe")!
                .getAttribute("src"),
        ).toBe("activities/counter/index.html");
        body.remove();
    });

    // When a page saved with the button was shown, the browser could put the widget's iframe
    // inside the button, and the pointer leaving the box then took the widget away with it.
    it("that a page was saved with is taken out, leaving its widget in the box", async () => {
        const body = document.createElement("div");
        body.innerHTML = `
            <div class="bloom-page" id="p1">
                <div class="bloom-widgetContainer"><button class="chooseWidgetButton imageButton imageOverlayButton " title="Choose Widget"><iframe src="activities/counter/index.html"></iframe></button></div>
            </div>`;
        document.body.appendChild(body);
        const box = body.querySelector(".bloom-widgetContainer")!;

        SetupWidgetEditing(body);
        await vi.waitFor(() => {
            box.dispatchEvent(new MouseEvent("mouseenter"));
            expect(box.querySelector(".chooseWidgetButton")).not.toBeNull();
        });
        box.dispatchEvent(new MouseEvent("mouseleave"));

        expect(box.querySelector(".chooseWidgetButton")).toBeNull();
        expect(box.querySelector(":scope > iframe")!.getAttribute("src")).toBe(
            "activities/counter/index.html",
        );
        body.remove();
    });
});
