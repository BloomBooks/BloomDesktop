// A page of an activity on which nothing is right or wrong: words, pictures and videos to look at. It has no Check button, and
// speaks the recordings of its words one after another when it opens. Words with the data-game-role "speaks-when-tapped" wait for a tap.

export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
        judgesAnswers: false,
    };
}

export function startGame(page, host) {
    const recorded = ".bloom-visibility-code-on.audio-sentence";
    const waiting = '[data-game-role="speaks-when-tapped"]';
    const texts = Array.from(
        page.querySelectorAll(recorded + "[data-duration]"),
    ).filter((text) => !text.closest(waiting));
    let timer;
    const speakNext = () => {
        const text = texts.shift();
        if (!text) return;
        host.playRecordingOf(text.closest(".bloom-canvas-element"));
        const seconds = Number(text.getAttribute("data-duration"));
        timer = setTimeout(speakNext, seconds * 1000 + 500);
    };
    speakNext();
    const handleClick = (e) => {
        const text = Array.from(page.querySelectorAll(waiting)).find((t) =>
            t.contains(e.target),
        );
        if (text && text.querySelector(recorded)) host.playRecordingOf(text);
    };
    // In the capture phase, because in Bloom's Play tab a click does not bubble up as far as the page.
    page.addEventListener("click", handleClick, true);
    return {
        stopGame: () => {
            clearTimeout(timer);
            page.removeEventListener("click", handleClick, true);
        },
    };
}
