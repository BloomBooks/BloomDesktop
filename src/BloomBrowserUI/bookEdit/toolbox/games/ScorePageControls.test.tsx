import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    added: [] as HTMLElement[],
    // The delays that hold off a save of the page.
    delays: [] as string[],
    // What the page has when a save can go on.
    whenSaved: [] as string[],
}));
vi.mock("../../js/workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../js/workspaceFrames")>()),
    getEditablePageBundleExports: () => ({
        addRequestPageContentDelay: (id: string) => mocks.delays.push(id),
        removeRequestPageContentDelay: (id: string) => {
            mocks.delays.splice(mocks.delays.indexOf(id), 1);
            if (!mocks.delays.length) {
                mocks.whenSaved.push(mocks.added[0].outerHTML);
            }
        },
    }),
}));
vi.mock("../canvas/canvasElementPageBridge", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../canvas/canvasElementPageBridge")
    >()),
    getCanvasElementManager: () => ({
        addCanvasElement: () => {
            document.body.insertAdjacentHTML(
                "beforeend",
                '<div class="bloom-page"><div class="bloom-canvas"><div class="bloom-canvas-element">' +
                    '<div class="bloom-imageContainer"><img src="placeHolder.png"></div></div></div></div>',
            );
            const element = document.querySelector<HTMLElement>(
                ".bloom-canvas-element",
            )!;
            mocks.added.push(element);
            return element;
        },
        adjustCanvasElementOrdering: () => {},
        putInDrawerUnderDrop: () => {},
    }),
}));
vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    // The book has another file with the plain name.
    postJsonAsync: async (_url: string, data: { file: string }) => ({
        data: "2-" + data.file,
    }),
}));

import { NumberOfScorePictures, ScorePagePalette } from "./ScorePageControls";

const roots: { unmount: () => void }[] = [];

const show = (canvas: string) => {
    const page = document.createElement("div");
    page.innerHTML = canvas;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(<NumberOfScorePictures page={page} />));
    return { page, container };
};

afterEach(() => {
    act(() => roots.splice(0).forEach((root) => root.unmount()));
    document.body.innerHTML = "";
});

describe("NumberOfScorePictures", () => {
    it("changes the pictures that show the score, and no others", () => {
        const { page, container } = show(
            '<div id="score" data-repeat="points" data-repeat-of="mostPoints"></div>' +
                '<div id="round" data-repeat="round" data-repeat-of="rounds"></div>',
        );

        act(() => {
            container
                .querySelector('[role="combobox"]')!
                .dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true, button: 0 }),
                );
        });
        act(() =>
            document
                .querySelector<HTMLElement>('[role="option"][data-value="3"]')!
                .click(),
        );

        const getNumber = (id: string) =>
            page.querySelector("#" + id)!.getAttribute("data-repeat-of");
        expect(getNumber("score")).toBe("3");
        expect(getNumber("round")).toBe("rounds");
    });

    it("shows nothing on a page without such a picture", () => {
        expect(show("<div></div>").container.innerHTML).toBe("");
    });
});

describe("ScorePagePalette", () => {
    beforeEach(() => {
        mocks.added.length = mocks.delays.length = mocks.whenSaved.length = 0;
        // jsdom does not have these.
        HTMLImageElement.prototype.decode = () => Promise.resolve();
        vi.spyOn(window, "focus").mockImplementation(() => {});
    });

    it.each([
        ["palette-score-picture", "2-star.svg", "points"],
        ["palette-menu", "2-game-menu.svg", null],
    ])(
        "holds off a save until %s has its picture",
        async (testId, picture, repeat) => {
            const container = document.createElement("div");
            document.body.appendChild(container);
            const root = createRoot(container);
            roots.push(root);
            act(() => root.render(<ScorePagePalette />));
            const drop = new Event("dragend", { bubbles: true });
            Object.defineProperty(drop, "dataTransfer", {
                value: { items: [] },
            });

            container
                .querySelector(`[data-testid="${testId}"]`)!
                .dispatchEvent(drop);
            expect(mocks.delays).not.toEqual([]);

            await vi.waitFor(() => expect(mocks.delays).toEqual([]));
            expect(mocks.whenSaved).toHaveLength(1);
            const saved = document.createElement("div");
            saved.innerHTML = mocks.whenSaved[0];
            expect(saved.querySelector("img")!.getAttribute("src")).toBe(
                picture,
            );
            expect(saved.firstElementChild!.getAttribute("data-repeat")).toBe(
                repeat,
            );
        },
    );
});
