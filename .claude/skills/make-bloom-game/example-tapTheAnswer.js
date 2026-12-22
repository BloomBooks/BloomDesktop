// Tap the answer: each tap is judged at once, with no Check button, and the player tries until it is right.
//
// The page has these elements, by their data-game-role:
//   choice         a small picture beside each answer, such as an empty circle. The right one, or each right
//                  one, also has data-game-value="right"
//   area-of-<n>    any picture whose place belongs to the choice n as well, such as the fish beside its
//                  circle. The choices count from 1, in the order in which they stand on the page
// What is on the Wrong tab shows for a while after each wrong tap, and stops no tap. What is on the Correct
// tab shows after the right one, when the choices that were wrong go away.
// Page settings: {"showCheckButton": false}. The page's own Wrong sound plays at a wrong tap.

const showWrongForMs = 4500;

const css =
    // Bloom hides what is on the Wrong tab until an answer that finishes the page. A wrong tap here does not.
    ".bloom-page .bloom-canvas-element.drag-item-wrong[data-tap-shows] { display: block !important; }" +
    ".drag-item-wrong { pointer-events: none; }" +
    "[data-game-role='choice'], [data-game-role^='area-of-'] { cursor: pointer; }" +
    "[data-tap-gone] { visibility: hidden !important; }" +
    "[data-tap-chosen]::after { content: ''; position: absolute; left: 27%; top: 27%; width: 46%; height: 46%;" +
    " border-radius: 50%; z-index: 10; }" +
    "[data-tap-chosen='wrong']::after { background: #e00000; }" +
    "[data-tap-chosen='right']::after { background: #1a9e6b; }";

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
    };
}

export function startGame(page, host) {
    const choices = Array.from(
        page.querySelectorAll('[data-game-role="choice"]'),
    );
    const wrongTab = Array.from(page.querySelectorAll(".drag-item-wrong"));
    const areasOf = choices.map((_, i) =>
        Array.from(
            page.querySelectorAll('[data-game-role="area-of-' + (i + 1) + '"]'),
        ),
    );

    const style = page.ownerDocument.createElement("style");
    style.textContent = css;
    page.appendChild(style);

    let timer;
    let isFinished = false;
    const hideWrong = () => {
        clearTimeout(timer);
        wrongTab.forEach((e) => e.removeAttribute("data-tap-shows"));
    };

    const choose = (choice) => {
        // A wrong choice keeps its mark, and a second tap on it does nothing.
        if (isFinished || choice.hasAttribute("data-tap-chosen")) {
            return;
        }
        hideWrong();
        if (choice.getAttribute("data-game-value") !== "right") {
            choice.setAttribute("data-tap-chosen", "wrong");
            wrongTab.forEach((e) => e.setAttribute("data-tap-shows", ""));
            timer = setTimeout(hideWrong, showWrongForMs);
            host.playerMovedWrong();
            return;
        }
        isFinished = true;
        choice.setAttribute("data-tap-chosen", "right");
        choices
            .filter((c) => c !== choice)
            .forEach((c) => c.setAttribute("data-tap-gone", ""));
        host.playerAnsweredRight();
    };

    const handleClick = (e) => {
        const isIn = (element) => element.contains(e.target);
        let index = choices.findIndex(isIn);
        if (index < 0) {
            index = areasOf.findIndex((areas) => areas.some(isIn));
        }
        if (index >= 0) {
            choose(choices[index]);
        }
    };
    // In the capture phase, because in Bloom's Play tab a click does not bubble up as far as the page.
    page.addEventListener("click", handleClick, true);
    page.setAttribute("data-tap-ready", ""); // for tests

    return {
        stopGame: () => {
            hideWrong();
            page.removeEventListener("click", handleClick, true);
        },
    };
}
