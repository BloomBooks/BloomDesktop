import { describe, expect, it } from "vitest";
import { removeToolMarkupFromPageClone } from "../toolbox";

// A drag game's answer sounds are the ones that come with its answer GIFs. Every save makes the
// copy of the page it writes agree, so a GIF changed without changing game tabs (Choose Image,
// deleting it) still saves with its own sound. The older quizzes, which have no answer GIFs and
// keep their sound menus, are left alone.

function makePage(activity: string, correctGif: string): HTMLElement {
    document.body.innerHTML = `<div class="bloom-page" data-activity="${activity}"
        data-correct-sound="correct_yay_pixabay.webm" data-wrong-sound="my own sound.mp3">
        <div class="bloom-canvas">
            <div class="bloom-canvas-element bloom-gif drag-item-correct"><div class="bloom-imageContainer"><img src="${correctGif}"></div></div>
        </div>
    </div>`;
    return document.body.querySelector<HTMLElement>(".bloom-page")!;
}

describe("saving a game page", () => {
    it("saves a drag game with the sounds that come with its GIFs, and leaves the live page alone", () => {
        const page = makePage("drag-to-destination", "hedgehog-roll.gif");
        const copy = page.cloneNode(true) as HTMLElement;

        removeToolMarkupFromPageClone(copy);

        expect(copy.getAttribute("data-correct-sound")).toBe(
            "correct_hedgehogRoll.mp3",
        );
        // The page has no wrong-answer GIF, so it plays Bloom's default wrong sound.
        expect(copy.hasAttribute("data-wrong-sound")).toBe(false);
        expect(page.getAttribute("data-correct-sound")).toBe(
            "correct_yay_pixabay.webm",
        );
    });

    it("keeps the sounds an older quiz page's author chose", () => {
        const page = makePage("simple-dom-choice", "hedgehog-roll.gif");
        const copy = page.cloneNode(true) as HTMLElement;

        removeToolMarkupFromPageClone(copy);

        expect(copy.getAttribute("data-correct-sound")).toBe(
            "correct_yay_pixabay.webm",
        );
        expect(copy.getAttribute("data-wrong-sound")).toBe("my own sound.mp3");
    });
});
