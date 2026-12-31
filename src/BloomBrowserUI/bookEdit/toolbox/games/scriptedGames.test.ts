import { describe, expect, test } from "vitest";
import { buildCanvasElementControlRegistryContext } from "../canvas/buildCanvasElementControlRegistryContext";
import { canvasElementControlRegistry } from "../canvas/canvasElementControlRegistry";
import {
    getMenuSections,
    getToolbarItems,
} from "../canvas/canvasControlResolution";
import { IControlRuntime } from "../canvas/canvasControlTypes";
import { getWhatGameScriptUses } from "./scriptedGames";

// On the page of a scripted game, the author can delete and duplicate only what the script does not need.

const runtime = { closeMenu: () => {} } as IControlRuntime;

// Makes a picture on a drag game page and returns which of its commands show, and whether each is enabled.
function getCommands(
    attributes: Record<string, string>,
    script: string | undefined,
) {
    const page = document.createElement("div");
    page.className = "bloom-page";
    page.setAttribute("data-tool-id", "game");
    page.setAttribute("data-activity", "drag-image-to-target");
    if (script) page.setAttribute("data-game-script", script);
    page.innerHTML = `<div class="bloom-canvas"><div class="bloom-canvas-element"><div class="bloom-imageContainer"><img src="hat.png"></div></div></div>`;
    const element = page.querySelector<HTMLElement>(".bloom-canvas-element")!;
    Object.entries(attributes).forEach(([name, value]) =>
        element.setAttribute(name, value),
    );
    const ctx = buildCanvasElementControlRegistryContext(element);
    const configuration = canvasElementControlRegistry[ctx.elementType];
    const menu = new Map(
        getMenuSections(configuration, ctx, runtime)
            .flat()
            .map((item) => [item.control.id as string, item.enabled]),
    );
    const toolbar = new Map(
        getToolbarItems(configuration, ctx, runtime).flatMap((item) =>
            "control" in item
                ? [[item.control.id as string, item.enabled] as const]
                : [],
        ),
    );
    return { menu, toolbar };
}

describe("the commands for an object of a scripted game", () => {
    test.each([
        ["with a role", { "data-game-role": "cap" }],
        ["that is a piece to drag", { "data-draggable-id": "bean" }],
    ])(
        "an object %s can be neither deleted nor duplicated",
        (_, attributes) => {
            const { menu, toolbar } = getCommands(attributes, "caps.js");
            for (const commands of [menu, toolbar]) {
                expect(commands.get("delete")).toBe(false);
                expect(commands.get("duplicate")).toBe(false);
            }
            expect(menu.get("chooseImage")).toBe(true);
        },
    );

    test("an object that the author added can be deleted and duplicated, but not made a piece to drag", () => {
        const { menu, toolbar } = getCommands({}, "caps.js");
        for (const commands of [menu, toolbar]) {
            expect(commands.get("delete")).toBe(true);
            expect(commands.get("duplicate")).toBe(true);
        }
        expect(menu.has("toggleDraggable")).toBe(false);
    });

    test("on a game page without a script nothing is held back", () => {
        const { menu } = getCommands({ "data-game-role": "cap" }, undefined);
        expect(menu.get("delete")).toBe(true);
        expect(menu.get("duplicate")).toBe(true);
        expect(menu.has("toggleDraggable")).toBe(true);
    });
});

test("a page says what its script uses in a list with spaces", () => {
    const page = document.createElement("div");
    expect(getWhatGameScriptUses(page)).toEqual([]);
    page.setAttribute("data-game-script-uses", " theme  allowTriesPerTask ");
    expect(getWhatGameScriptUses(page)).toEqual(["theme", "allowTriesPerTask"]);
});
