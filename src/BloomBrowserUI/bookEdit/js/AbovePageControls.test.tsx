import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../utils/reactRender";

// The bar asks the page frame (through its exports) to do what a control asks, and the toolbox to
// stop anything its tool is playing first. Both frames are stand-ins here.
const mocks = vi.hoisted(() => ({
    pageIdInFrame: "page-a" as string | undefined,
    setChangeLayoutMode: vi.fn(),
    setToolboxEnabled: vi.fn(),
    setTemplatePageLabel: vi.fn(),
    stopToolPlayback: vi.fn(),
    editingDisabled: false,
    // The translation lookups the bar has asked for and not yet had answered.
    pendingTranslations: [] as {
        key: string;
        english: string;
        answer: (text: string) => void;
    }[],
}));

vi.mock("./workspaceFrames", () => ({
    getEditablePageBundleExports: () =>
        mocks.pageIdInFrame === undefined
            ? null
            : {
                  getPageId: () => mocks.pageIdInFrame,
                  setChangeLayoutMode: mocks.setChangeLayoutMode,
                  setTemplatePageLabel: mocks.setTemplatePageLabel,
              },
    getToolboxBundleExports: () => ({
        stopToolPlayback: mocks.stopToolPlayback,
    }),
    getWorkspaceBundleExports: () => ({}),
}));
vi.mock("../toolbox/canvas/canvasElementPageBridge", () => ({
    getCanvasElementManager: () => undefined,
}));
vi.mock("../workspaceRoot", () => ({
    useEditingDisabled: () => mocks.editingDisabled,
    setToolboxEnabled: mocks.setToolboxEnabled,
}));

import {
    AbovePageControls,
    resetAbovePageControls,
    showTemplatePageLabel,
    updateAbovePageControls,
} from "./AbovePageControls";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";

let container: HTMLDivElement;

beforeEach(() => {
    mocks.pageIdInFrame = "page-a";
    mocks.setChangeLayoutMode.mockClear();
    mocks.setToolboxEnabled.mockClear();
    mocks.stopToolPlayback.mockClear();
    mocks.setTemplatePageLabel.mockClear();
    mocks.editingDisabled = false;
    mocks.pendingTranslations = [];
    vi.spyOn(theOneLocalizationManager, "asyncGetText").mockImplementation(
        (key: string, english: string) =>
            ({
                done: (callback: (text: string) => void) => {
                    mocks.pendingTranslations.push({
                        key,
                        english,
                        answer: callback,
                    });
                },
            }) as unknown as JQueryPromise<string>,
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
        renderRoot(<AbovePageControls />, container);
    });
});

afterEach(() => {
    act(() => unmountRoot(container));
    container.remove();
});

// Show the Change Layout switch, as a page that allows a custom layout asks, in a bar set up for
// the page with this id.
function showSwitchForPage(pageId: string): HTMLInputElement {
    act(() => {
        resetAbovePageControls(pageId);
        updateAbovePageControls({ showChangeLayoutModeToggle: true });
    });
    const input = container.querySelector<HTMLInputElement>(
        "#changeLayoutToggle",
    );
    if (!input) {
        throw new Error("The bar did not show the Change Layout switch.");
    }
    return input;
}

function click(element: HTMLElement): void {
    act(() => {
        element.click();
    });
}

describe("a control in the bar above the page", () => {
    it("asks the page it was shown for to do what it does, after stopping what the toolbox is playing", () => {
        const input = showSwitchForPage("page-a");

        click(input);

        expect(mocks.stopToolPlayback).toHaveBeenCalledTimes(1);
        expect(mocks.setChangeLayoutMode).toHaveBeenCalledWith(true);
    });

    it("does nothing to a page other than the one it was shown for", () => {
        const input = showSwitchForPage("page-a");
        // The page frame has moved on to the next page, which has not set up the bar yet.
        mocks.pageIdInFrame = "page-b";

        click(input);

        expect(mocks.setChangeLayoutMode).not.toHaveBeenCalled();
    });

    it("does nothing while the page frame shows no page", () => {
        const input = showSwitchForPage("page-a");
        mocks.pageIdInFrame = undefined;

        click(input);

        expect(mocks.setChangeLayoutMode).not.toHaveBeenCalled();
    });

    it("is gone once the bar is set up for the next page", () => {
        showSwitchForPage("page-a");

        act(() => resetAbovePageControls("page-b"));

        expect(container.querySelector("#changeLayoutToggle")).toBeNull();
    });
});

describe("the Change Layout switch in the bar above the page", () => {
    it("asks the page for the mode it now shows, and hides the toolbox in Change Layout mode", () => {
        const input = showSwitchForPage("page-a");
        expect(input.checked, "Sanity check: the switch starts off").toBe(
            false,
        );

        click(input);

        expect(mocks.setChangeLayoutMode).toHaveBeenLastCalledWith(true);
        expect(input.checked).toBe(true);
        expect(mocks.setToolboxEnabled).toHaveBeenLastCalledWith(false);

        click(input);

        expect(mocks.setChangeLayoutMode).toHaveBeenLastCalledWith(false);
        expect(input.checked).toBe(false);
        expect(mocks.setToolboxEnabled).toHaveBeenLastCalledWith(true);
    });

    it("shows the toolbox again when the bar is set up for the next page", () => {
        const input = showSwitchForPage("page-a");
        click(input);
        expect(
            mocks.setToolboxEnabled,
            "Sanity check: Change Layout mode hid the toolbox",
        ).toHaveBeenLastCalledWith(false);

        act(() => resetAbovePageControls("page-b"));

        expect(mocks.setToolboxEnabled).toHaveBeenLastCalledWith(true);
    });

    it("leaves the mode and the toolbox alone when the page frame has moved on", () => {
        const input = showSwitchForPage("page-a");
        mocks.pageIdInFrame = "page-b";

        click(input);

        expect(input.checked).toBe(false);
        expect(mocks.setToolboxEnabled).not.toHaveBeenCalled();
    });
});

