// Find Mouse a bed: the player drags Mouse onto one of several places to sleep, or taps a place, which
// sends Mouse there just as a drop does. Mouse wiggles when play starts, and again every few seconds
// until the player first moves it, to show that Mouse is the thing to move. Each place answers at once,
// so the game has no isPlayersAnswerRight() and Bloom shows no Check button: Mouse sits small on the
// place and the game calls host.playerAnsweredRight() or host.playerAnsweredWrong(). Bloom then shows the author's Correct or
// Wrong screen; on Wrong only the response laid out beside the chosen place shows. Bloom owns the Try
// Again and Show Answer buttons. Try Again is Bloom's fresh start: it puts the page back as it was
// when the task started, so Mouse is home again, and calls startGame again. startGame returns:
//   showRightAnswer    (Show Answer) Mouse goes to the right place
//   stopGame           clears timers and listeners when play ends
// The page's canvas elements say what they are with data-game-role, tied by data-game-place:
//   mover                       the picture the player drags (Mouse), on the Start tab
//   place (+ data-game-place)   a place to drop it, on the Start tab; data-game-right="true" marks
//                               the winning one
//   any element on the Wrong tab (drag-item-wrong) with data-game-place: part of that place's
//                               response; only the dropped-on place's response shows
// Everything on the Correct tab shows when the player wins, as Bloom shows it.
// This file holds no words and no picture names: all of them come from the page.
const HINT_EVERY_MS = 6000;

// What the page must give: nothing for each task. The game is played without a Check button, since
// each drop is an answer, and it drags Mouse itself (no element of the page may be Draggable).
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
        doesOwnDragging: true,
    };
}

