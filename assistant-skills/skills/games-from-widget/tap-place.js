// A question that the reader answers by tapping places in a picture, such as the two ends of a line. Each tap puts a mark there, a
// tap on a mark takes it away, and Check looks whether the marks are on the right places.
//
// The elements of the page, by their data-game-role:
//   picture   the picture to tap
//   place     a rectangle over each right place. The author sees and moves it on the Start tab, and the reader never sees it
// {"marks": 2} in the page's task is how many marks there can be.

const css =
    "[data-game-role='place'] { opacity: 0 !important; pointer-events: none; }" +
    "[data-game-role='picture'] { cursor: crosshair; }" +
    ".tap-place-mark { position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px; border: 4px solid #d8261c;" +
    " border-radius: 50%; box-sizing: border-box; background: rgba(255, 255, 255, 0.5); cursor: pointer; z-index: 2000; }";

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: { marks: "number" },
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}

export function startGame(page, host, task) {
    const all = (role) =>
        Array.from(page.querySelectorAll('[data-game-role="' + role + '"]'));
    const pictures = all("picture");
    const places = all("place");
    const style = page.ownerDocument.createElement("style");
    style.textContent = css;
    page.appendChild(style);
    let marks = [];
    const showCheck = () => host.enableCheckButton(marks.length > 0);
    showCheck();

    const handleClick = (e) => {
        const old = marks.find((mark) => mark.element === e.target);
        if (old) {
            old.element.remove();
            marks = marks.filter((mark) => mark !== old);
            showCheck();
            return;
        }
        const picture = pictures.find((p) => p.contains(e.target));
        if (!picture || marks.length >= task.marks) return;
        // The page can be shown larger or smaller than it is.
        const canvas = picture.parentElement;
        const box = canvas.getBoundingClientRect();
        const scale = box.width / canvas.offsetWidth;
        const x = (e.clientX - box.left) / scale;
        const y = (e.clientY - box.top) / scale;
        const element = page.ownerDocument.createElement("div");
        element.className = "tap-place-mark";
        element.style.left = x + "px";
        element.style.top = y + "px";
        canvas.appendChild(element);
        marks.push({ element, x, y });
        showCheck();
    };
    // In the capture phase, because in Bloom's Play tab a click does not bubble up as far as the page.
    page.addEventListener("click", handleClick, true);

    const isOn = (mark, place) =>
        mark.x >= place.offsetLeft &&
        mark.x <= place.offsetLeft + place.offsetWidth &&
        mark.y >= place.offsetTop &&
        mark.y <= place.offsetTop + place.offsetHeight;
    return {
        isPlayersAnswerRight: () =>
            marks.length === places.length &&
            places.every((place) => marks.some((mark) => isOn(mark, place))),
        removeWhatCheckShowed: () => {},
        stopGame: () => page.removeEventListener("click", handleClick, true),
    };
}
