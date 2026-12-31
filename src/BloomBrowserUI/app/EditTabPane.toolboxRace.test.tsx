import { act } from "react";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// When the Edit tab becomes active, EditTabPane asks Bloom for editView/frameSources. Each test
// holds that answer back and gives it when the test chooses, as a slow Bloom (a big book, a slow
// computer) would.
const mocks = vi.hoisted(() => ({
    answerFrameSources: undefined as
        | ((result: { data: unknown }) => void)
        | undefined,
}));

vi.mock("../utils/bloomApi", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../utils/bloomApi")>();
    return {
        ...actual,
        get: (url: string, callback: (result: { data: unknown }) => void) => {
            if (url === "editView/frameSources") {
                mocks.answerFrameSources = callback;
            }
        },
    };
});
vi.mock("../bookEdit/js/pageFrame", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../bookEdit/js/pageFrame")>()),
    createPageFrame: () => document.createElement("iframe"),
    numberPageLoad: vi.fn(),
}));
vi.mock("../bookEdit/js/pageViewSettings", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../bookEdit/js/pageViewSettings")
    >()),
    takePageViewSettingsFromBloom: vi.fn(),
}));
vi.mock("../bookEdit/js/AbovePageControls", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../bookEdit/js/AbovePageControls")
    >()),
    AbovePageControls: () => null,
}));
vi.mock("../bookEdit/workspaceRoot", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("../bookEdit/workspaceRoot")>();
    return { ...actual, prepareForPageLoad: vi.fn() };
});

import { EditTabPane } from "./EditTabPane";
import {
    setToolboxIsShowing,
    toggleToolbox,
    toolboxIsShowing,
} from "../bookEdit/workspaceRoot";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    mocks.answerFrameSources = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const frameSourcesSayingToolboxIs = (showing: boolean) => ({
    data: {
        pageListSrc: "about:blank",
        pageSrc: "about:blank",
        toolboxSrc: "about:blank",
        toolboxIsShowing: showing,
        pageViewSettings: "",
    },
});

describe("EditTabPane, while Bloom has not yet answered editView/frameSources", () => {
    it("keeps the toolbox open when the person opened it before the answer came (BL-17683)", () => {
        // The book saved its toolbox as hidden, and the last visit to the Edit tab left it so.
        setToolboxIsShowing(false);
        act(() => {
            root.render(React.createElement(EditTabPane, { active: true }));
        });
        expect(mocks.answerFrameSources).toBeDefined();

        // The person clicks the Tools tab (SideTabs calls toggleToolbox) before Bloom answers.
        act(() => toggleToolbox());
        expect(toolboxIsShowing()).toBe(true);

        // Bloom's answer still carries the visibility that the book saved before the click.
        act(() =>
            mocks.answerFrameSources!(frameSourcesSayingToolboxIs(false)),
        );

        expect(toolboxIsShowing()).toBe(true);
    });

    it("keeps the toolbox shut when the person shut it before the answer came (BL-17683)", () => {
        setToolboxIsShowing(true);
        act(() => {
            root.render(React.createElement(EditTabPane, { active: true }));
        });

        act(() => toggleToolbox());
        expect(toolboxIsShowing()).toBe(false);

        act(() => mocks.answerFrameSources!(frameSourcesSayingToolboxIs(true)));

        expect(toolboxIsShowing()).toBe(false);
    });

    it("takes the book's saved visibility when the person did nothing before the answer came", () => {
        setToolboxIsShowing(true);
        act(() => {
            root.render(React.createElement(EditTabPane, { active: true }));
        });

        act(() =>
            mocks.answerFrameSources!(frameSourcesSayingToolboxIs(false)),
        );

        expect(toolboxIsShowing()).toBe(false);
    });
});
