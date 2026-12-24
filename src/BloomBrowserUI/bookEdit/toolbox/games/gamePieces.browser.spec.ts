import { afterEach, describe, expect, it } from "vitest";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";

// Puzzle pieces are drawn by gamePieces.less. In the browser project because which rule wins, and whether
// a picture in a mask or a background is one that the browser accepts, come from the real stylesheet.

let wrapper: HTMLElement | undefined;
let style: HTMLStyleElement | undefined;

afterEach(() => {
    wrapper?.remove();
    style?.remove();
});

function showPieces(states: string) {
    style = document.createElement("style");
    style.textContent = gamesCss;
    document.head.appendChild(style);
    wrapper = document.createElement("div");
    wrapper.className = states;
    wrapper.innerHTML = `<div class="bloom-page game-theme-blue-on-white" data-activity="drag-image-to-target"><div class="bloom-canvas">
        <div id="card" class="bloom-canvas-element game-piece-knob"></div>
        <div id="target" class="game-piece-notch" data-target-of="a"></div>
        <div id="plain" data-target-of="b"></div>
        <div id="tile" class="bloom-canvas-element draggable-text game-piece-notch" data-draggable-id="a"></div>
    </div></div>`;
    document.body.appendChild(wrapper);
}

function styleOf(id: string, pseudo?: string) {
    return getComputedStyle(document.getElementById(id)!, pseudo);
}

const kTransparent = "rgba(0, 0, 0, 0)";

describe("puzzle pieces", () => {
    it("show the author the outline of the place on the Start tab", () => {
        showPieces("drag-activity-start");
        expect(styleOf("target", "::before").display).not.toBe("none");
        expect(styleOf("target").borderBottomColor).not.toBe(kTransparent);
    });

    it.each([
        ["drag-activity-play"],
        ["drag-activity-play drag-activity-wrong"],
        ["drag-activity-correct"],
    ])("show no outline of the place in %s", (states) => {
        showPieces(states);
        expect(styleOf("target", "::before").display).toBe("none");
        expect(styleOf("target").borderBottomColor).toBe(kTransparent);
        // A piece lands inside the border, so an unseen border must still take its room.
        expect(styleOf("target").borderBottomWidth).toBe("2px");
        // A target that is no puzzle piece still shows.
        expect(styleOf("plain").borderBottomColor).not.toBe(kTransparent);
    });

    it("cut the notch and the knob, and color both from the theme", () => {
        showPieces("drag-activity-play");
        const tile = styleOf("tile", "::before");
        const knob = styleOf("card", "::after");
        expect(tile.webkitMaskImage).toContain("url(");
        expect(knob.webkitMaskImage).toContain("url(");
        expect(tile.backgroundColor).toBe("rgb(0, 88, 204)");
        expect(knob.backgroundColor).toBe(tile.backgroundColor);
        // The page has to show through the notch.
        expect(styleOf("tile").backgroundColor).toBe(kTransparent);
    });
});
