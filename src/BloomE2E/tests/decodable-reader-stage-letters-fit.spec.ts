// The Decodable Stages tab of the Decodable Reader's "Set Up Stages" dialog offers the
// collection's alphabet as a grid of letter buttons, beside the panel of matching words. In a
// Bloom window about 1000px wide (the size the nightly runner gives Bloom, and a laptop with
// display scaling), the column that holds the grid is narrower than seven buttons. Every letter
// must still be whole and clickable there, so a person can add any letter to a stage. (BL-17343)

import { expect, test } from "../fixtures/bloomTest";
import { setViewportSize } from "../fixtures/viewport";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    enableDecodableReaderTool,
    openDecodableStagesSetup,
    openReaderSetupTab,
    setAlphabetLetters,
} from "../helpers/readerSetup";
import { slowed } from "../fixtures/slowMode";

const ALPHABET =
    "a b c ch d e f g h i j k l m n ng o p q r s sh t th u v w x y z";

test.use({
    collectionSpec: { name: "decodable-stage-letters-fit", languages: ["en"] },
});

test("every letter of the stage grid can be clicked in a narrow window", async ({
    page,
}) => {
    await setViewportSize(page, { width: 1008, height: 681 });
    await makeBookFromTemplate(page, "Basic Book");
    await enableDecodableReaderTool(page);
    await openDecodableStagesSetup(page);
    await openReaderSetupTab(page, "letters");
    await setAlphabetLetters(page, ALPHABET);
    await openReaderSetupTab(page, "stages");

    const letters = ALPHABET.split(" ");
    const buttons = page.locator('[data-testid^="reader-setup-letter-"]');
    await expect(buttons).toHaveCount(letters.length, {
        timeout: slowed(30000),
    });

    // For each button, scrolled into view as a person would scroll to it, whether what a click
    // lands on, near its left and right edges, is the button itself. A button that runs under
    // the matching words panel loses its right edge, and one below a column that cannot scroll
    // never comes into view.
    const unreachable = await buttons.evaluateAll((all) =>
        all
            .filter((button) => {
                button.scrollIntoView({ block: "nearest", inline: "nearest" });
                const box = button.getBoundingClientRect();
                const y = box.top + box.height / 2;
                return [box.left + 3, box.right - 3].some((x) => {
                    const hit = document.elementFromPoint(x, y);
                    return !hit || !button.contains(hit);
                });
            })
            .map((button) => button.textContent?.trim() ?? ""),
    );
    expect(
        unreachable,
        "These letter buttons are hidden, wholly or partly, under something else in the Set Up " +
            "Stages dialog, so a click near their edge misses them.",
    ).toEqual([]);
});
