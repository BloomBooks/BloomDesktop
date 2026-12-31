import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { buildCanvasElementControlRegistryContext } from "./buildCanvasElementControlRegistryContext";
import { canvasElementControlRegistry } from "./canvasElementControlRegistry";
import { getMenuSections } from "./canvasControlResolution";
import { setGamesInThisFrame } from "../games/gamesOfBook";

// Tests for the "Game value" submenu of a picture (repeatedPictures.ts).

function makePicture(pageAttributes: Record<string, string>): HTMLElement {
    document.body.innerHTML = `<div class="bloom-page"><div class="bloom-canvas"><div class="bloom-canvas-element">
        <div class="bloom-imageContainer"><img src="star.svg"></div></div></div></div>`;
    const page = document.querySelector(".bloom-page")!;
    Object.entries(pageAttributes).forEach(([name, value]) =>
        page.setAttribute(name, value),
    );
    return document.querySelector<HTMLElement>(".bloom-canvas-element")!;
}

function getGameValueRow(picture: HTMLElement) {
    const ctx = buildCanvasElementControlRegistryContext(picture);
    const row = getMenuSections(canvasElementControlRegistry.image, ctx, {
        closeMenu: () => {},
    })
        .flat()
        .find((item) => item.control.id === "gameValue")?.menuRow;
    return { ctx, row };
}

const gamePage = {
    id: "page",
    "data-game": "g",
    "data-game-script": "count.js",
};
beforeEach(() =>
    setGamesInThisFrame({
        g: {
            name: "Game",
            settings: {},
            levels: [
                {
                    id: "l",
                    rounds: [{ values: { howMany: 3, word: { en: "cat" } } }],
                },
            ],
        },
    }),
);

describe("Game value menu of a picture", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    test("is not on a page that has nothing to do with a game", () => {
        expect(getGameValueRow(makePicture({})).row).toBeUndefined();
    });

    test("offers the numbers of the rounds, and not their words", () => {
        const { row } = getGameValueRow(makePicture(gamePage));
        const labels = row!.subMenuItems!.map((item) => item.englishLabel);
        expect(labels).toContain("howMany");
        expect(labels).not.toContain("word");
        expect(row!.subLabel).toBe("None");
    });

    test("choosing a way sets it, and choosing None removes it", () => {
        const picture = makePicture(gamePage);
        const choose = (label: string) => {
            const { ctx, row } = getGameValueRow(picture);
            void row!
                .subMenuItems!.find((item) => item.englishLabel === label)!
                .onSelect(ctx, { closeMenu: () => {} });
        };
        choose("Score, out of 5 pictures");
        expect(picture.getAttribute("data-repeat")).toBe("points");
        expect(picture.getAttribute("data-repeat-of")).toBe("5");
        expect(getGameValueRow(picture).row!.subLabel).toBe(
            "Score, out of 5 pictures",
        );
        choose("None");
        expect(picture.hasAttribute("data-repeat")).toBe(false);
        expect(picture.hasAttribute("data-repeat-of")).toBe(false);
    });
});
