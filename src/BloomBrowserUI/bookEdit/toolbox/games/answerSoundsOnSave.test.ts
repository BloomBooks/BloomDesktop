import { describe, expect, it } from "vitest";
import { removeToolMarkupFromPageClone } from "../toolbox";

// A drag game answer whose GIF is one of Bloom's animations plays that animation's sound. Every
// save makes the copy of the page it writes agree, so a GIF changed without changing game tabs
// (Choose Image) still saves with its own sound; an answer with the author's own picture, or none,
// keeps the sound the author chose. The older quizzes, which have no answer GIFs, are left alone.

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
    it("saves a drag game with the sound its animation brings, keeps the author's own sound, and leaves the live page alone", () => {
        const page = makePage("drag-to-destination", "hedgehog-roll.gif");
        const copy = page.cloneNode(true) as HTMLElement;

        removeToolMarkupFromPageClone(copy);

        expect(copy.getAttribute("data-correct-sound")).toBe(
            "correct_hedgehogRoll.mp3",
        );
        // The page has no wrong-answer animation, so the sound the author chose stays.
        expect(copy.getAttribute("data-wrong-sound")).toBe("my own sound.mp3");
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
