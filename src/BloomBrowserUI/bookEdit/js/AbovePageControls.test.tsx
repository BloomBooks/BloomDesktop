import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../utils/reactRender";

// The bar asks the page frame (through its exports) to do what a control asks, and the toolbox to
// end a Motion preview first. Both frames are stand-ins here.
const mocks = vi.hoisted(() => ({
    pageIdInFrame: "page-a" as string | undefined,
    toggleChangeLayoutMode: vi.fn(),
    stopMotionPreview: vi.fn(),
}));

vi.mock("./workspaceFrames", () => ({
    getEditablePageBundleExports: () =>
        mocks.pageIdInFrame === undefined
            ? null
            : {
                  getPageId: () => mocks.pageIdInFrame,
                  toggleChangeLayoutMode: mocks.toggleChangeLayoutMode,
              },
    getToolboxBundleExports: () => ({
        stopMotionPreview: mocks.stopMotionPreview,
    }),
    getWorkspaceBundleExports: () => ({}),
}));
vi.mock("../toolbox/canvas/canvasElementPageBridge", () => ({
    getCanvasElementManager: () => undefined,
}));

import {
    AbovePageControls,
    resetAbovePageControls,
    updateAbovePageControls,
} from "./AbovePageControls";

let container: HTMLDivElement;

beforeEach(() => {
    mocks.pageIdInFrame = "page-a";
    mocks.toggleChangeLayoutMode.mockClear();
    mocks.stopMotionPreview.mockClear();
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
    it("asks the page it was shown for to do what it does, after ending a Motion preview", () => {
        const input = showSwitchForPage("page-a");

        click(input);

        expect(mocks.stopMotionPreview).toHaveBeenCalledTimes(1);
        expect(mocks.toggleChangeLayoutMode).toHaveBeenCalledTimes(1);
    });

    it("does nothing to a page other than the one it was shown for", () => {
        const input = showSwitchForPage("page-a");
        // The page frame has moved on to the next page, which has not set up the bar yet.
        mocks.pageIdInFrame = "page-b";

        click(input);

        expect(mocks.toggleChangeLayoutMode).not.toHaveBeenCalled();
    });

    it("does nothing while the page frame shows no page", () => {
        const input = showSwitchForPage("page-a");
        mocks.pageIdInFrame = undefined;

        click(input);

        expect(mocks.toggleChangeLayoutMode).not.toHaveBeenCalled();
    });

    it("is gone once the bar is set up for the next page", () => {
        showSwitchForPage("page-a");

        act(() => resetAbovePageControls("page-b"));

        expect(container.querySelector("#changeLayoutToggle")).toBeNull();
    });
});