// Show the label box of a page of a template book, in a bar set up for "page-a".
function showLabelBox(label: string): HTMLInputElement {
    act(() => {
        resetAbovePageControls("page-a");
        updateAbovePageControls({ templatePageLabel: label });
    });
    const input = container.querySelector<HTMLInputElement>(
        ".template-page-label",
    );
    if (!input) {
        throw new Error("The bar did not show the template label box.");
    }
    return input;
}

// Type into the box the way React sees typing: set the value, and the caret after what was typed
// (at the end unless given), then send the input event.
function typeInto(
    input: HTMLInputElement,
    value: string,
    caret?: number,
): void {
    const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
    )!.set!;
    act(() => {
        setValue.call(input, value);
        const at = caret ?? value.length;
        input.setSelectionRange(at, at);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("the template label box in the bar above the page", () => {
    it("puts each change into the page as it is typed, and shows the label the page kept", () => {
        const input = showLabelBox("Just Text");
        expect(
            input.value,
            "Sanity check: the box starts with the page's label",
        ).toBe("Just Text");

        typeInto(input, "Word: List");

        expect(mocks.setTemplatePageLabel).toHaveBeenCalledWith("Word: List");
        expect(input.value).toBe("Word List");
    });

    it("keeps the caret where the author was typing when the page drops a character", () => {
        const input = showLabelBox("Word List");

        // A colon typed after "Word", with the caret just after it.
        typeInto(input, "Word: List", 5);

        expect(input.value, "Sanity check: the page dropped the colon").toBe(
            "Word List",
        );
        expect(input.selectionStart).toBe(4);
    });

    it("keeps the caret where the author was typing when the page drops a character after it", () => {
        // A label made before the page dropped "/", so the page still holds one.
        const input = showLabelBox("Word List/2");

        // An "s" typed after "Word", with the caret just after it.
        typeInto(input, "Words List/2", 5);

        expect(input.value, "Sanity check: the page dropped the slash").toBe(
            "Words List2",
        );
        expect(input.selectionStart).toBe(5);
    });

    it("stays, so a new label can be typed, when the label is emptied", () => {
        const input = showLabelBox("Just Text");

        typeInto(input, "");
        act(() => updateAbovePageControls({ templatePageLabel: "" }));

        expect(container.querySelector(".template-page-label")).not.toBeNull();
    });

    it("shows the label in the user's language once its translation has been looked up", () => {
        act(() => resetAbovePageControls("page-a"));

        act(() =>
            showTemplatePageLabel(
                "TemplateBooks.PageLabel.Just Text",
                "Just Text",
            ),
        );

        expect(
            container.querySelector(".template-page-label"),
            "the box waits for the translation, so English never shows first",
        ).toBeNull();
        expect(mocks.pendingTranslations.map((t) => t.key)).toEqual([
            "TemplateBooks.PageLabel.Just Text",
        ]);
        expect(mocks.pendingTranslations[0].english).toBe("Just Text");

        act(() => mocks.pendingTranslations[0].answer("Texte seul"));

        expect(
            container.querySelector<HTMLInputElement>(".template-page-label")
                ?.value,
        ).toBe("Texte seul");
    });

    it("does not show a translation that arrives after the bar has moved on to another page", () => {
        act(() => resetAbovePageControls("page-a"));
        act(() =>
            showTemplatePageLabel(
                "TemplateBooks.PageLabel.Just Text",
                "Just Text",
            ),
        );
        act(() => resetAbovePageControls("page-b"));

        act(() => mocks.pendingTranslations[0].answer("Texte seul"));

        expect(container.querySelector(".template-page-label")).toBeNull();
    });

    it("shows a label that has no translation key as it is", () => {
        act(() => resetAbovePageControls("page-a"));

        act(() => showTemplatePageLabel(undefined, "My page"));

        expect(mocks.pendingTranslations).toEqual([]);
        expect(
            container.querySelector<HTMLInputElement>(".template-page-label")
                ?.value,
        ).toBe("My page");
    });

    it("cannot be used while editing is disabled (a game page in Play)", () => {
        mocks.editingDisabled = true;

        const input = showLabelBox("Just Text");

        expect(input.disabled).toBe(true);
    });
});

describe("the bar above the page, lining up with the page", () => {
    // The switch's own input is always transparent (MUI draws the switch), so look at what holds it.
    function switchHolder(): Element | null {
        return container.querySelector(".change-layout-mode-toggle");
    }

    it("hides its controls until the page has said where its edges are", () => {
        showSwitchForPage("page-a");
        expect(
            switchHolder(),
            "Sanity check: a bar just set up for a page does not know its edges",
        ).not.toBeVisible();

        act(() =>
            updateAbovePageControls({ pageLeftGap: 120, pageRightGap: 140 }),
        );

        expect(switchHolder()).toBeVisible();
    });

    it("hides them again when it is set up for the next page", () => {
        showSwitchForPage("page-a");
        act(() =>
            updateAbovePageControls({ pageLeftGap: 120, pageRightGap: 140 }),
        );
        expect(switchHolder(), "Sanity check").toBeVisible();

        act(() => {
            resetAbovePageControls("page-b");
            updateAbovePageControls({ showChangeLayoutModeToggle: true });
        });

        expect(switchHolder()).not.toBeVisible();
    });
});
