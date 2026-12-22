// Read a word, and tap its picture: the produce then stands on the market table, and the girl says so.
//
// Each task is one word: {"word": 1} is the first. For the word n the page has these elements, by their
// data-game-role:
//   word-n       the word, a text box
//   table-n      the produce on the table, a picture
//   sentence-n   what the girl says when it is there, a text box that can have a recording
// and these once:
//   word-box     the text box that shows the word to read. At the start it says how to begin
//   play         the picture that starts the game. Its data-sound also plays whenever a word comes
// Every picture to tap has the role "choice". Its data-game-value is the number of its word, or 0 when it
// belongs to none.
//
// The words, the produce on the table and the sentences are on the Correct tab, so the start shows an
// empty table. This script shows them one by one.

const css =
    // Bloom hides what is on the Correct tab until an answer. These are the ones that show earlier.
    ".bloom-page .bloom-canvas-element.drag-item-correct[data-market-shows] { display: block !important; }" +
    "[data-game-role='choice'], [data-game-role='play'] { cursor: pointer; }" +
    "[data-market-done] { opacity: 0.35; cursor: default !important; }" +
    "[data-market-arrives] { opacity: 0; }" +
    "[data-market-fades] { transition: opacity 1s; }" +
    "[data-market-word] { overflow: hidden; }" +
    "[data-market-word] p { transition: transform 0.8s ease-out; }" +
    "[data-market-word='comes'] p { transition: none; transform: translateX(-100%); }";

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: { word: "number" },
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
    };
}

export function startGame(page, host, task) {
    const byRole = (role) =>
        page.querySelector('[data-game-role="' + role + '"]');
    const wordBox = byRole("word-box");
    const playButton = byRole("play");
    const choices = Array.from(
        page.querySelectorAll('[data-game-role="choice"]'),
    );
    const timers = [];
    const later = (action, ms) => timers.push(setTimeout(action, ms));

    const style = page.ownerDocument.createElement("style");
    style.textContent = css;
    page.appendChild(style);

    // The words whose produce is on the table. Bloom puts the page back as the author made it before each
    // task, so the table is filled again here. Play again starts with the first word and an empty table.
    const kept = host.keepAcrossTasks();
    if (task.word === 1 || !kept.onTable) {
        kept.onTable = [];
    }
    const show = (element) => element.setAttribute("data-market-shows", "");
    const markDone = (word) =>
        choices
            .filter((c) => Number(c.getAttribute("data-game-value")) === word)
            .forEach((c) => c.setAttribute("data-market-done", ""));
    kept.onTable.forEach((word) => {
        show(byRole("table-" + word));
        markDone(word);
    });

    const playSoundOfWord = () => {
        const name = playButton.getAttribute("data-sound");
        if (name) {
            const url = host.urlOfBookFile("audio/" + encodeURIComponent(name));
            const sound = new Audio(url);
            // A browser can refuse to play before the reader has touched the page.
            sound.play().catch(() => {});
        }
    };

    // The word slides into its box from the left.
    let isWordShown = false;
    const showWord = () => {
        isWordShown = true;
        playButton.style.display = "none";
        const word = host.readTextOf(byRole("word-" + task.word));
        wordBox.querySelectorAll(".bloom-editable").forEach((e) => {
            const paragraph = e.querySelector("p") || e;
            paragraph.textContent = word;
        });
        wordBox.setAttribute("data-market-word", "comes");
        wordBox.getBoundingClientRect(); // so that the browser sees the place that the word comes from
        wordBox.setAttribute("data-market-word", "here");
    };

    const choose = (choice) => {
        if (choice.hasAttribute("data-market-done")) {
            return;
        }
        if (
            !isWordShown ||
            Number(choice.getAttribute("data-game-value")) !== task.word
        ) {
            host.playerMovedWrong();
            return;
        }
        host.playerMovedRight();
        kept.onTable.push(task.word);
        markDone(task.word);
        const produce = byRole("table-" + task.word);
        produce.setAttribute("data-market-arrives", "");
        show(produce);
        produce.getBoundingClientRect();
        produce.setAttribute("data-market-fades", "");
        produce.removeAttribute("data-market-arrives");
        const sentence = byRole("sentence-" + task.word);
        show(sentence);
        host.playerAnsweredRight();
        // After the sound for a right answer.
        later(() => host.playRecordingOf(sentence), 1100);
    };

    const handleClick = (e) => {
        if (playButton.contains(e.target)) {
            showWord(); // Bloom itself plays the picture's data-sound.
            return;
        }
        const choice = choices.find((c) => c.contains(e.target));
        if (choice) {
            choose(choice);
        }
    };
    // In the capture phase, because in Bloom's Play tab a click does not bubble up as far as the page.
    page.addEventListener("click", handleClick, true);

    if (task.word > 1) {
        // The player has just pressed Next.
        showWord();
        playSoundOfWord();
    }
    page.setAttribute("data-market-ready", String(task.word)); // for tests

    return {
        stopGame: () => {
            timers.forEach(clearTimeout);
            page.removeEventListener("click", handleClick, true);
        },
    };
}
