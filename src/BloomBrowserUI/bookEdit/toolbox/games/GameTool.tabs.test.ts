import { afterEach, describe, expect, it, vi } from "vitest";

// Choosing a game tab (Start, Correct, Wrong, Play) puts the class of that tab on the page's parent,
// which is what shows the tab's items (Games2027.less).

const mocks = vi.hoisted(() => ({
    page: null as HTMLElement | null,
    canvasElementManager: {
        suspendCanvasElementEditing: vi.fn(),
        endGamePlayModeSuspension: vi.fn(),
        checkActiveElementIsVisible: vi.fn(),
        ensureCanvasElementsIntersectParent: vi.fn(),
    },
}));

vi.mock("../../../utils/shared", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/shared")>()),
    getBloomPageElement: () => mocks.page,
}));

vi.mock("../../js/workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../js/workspaceFrames")>()),
    getEditablePageBundleExports: () => ({ showGamePromptDialog: vi.fn() }),
    getToolboxBundleExports: () => undefined,
    tryGetWorkspaceBundleExports: () => undefined,
}));

vi.mock("../canvas/canvasElementPageBridge", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../canvas/canvasElementPageBridge")
    >()),
    getCanvasElementManager: () => mocks.canvasElementManager,
}));

import { setActiveDragActivityTab } from "./GameTool";

const kStartTab = 0;
const kCorrectTab = 1;
const kWrongTab = 2;
const kPlayTab = 3;

function makeScriptedPage(): HTMLElement {
    document.body.innerHTML = `<div><div class="bloom-page" id="game-page"
        data-tool-id="game" data-activity="drag-image-to-target" data-game-script="beans.js"></div></div>`;
    return document.querySelector<HTMLElement>(".bloom-page")!;
}

describe("choosing a game tab", () => {
    afterEach(() => {
        setActiveDragActivityTab(kStartTab);
        document.body.innerHTML = "";
        mocks.page = null;
    });

    // Ending the play of a scripted page takes the classes of its result screens off the page's
    // parent, and they are the classes of these two tabs.
    it.each([
        ["Correct", kCorrectTab, "drag-activity-correct"],
        ["Wrong", kWrongTab, "drag-activity-wrong"],
    ])(
        "straight from Play on a scripted page to %s shows that tab",
        (_name, tab, tabClass) => {
            const page = makeScriptedPage();
            mocks.page = page;
            setActiveDragActivityTab(kPlayTab);
            const classes = page.parentElement!.classList;
            expect(
                classes.contains("drag-activity-play"),
                "test setup: the page is in Play",
            ).toBe(true);

            setActiveDragActivityTab(tab);

            expect(classes.contains(tabClass)).toBe(true);
            expect(classes.contains("drag-activity-play")).toBe(false);
        },
    );
});
