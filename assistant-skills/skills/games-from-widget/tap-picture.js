// A word shows, and the player taps its picture. The thing then appears in the scene, and somebody says so.
//
// Each task is one word: {"word": 1} is the first. For the word n the page has these elements, by their data-game-role:
//   word-n       the word, a text box on the Correct tab. If it has a recording, the word is spoken when it comes, and again
//                when the player taps the word box
//   scene-n      the thing in its place in the scene, a picture on the Correct tab. A word can lack it. Its data-sound plays
//                when the thing appears
//   sentence-n   what is said when it is there, a text box that can have a recording. A page can lack it
// and these once:
//   word-box     the text box that shows the word. At the start it says how to begin
//   play         the button that starts the game. Its data-sound also plays whenever a word comes
//   sentence-box a rectangle: the place where every sentence shows during play. A page can lack it
// Every picture to tap has the role "choice". In a drawer the reader can also drag it out. Its data-game-value is the number of its word, or 0 when it belongs to none.
//
// The words, the things in the scene and the sentences are on the Correct tab, so the start shows the
// scene without them. This script shows them one by one. They keep their order on the page, so a thing can
// be behind a part of the scene that comes after it.

const css =
    // Bloom hides what is on the Correct tab until an answer. These are the ones that show earlier.
    ".bloom-page .bloom-canvas-element.drag-item-correct[data-tap-shows] { display: block !important; }" +
    // Bloom also puts them in front of everything. In the scene each thing keeps the place that the author gave it.
    ".bloom-page .bloom-canvas-element[data-game-role^='scene-'] { z-index: auto !important; }" +
    "[data-game-role='choice'], [data-game-role='play'] { cursor: pointer; }" +
    "[data-tap-done] { opacity: 0.35; cursor: default !important; }" +
    "[data-tap-arrives] { opacity: 0; }" +
    // After the last word nothing is left to choose, and Play again and Next need the room.
    "[data-tap-over] { opacity: 0 !important; visibility: hidden; transition: opacity 0.5s, visibility 0.5s; }" +
    "[data-tap-fades] { transition: opacity 1s; }" +
    "[data-tap-word] { overflow: hidden; }" +
    "[data-tap-word] p { transition: transform 0.8s ease-out; }" +
    "[data-tap-word='comes'] p { transition: none; transform: translateX(-100%); }";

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
    const sounds = [];
    const later = (action, ms) => timers.push(setTimeout(action, ms));

    const style = page.ownerDocument.createElement("style");
    style.textContent = css;
    page.appendChild(style);

    // The words whose things are in the scene. Bloom puts the page back as the author made it before each
    // task, so the scene is filled again here. Play again starts with the first word and an empty scene.
    const kept = host.keepAcrossTasks();
    if (task.word === 1 || !kept.inScene) {
        kept.inScene = [];
    }
    const show = (element) => element.setAttribute("data-tap-shows", "");
    // Bloom itself fades a used picture in a drawer, or takes it out, as the drawer says.
    const markDone = (word) =>
        choices
            .filter((c) => Number(c.getAttribute("data-game-value")) === word)
            .forEach((c) => {
                if (c.hasAttribute("data-in-drawer") && host.itemWasUsed) {
                    c.setAttribute("data-tap-used", "");
                    host.itemWasUsed(c);
                } else c.setAttribute("data-tap-done", "");
            });
    kept.inScene.forEach((word) => {
        const thing = byRole("scene-" + word);
        if (thing) {
            show(thing);
        }
        markDone(word);
    });

    const playSoundOf = (element) => {
        const name = element.getAttribute("data-sound");
        if (name) {
            const url = host.urlOfBookFile("audio/" + encodeURIComponent(name));
            // On the page, so that Bloom hears when it ends: only then does Next ask for attention.
            const audio = page.ownerDocument.createElement("audio");
            audio.src = url;
            audio.addEventListener("ended", () => audio.remove());
            page.appendChild(audio);
            sounds.push(audio);
            // A browser can refuse to play before the reader has touched the page.
            audio.play().catch(() => audio.remove());
        }
    };

    // A word that needs more room than the box has makes it higher. The page has a drawing of the box, which stays as high as it was,
    // so the text box itself gets the color of the drawing.
    const giveWordRoom = () => {
        const text = wordBox.querySelector(".bloom-visibility-code-on");
        if (!text) return;
        const css = getComputedStyle(text);
        const needed = Array.from(text.children).reduce(
            (h, p) => h + p.offsetHeight,
            parseFloat(css.paddingTop) + parseFloat(css.paddingBottom),
        );
        if (needed <= wordBox.clientHeight) return;
        const bubble = wordBox.getAttribute("data-bubble") || "{}";
        const colors =
            JSON.parse(bubble.replace(/`/g, '"')).backgroundColors || [];
        wordBox.style.background =
            colors.length > 1
                ? "linear-gradient(" + colors.join(", ") + ")"
                : colors[0] || "";
        // Bloom draws the color 3 pixels around the text, inside of the line.
        const line = wordBox.style.boxShadow;
        if (line && colors.length)
            wordBox.style.boxShadow =
                "0 0 0 3px " + colors[colors.length - 1] + ", " + line;
        const most = wordBox.parentElement.clientHeight;
        const top = Math.min(wordBox.offsetTop, most - needed);
        wordBox.style.top = Math.max(0, top) + "px";
        wordBox.style.height = needed + "px";
    };

    // The word slides into its box from the left.
    let isWordShown = false;
    const speakWord = () => host.playRecordingOf(byRole("word-" + task.word));
    const showWord = () => {
        isWordShown = true;
        playButton.style.display = "none";
        const word = host.readTextOf(byRole("word-" + task.word));
        wordBox.querySelectorAll(".bloom-editable").forEach((e) => {
            const paragraph = e.querySelector("p") || e;
            paragraph.textContent = word;
        });
        giveWordRoom();
        wordBox.setAttribute("data-tap-word", "comes");
        wordBox.getBoundingClientRect(); // so that the browser sees the place that the word comes from
        wordBox.setAttribute("data-tap-word", "here");
        later(speakWord, 800);
    };

    let isAnswered = false;
    const choose = (choice) => {
        if (
            isAnswered ||
            choice.hasAttribute("data-tap-done") ||
            choice.hasAttribute("data-tap-used")
        ) {
            return;
        }
        if (
            !isWordShown ||
            Number(choice.getAttribute("data-game-value")) !== task.word
        ) {
            host.playerMovedWrong();
            return;
        }
        isAnswered = true;
        timers.splice(0).forEach(clearTimeout); // a word that waits to be spoken
        host.playerMovedRight();
        kept.inScene.push(task.word);
        markDone(task.word);
        const thing = byRole("scene-" + task.word);
        if (thing) {
            thing.setAttribute("data-tap-arrives", "");
            show(thing);
            thing.getBoundingClientRect();
            thing.setAttribute("data-tap-fades", "");
            thing.removeAttribute("data-tap-arrives");
            // After the sound for a right answer.
            later(() => playSoundOf(thing), 1100);
        }
        const sentence = byRole("sentence-" + task.word);
        if (sentence) {
            const place = byRole("sentence-box");
            if (place) {
                ["left", "top", "width", "height"].forEach(
                    (side) => (sentence.style[side] = place.style[side]),
                );
            }
            show(sentence);
            const text = sentence.querySelector(".bloom-visibility-code-on");
            if (place && text) {
                // No higher than its words need.
                const words = Array.from(text.children);
                const needed = words.reduce((h, p) => h + p.offsetHeight, 8);
                const most = parseFloat(place.style.height);
                sentence.style.height = Math.min(most, needed) + "px";
            }
            // After the sound for a right answer.
            later(() => host.playRecordingOf(sentence), 1100);
        }
        // The tasks are not on the page once Bloom has put it in a game, so the words say which is the last.
        if (!byRole("word-" + (task.word + 1)))
            choices
                .concat(Array.from(page.querySelectorAll(".game-drawer")))
                .forEach((e) => e.setAttribute("data-tap-over", ""));
        host.playerAnsweredRight();
    };

    const handleClick = (e) => {
        if (playButton.contains(e.target)) {
            showWord(); // Bloom itself plays the picture's data-sound.
            return;
        }
        if (wordBox.contains(e.target) && isWordShown && !isAnswered) {
            speakWord();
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
        playSoundOf(playButton);
    }
    page.setAttribute("data-tap-ready", String(task.word)); // for tests

    return {
        // The reader tapped a picture in a drawer, or dragged it out. Bloom then sends no click for it.
        itemWasChosen: (item) => {
            if (choices.indexOf(item) >= 0) choose(item);
        },
        stopGame: () => {
            timers.forEach(clearTimeout);
            sounds.forEach((audio) => {
                audio.pause();
                audio.remove();
            });
            page.removeEventListener("click", handleClick, true);
        },
    };
}
