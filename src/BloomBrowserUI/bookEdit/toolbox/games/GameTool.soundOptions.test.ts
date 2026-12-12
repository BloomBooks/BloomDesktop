import { describe, expect, it } from "vitest";
import { getSoundOptions } from "./GameTool";

// The Game tool's sound menus list Bloom's sounds for an answer. An answer animation's own sound
// comes only with that animation, so the menus leave it out; the sounds they have always offered
// stay, including the ones the flowers and sad face bring.

describe("getSoundOptions", () => {
    it("leaves out the sounds that belong to an answer animation alone", () => {
        const files = [
            "correct_alienSparklers.mp3",
            "correct_tada-fanfare-a_pixabay.webm",
            "correct_yay_pixabay.webm",
        ];

        const ids = getSoundOptions(
            "correct",
            files,
            "default",
            "Default",
            "None",
            "Choose...",
        ).map((option) => option.id);

        expect(ids).toEqual([
            "default",
            "none",
            "correct_tada-fanfare-a_pixabay.webm",
            "correct_yay_pixabay.webm",
            "choose",
        ]);
    });
});
