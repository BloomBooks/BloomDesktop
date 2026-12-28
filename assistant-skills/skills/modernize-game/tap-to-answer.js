// Plays a page of choices the way Bloom's older quizzes and choosing games do: each tap says at once whether
// it is right. There is no Check button and no limit, and a wrong choice stays marked while the reader goes on.
//
// The page has these, which Bloom's Game Tool also uses:
//   game-choice, game-choice-correct   on the choices, and on the right ones
//   data-show-choice-markers="false"   on the page, when the choices are cards without a circle or checkbox
//   shuffleOptions                     in data-game-settings: the choices change places at each start

const kRight = "data-tap-right";
const kWrong = "data-tap-wrong";
// Stronger than Bloom's own rules for a card.
const kCard =
    '.bloom-page[data-activity="multiple-choice"][data-show-choice-markers="false"] .game-choice';
const kPicture = ":not(:has(.bloom-editable))";
const css = `
[data-tap-hidden], .game-finished-buttons { display: none !important; }
.game-choice { cursor: pointer; }
.game-choice[${kWrong}] { opacity: 0.5; }
${kCard}[${kWrong}] { opacity: 1; background-color: var(--game-button-wrong-bg-color); }
${kCard}[${kWrong}] .bloom-editable { color: var(--game-button-wrong-color) !important; }
${kCard}[${kRight}] { background-color: var(--game-button-correct-bg-color); }
${kCard}[${kRight}] .bloom-editable { color: var(--game-button-correct-color) !important; }
${kCard}[${kRight}]${kPicture} { outline: 6px solid var(--game-button-correct-bg-color); }
${kCard}[${kWrong}]${kPicture} { outline: 6px solid var(--game-button-wrong-bg-color); }
`;

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
    };
}

/** A choice counts when the reader can see something in it: words in a language that shows, a picture or a video. */
function isFilled(choice) {
    const boxes = Array.from(choice.querySelectorAll(".bloom-editable"));
    if (!boxes.length) return true;
    return boxes.some(
        (box) =>
            box.classList.contains("bloom-visibility-code-on") &&
            box.textContent.trim(),
    );
}

/** Gives each choice the place of another. */
function shuffle(choices) {
    const places = choices.map((c) => [c.style.left, c.style.top]);
    for (let i = places.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [places[i], places[j]] = [places[j], places[i]];
    }
    choices.forEach((c, i) => {
        [c.style.left, c.style.top] = places[i];
    });
}

export function startGame(page, host) {
    const style = page.ownerDocument.createElement("style");
    style.textContent = css;
    page.appendChild(style);

    const choices = [];
    for (const choice of page.querySelectorAll(".game-choice")) {
        if (isFilled(choice)) choices.push(choice);
        else choice.setAttribute("data-tap-hidden", "");
    }
    const settings = JSON.parse(
        page.getAttribute("data-game-settings") || "{}",
    );
    if (settings.shuffleOptions) shuffle(choices);
    const isRight = (choice) =>
        choice.classList.contains("game-choice-correct");
    let isOver = false;

    function tapped(event) {
        const choice = choices.find((c) => c.contains(event.target));
        if (!choice || isOver) return;
        // Bloom's own way with a choice only selects it, for the Check button.
        event.stopImmediatePropagation();
        event.preventDefault();
        if (!isRight(choice)) {
            choice.setAttribute(kWrong, "");
            host.playerMovedWrong();
            return;
        }
        choice.setAttribute(kRight, "");
        // This fills the circle or the checkbox.
        if (page.getAttribute("data-show-choice-markers") !== "false")
            choice.classList.add("game-choice-selected");
        host.playerMovedRight();
        if (choices.every((c) => !isRight(c) || c.hasAttribute(kRight))) {
            isOver = true;
            host.playerAnsweredRight(); // for the reader's score
        }
    }
    // On the way down, because in Bloom's Play tab a click does not bubble up as far as the page.
    page.addEventListener("click", tapped, true);
    return {
        stopGame: () => page.removeEventListener("click", tapped, true),
    };
}
