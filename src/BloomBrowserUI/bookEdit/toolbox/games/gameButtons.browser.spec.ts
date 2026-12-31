import { afterEach, describe, expect, it } from "vitest";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";

// The buttons at the bottom of a game take the theme's colors. In the browser project because which rule
// wins comes from the real stylesheet.

// What bloom-player's own stylesheet says of Next and Play again, for books that carry an older Games.css.
const kPlayersRule =
    ".drag-activity-play.game-page-finished .game-finished-buttons .game-button { color: var(--game-button-correct-color, black); }";

let added: HTMLElement[] = [];
afterEach(() => {
    added.forEach((e) => e.remove());
    added = [];
});

function showButtons(theme: string) {
    const style = document.createElement("style");
    // The same page in the player has the player's rules too, before or after the book's.
    style.textContent = kPlayersRule + gamesCss + kPlayersRule;
    document.head.append(style);
    const wrapper = document.createElement("div");
    wrapper.className = "drag-activity-play game-page-finished";
    wrapper.innerHTML = `<div class="bloom-page ${theme}">
        <button class="check-button game-button"><img id="stored" src="Check%20Answer%20Symbol.svg"></button>
        <button class="check-button game-button"><img id="inTemplate" src="Check Answer Symbol.svg"></button>
        <button class="check-button game-button"><img id="authors" src="my%20star.svg"></button>
        <div class="game-finished-buttons"><button id="next" class="game-button">Next</button></div>
    </div>`;
    document.body.append(wrapper);
    added.push(style, wrapper);
}

const styleOf = (id: string) => getComputedStyle(document.getElementById(id)!);

describe("the buttons at the bottom of a game", () => {
    it("show Bloom's icons and the words in the theme's control button color", () => {
        showButtons("game-theme-coral-reef");
        const page = document.querySelector<HTMLElement>(".bloom-page")!;
        page.style.setProperty("--game-control-button-color", "rgb(1, 2, 3)");
        for (const id of ["stored", "inTemplate"]) {
            expect(styleOf(id).backgroundColor).toBe("rgb(1, 2, 3)");
            expect(styleOf(id).webkitMaskImage).toContain("data:image/svg");
        }
        expect(styleOf("next").color).toBe("rgb(1, 2, 3)");
    });

    it("leave a picture of the author's alone", () => {
        showButtons("game-theme-coral-reef");
        expect(styleOf("authors").backgroundColor).toBe("rgba(0, 0, 0, 0)");
        expect(styleOf("authors").webkitMaskImage).toBe("none");
        expect(styleOf("authors").objectPosition).toBe("50% 50%");
    });

    it("have white icons and black words on a page with no theme", () => {
        showButtons("");
        expect(styleOf("stored").backgroundColor).toBe("rgb(255, 255, 255)");
        expect(styleOf("next").color).toBe("rgb(0, 0, 0)");
    });
});

describe("the choices of a Multiple Choice page", () => {
    const showChoices = (state: string) => {
        showButtons("game-theme-blue-on-white");
        const page = document.querySelector<HTMLElement>(".bloom-page")!;
        page.parentElement!.className = `drag-activity-play ${state}`;
        page.setAttribute("data-activity", "multiple-choice");
        page.setAttribute("data-show-choice-markers", "false");
        page.innerHTML = `<div class="bloom-canvas">${["right", "wrong"]
            .map(
                (id) =>
                    `<div id="${id}" class="bloom-canvas-element game-choice game-choice-${id === "right" ? "selected" : id}"><div class="bloom-translationGroup"><div class="bloom-editable">word</div></div></div>`,
            )
            .join("")}</div>`;
        // As basePage.css does with every canvas element.
        added[0].textContent +=
            ".bloom-canvas .bloom-canvas-element { border: none !important; }";
    };

    it("have their thin outline, which basePage.css takes from other things on a canvas", () => {
        showChoices("");
        expect(styleOf("right").borderTopWidth).toBe("1px");
    });

    it("without a Check button, show which taps were right and wrong", () => {
        showChoices("game-page-hides-check");
        const backgrounds = ["right", "wrong"].map(
            (id) => styleOf(id).backgroundColor,
        );
        expect(backgrounds).toEqual(["rgb(0, 88, 204)", "rgb(112, 112, 112)"]);
        expect(styleOf("wrong").opacity).toBe("1");
    });
});
