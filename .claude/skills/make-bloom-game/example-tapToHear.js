// A page that speaks and judges nothing: words, or whole sentences, that the player taps to hear.
//
// Each element with data-game-role "word" is a text box with a recording, which a tap plays.
// For a word that the player writes down before seeing it, the page also has
//   "hear-word"  one or more elements that, when tapped, play the word. The page can then have only one word
//   "cover"      a picture over the word, which fades away when tapped. Bloom draws words in front of
//                every picture, so its style needs a z-index, such as 2000.
// Every other sound of the page, such as that of a letter's picture, is its "Play when touched" sound.

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
        judgesAnswers: false,
    };
}

export function startGame(page, host) {
    const listeners = [];
    const onTap = (role, action) =>
        page
            .querySelectorAll('[data-game-role="' + role + '"]')
            .forEach((element) => {
                const listener = (e) => {
                    // Without this, bloom-player would also take the tap as one that shows its toolbar.
                    e.preventDefault();
                    e.stopPropagation();
                    action(element);
                };
                element.style.cursor = "pointer";
                element.addEventListener("click", listener);
                listeners.push(() =>
                    element.removeEventListener("click", listener),
                );
            });

    onTap("word", (word) => host.playRecordingOf(word));
    onTap("hear-word", () =>
        host.playRecordingOf(page.querySelector('[data-game-role="word"]')),
    );
    onTap("cover", (cover) => {
        cover.style.transition = "opacity 0.5s";
        cover.style.opacity = "0";
        // From now on a tap reaches the word.
        cover.style.pointerEvents = "none";
    });
    return {
        stopGame: () => listeners.forEach((remove) => remove()),
    };
}
