// Questions whose answers the player types. Each rectangle with data-game-role "answer" is a place to type
// in, and its data-game-value is the right answer: a number, or a word. Capitals, accents and spaces at
// either end do not matter, and "03" is as good as "3". Several right answers have "|" between them, as in
// "colour|color", and "0|" may also be left empty.

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}

const plain = (text) =>
    text
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/^0+(?=\d)/, "");

// Puts a box to type in over a rectangle of the page.
function addInput(place, onInput) {
    const input = place.ownerDocument.createElement("input");
    const isNumber = /^[\d|]+$/.test(place.getAttribute("data-game-value"));
    input.type = "text";
    input.setAttribute("inputmode", isNumber ? "numeric" : "text");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("spellcheck", "false");
    input.style.cssText =
        "position:absolute;left:0;top:0;width:100%;height:100%;box-sizing:border-box;margin:0;padding:0 8px;" +
        "border:0;background:transparent;color:var(--game-text-color);font-family:inherit;font-size:" +
        Math.round(place.offsetHeight * 0.55) +
        "px";
    input.addEventListener("input", onInput);
    // The arrow keys move in the box, and do not turn the page.
    input.addEventListener("keydown", (e) => e.stopPropagation());
    place.appendChild(input);
    return input;
}

export function startGame(page, host) {
    const answers = Array.from(
        page.querySelectorAll('[data-game-role="answer"]'),
    ).map((place) => ({
        input: addInput(place, () => enableCheckWhenAllAreFilled()),
        rights: place.getAttribute("data-game-value").split("|").map(plain),
    }));
    const enableCheckWhenAllAreFilled = () =>
        host.enableCheckButton(
            answers.every(
                (a) => a.input.value.trim() !== "" || a.rights.indexOf("") >= 0,
            ),
        );
    enableCheckWhenAllAreFilled();
    return {
        isPlayersAnswerRight: () => {
            answers.forEach((a) => a.input.blur());
            return answers.every(
                (a) => a.rights.indexOf(plain(a.input.value)) >= 0,
            );
        },
        // Giving this function is what lets Try Again leave what the player typed.
        removeWhatCheckShowed: () => {},
    };
}