export function startGame(page, host) {
    const canvas = page.querySelector(".bloom-canvas");
    const doc = page.ownerDocument;
    const mouse = page.querySelector('[data-game-role="mover"]');
    const places = [...page.querySelectorAll('[data-game-role="place"]')];
    const timers = new Set();
    const later = (ms, fn) => {
        const t = setTimeout(() => (timers.delete(t), fn()), ms);
        timers.add(t);
    };
    const box = (e) => ({
        x: e.offsetLeft,
        y: e.offsetTop,
        w: e.offsetWidth,
        h: e.offsetHeight,
    });
    const home = box(mouse);
    const homeCentre = { x: home.x + home.w / 2, y: home.y + home.h / 2 };
    const scale = () =>
        canvas.getBoundingClientRect().width / canvas.offsetWidth;
    const toCanvas = (ev) => {
        const r = canvas.getBoundingClientRect();
        return {
            x: (ev.clientX - r.left) / scale(),
            y: (ev.clientY - r.top) / scale(),
        };
    };
    const setState = (s) => mouse.setAttribute("data-game-state", s);
    const response = (n) => [
        ...page.querySelectorAll(`.drag-item-wrong[data-game-place="${n}"]`),
    ];
    const state = () => mouse.getAttribute("data-game-state");
    let moved = false; // the player has dragged Mouse at least once

    const style = doc.createElement("style");
    style.textContent = `
        .drag-item-wrong[data-game-place]:not(.mouse-bed-current) { display: none !important; }
        [data-game-role="mover"] { z-index: 2000; touch-action: none; cursor: grab; }
        [data-game-role="place"] { transition: transform 0.25s; }
        [data-game-role="place"].mouse-bed-over { transform: scale(1.06); }
        .bloom-canvas-element.drag-item-correct, .bloom-canvas-element.drag-item-wrong { z-index: 5000 !important; }`;
    page.appendChild(style);

    // Move Mouse (its centre) to p, smoothly over `ms`, or at once when ms is 0.
    function moveMouse(p, ms, easing = "cubic-bezier(.3,1.4,.5,1)") {
        mouse.style.transition = ms
            ? `left ${ms}ms ${easing}, top ${ms}ms ${easing}, transform 0.25s, filter 0.25s, opacity 0.4s`
            : "none";
        mouse.style.left = p.x - home.w / 2 + "px";
        mouse.style.top = p.y - home.h / 2 + "px";
    }
    const placeUnder = (p) =>
        places.find((e) => {
            const b = box(e);
            return (
                p.x > b.x - 12 &&
                p.x < b.x + b.w + 12 &&
                p.y > b.y - 12 &&
                p.y < b.y + b.h + 12
            );
        });

    // A short wiggle of Mouse, to show which thing the player moves. Uses transitions, which run
    // even when the window is not in front, unlike keyframe animations.
    function wiggle() {
        if (state() !== "home") return;
        mouse.style.transition = "transform 0.14s ease-in-out";
        [
            "rotate(-12deg) scale(1.08)",
            "rotate(10deg) scale(1.08)",
            "rotate(-8deg) scale(1.05)",
            "rotate(6deg)",
            "",
        ].forEach((t, i) =>
            later(i * 150, () => {
                if (state() === "home") mouse.style.transform = t;
            }),
        );
    }
    function hintUntilMoved() {
        later(HINT_EVERY_MS, () => {
            if (moved) return;
            wiggle();
            hintUntilMoved();
        });
    }

    function grab(ev) {
        if (state() !== "home") return;
        ev.preventDefault();
        ev.stopPropagation();
        moved = true;
        setState("dragging");
        const start = toCanvas(ev);
        const offset = { x: homeCentre.x - start.x, y: homeCentre.y - start.y };
        mouse.style.transform = "scale(1.12) rotate(-6deg)";
        mouse.style.filter = "drop-shadow(4px 8px 5px rgba(0,0,0,0.35))";
        mouse.style.cursor = "grabbing";
        let over;
        const at = (m) => {
            const q = toCanvas(m);
            return { x: q.x + offset.x, y: q.y + offset.y };
        };
        const move = (m) => {
            const p = at(m);
            moveMouse(p, 0);
            const now = placeUnder(p);
            if (now !== over) {
                over?.classList.remove("mouse-bed-over");
                now?.classList.add("mouse-bed-over");
                over = now;
            }
        };
        const drop = (u) => {
            doc.removeEventListener("pointermove", move);
            doc.removeEventListener("pointerup", drop);
            doc.removeEventListener("pointercancel", drop);
            over?.classList.remove("mouse-bed-over");
            mouse.style.cursor = "";
            mouse.style.filter = "";
            const target = placeUnder(at(u));
            if (!target) {
                mouse.style.transform = "";
                moveMouse(homeCentre, 450);
                later(460, () => setState("home"));
                return;
            }
            answer(target);
        };
        doc.addEventListener("pointermove", move);
        doc.addEventListener("pointerup", drop);
        doc.addEventListener("pointercancel", drop);
    }

    // Mouse settles small on the place and stays in sight, then the place's response (or the
    // Correct screen) shows beside it. `travel` is how long Mouse takes to get there: short from a
    // drop, longer from home after a tap.
    function answer(target, travel = 250) {
        setState("answering");
        const n = target.getAttribute("data-game-place");
        const b = box(target);
        moveMouse(
            { x: b.x + b.w / 2, y: b.y + b.h * 0.62 },
            travel,
            "ease-in-out",
        );
        mouse.style.transform = "scale(0.6)";
        if (target.getAttribute("data-game-right") === "true") {
            later(travel + 150, () => {
                setState("won");
                host.playerAnsweredRight();
            });
            return;
        }
        later(travel + 50, () => {
            setState("wrong");
            response(n).forEach((e) => e.classList.add("mouse-bed-current"));
            host.playerAnsweredWrong();
        });
    }

    // Show Answer: Mouse goes to the right place.
    function showRightAnswer() {
        page.querySelectorAll(".mouse-bed-current").forEach((e) =>
            e.classList.remove("mouse-bed-current"),
        );
        const right = places.find(
            (p) => p.getAttribute("data-game-right") === "true",
        );
        const b = box(right);
        setState("won");
        moveMouse(
            { x: b.x + b.w / 2, y: b.y + b.h * 0.62 },
            650,
            "ease-in-out",
        );
        mouse.style.transform = "scale(0.6)";
    }

    // A tap on a place sends Mouse there, as a drop on it does.
    function onTap(ev) {
        if (state() !== "home") return;
        const place = ev.target.closest?.('[data-game-role="place"]');
        if (!place) return;
        ev.preventDefault();
        moved = true;
        answer(place, 600);
    }

    const noNativeDrag = (e) => e.preventDefault();
    mouse.addEventListener("pointerdown", grab);
    mouse.addEventListener("dragstart", noNativeDrag);
    page.addEventListener("pointerdown", onTap, { capture: true });
    setState("home"); // also the tests' sign that the game has started
    later(700, wiggle);
    hintUntilMoved();

    return { showRightAnswer, stopGame };

    function stopGame() {
        timers.forEach(clearTimeout);
        mouse.removeEventListener("pointerdown", grab);
        mouse.removeEventListener("dragstart", noNativeDrag);
        page.removeEventListener("pointerdown", onTap, { capture: true });
        style.remove();
    }
}
