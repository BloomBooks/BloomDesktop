// Play an Order Words page, in either player.
//
// `mouse page` is the Playwright page that has the mouse, and `page` is a locator of the .bloom-page:
// - in bloom-player, `p` from openBook().show() and book.shown(p) (playerShots.mjs);
// - in Bloom's Play tab, b.page from openBook() and pageFrame(b.page).locator(".bloom-page").first()
//   (bloomGame.mjs), after gameTab(b.page, "Play").
//
//   const game = orderWords(p, book.shown(p));
//   await game.drag(0, 4);      // the first word to the place of the fifth
//   await game.arrange();       // every sentence in its right order
//   console.log(await game.words());

export function orderWords(mousePage, page) {
    const sentences = page.locator(".drag-item-random-sentence");
    const tilesOf = (sentence) =>
        sentence.locator(".drag-item-order-word").filter({ visible: true });
    const wordsOf = (sentence) =>
        tilesOf(sentence).evaluateAll((tiles) =>
            tiles.map((tile) => tile.textContent),
        );
    // Drop the word 5 pixels inside the far edge of the tile that it takes the place of, so that the
    // pointer is still over that tile once it has moved aside. The words move in an animation of 200
    // ms, during which the game ignores the pointer, and nothing says when it ends.
    const dragIn = async (sentence, from, to) => {
        const tiles = tilesOf(sentence);
        const start = await tiles.nth(from).boundingBox();
        const end = await tiles.nth(to).boundingBox();
        const x = to < from ? end.x + 5 : end.x + end.width - 5;
        const y = end.y + end.height / 2;
        await mousePage.mouse.move(
            start.x + start.width / 2,
            start.y + start.height / 2,
        );
        await mousePage.mouse.down();
        await mousePage.mouse.move(x, y, { steps: 12 });
        await mousePage.waitForTimeout(250);
        await mousePage.mouse.move(to < from ? x + 1 : x - 1, y);
        await mousePage.waitForTimeout(250);
        await mousePage.mouse.up();
        await mousePage.waitForTimeout(250);
    };
    return {
        /** The words of sentence n, in the order that the player sees. */
        words: (n = 0) => wordsOf(sentences.nth(n)),
        /** Drag a word of sentence n to the place of another. */
        drag: (from, to, n = 0) => dragIn(sentences.nth(n), from, to),
        /** Put every sentence in its right order, one drag at a time. */
        arrange: async () => {
            for (const sentence of await sentences.all()) {
                const right = (
                    await sentence.getAttribute("data-answer")
                ).split(" ");
                // A drag can land one place off, so go on until nothing is out of place.
                for (let tries = 0; ; tries++) {
                    const now = await wordsOf(sentence);
                    const wrong = now.findIndex((w, i) => w !== right[i]);
                    if (wrong < 0) break;
                    if (tries === 3 * right.length)
                        throw new Error(`could not arrange ${now.join(" ")}`);
                    await dragIn(
                        sentence,
                        now.indexOf(right[wrong], wrong),
                        wrong,
                    );
                }
            }
        },
    };
}
