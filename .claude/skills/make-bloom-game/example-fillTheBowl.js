// Fill the bowl. The page's table of tasks (data-game-tasks) gives each task's count; Bloom runs the
// tasks in turn, with Next between them. The player reads "Put six beans in the bowl.", drags beans from
// the heap into the bowl, and taps Check. Each bean in the heap is a picture on the page: a dragged
// bean leaves its place in the heap, and a bean dragged out of the bowl goes back to its place.
// Bloom owns the Check, Try Again and Show Answer buttons and the Correct and Wrong screens (with
// their sounds, data-correct-sound and data-wrong-sound). Check stays disabled until a bean is in
// the bowl (host.enableCheckButton). The page's settings make Try Again keep the player's work
// (tryAgainKeepsPlayersWork), so Bloom leaves the beans where they are. startGame returns what each
// button does to this game:
//   isPlayersAnswerRight  (Check) counts the beans in the bowl from left to right, lighting each
//                         bean (and the matching number word, if the page has them), and answers
//                         whether the count is the number asked for
//   removeWhatCheckShowed (Try Again) takes the lights off, so the player can add or take out beans
//   showRightAnswer       (Show Answer) puts the right number of beans from the heap in the bowl
//                         and counts them
//   stopGame              clears timers and listeners when play ends
// The page's canvas elements say what they are for with data-game-role:
//   bowl                                 the bowl picture; the task's count is the number asked for
//   bean                                 one bean picture; together they are the heap to drag from.
//                                        Its data-sound (a file in the book's audio folder, set
//                                        with the picture's "Play when touched") plays each time
//                                        the player drops that bean in the bowl; no data-sound, no sound
//   number-word (with data-game-number)  optional: a row of number words, one box per number
//   instruction                          the sentence (not read by the script)
// This file holds no words and no picture names: all of them come from the page.
const COUNT_STEP_MS = 700;

// What the page must give: a count for each task. The game drags its own beans (no element of the
// page may be Draggable), and it is played with a Check button.
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: { count: "number" },
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
        doesOwnDragging: true,
    };
}

// What the Game tool shows for each round, on a page whose data-game-script-uses has "rounds". The heap
// must have as many beans as the highest count.
export function describeRounds() {
    return {
        columns: { count: { label: { en: "How many" }, lowest: 1 } },
    };
}

export function startGame(page, host, task) {
    const canvas = page.querySelector(".bloom-canvas");
    const doc = page.ownerDocument;
    const role = (r) => [...page.querySelectorAll(`[data-game-role="${r}"]`)];
    const bowl = role("bowl")[0];
    const target = task.count;
    const heap = role("bean");
    const words = new Map(
        role("number-word").map((e) => [
            Number(e.getAttribute("data-game-number")),
            e,
        ]),
    );
    // The bowl takes no more beans than the heap has, nor more than the page has words to count them.
    const most = words.size
        ? Math.min(Math.max(...words.keys()), heap.length)
        : heap.length;
    // A bean's picture. In the editor it is an img; a published book has no img, and the picture is the
    // background of the image container.
    const pictureOf = (bean) => {
        const img = bean.querySelector("img");
        if (img) return img.src;
        const container = bean.querySelector(".bloom-imageContainer");
        const background =
            doc.defaultView.getComputedStyle(container).backgroundImage;
        return background.match(/^url\("(.*)"\)$/)[1];
    };
    // Beans in the bowl are a little smaller than the heap's, so that ten fit without touching.
    const beanW = heap[0].offsetWidth * 0.85;
    const beanH = heap[0].offsetHeight * 0.85;
    const timers = new Set();
    const later = (ms, fn) => {
        const t = setTimeout(() => (timers.delete(t), fn()), ms);
        timers.add(t);
    };
    const inBowl = []; // bean divs, in the order they landed

    // Page coordinates (the canvas's own pixels) of a pointer event; the editor may zoom the page.
    const scale = () =>
        canvas.getBoundingClientRect().width / canvas.offsetWidth;
    const toCanvas = (e) => {
        const r = canvas.getBoundingClientRect();
        return {
            x: (e.clientX - r.left) / scale(),
            y: (e.clientY - r.top) / scale(),
        };
    };
    const centreOf = (b) => ({
        x: b.offsetLeft + b.offsetWidth / 2,
        y: b.offsetTop + b.offsetHeight / 2,
    });

    // The book's text styles use !important, so the lit word's rules must too.
    const style = doc.createElement("style");
    style.textContent = `
        [data-game-role="number-word"].fill-bowl-lit .bloom-editable { font-weight: bold !important; }
        [data-game-role="number-word"].fill-bowl-lit .bloom-editable p {
            display: table; margin: 0 auto !important; padding: 0 8px; border-radius: 8px;
            background: #ffd84d !important; }
        [data-game-role="bean"].fill-bowl-taken { visibility: hidden !important; }
        .fill-bowl-bean { position: absolute; z-index: 1000; touch-action: none; cursor: grab;
            transition: left 0.25s ease-out, top 0.25s ease-out, transform 0.25s, filter 0.25s; }
        .fill-bowl-bean.fill-bowl-lit { transform: scale(1.3) !important;
            filter: drop-shadow(0 0 8px gold) brightness(1.15); }
        [data-game-role="bean"] { cursor: grab; touch-action: none; }
        .bloom-canvas-element.drag-item-correct, .bloom-canvas-element.drag-item-wrong { z-index: 5000 !important; }`;
    page.appendChild(style);

    // A bean that the player moves, standing in for the heap bean `home`, which hides until it returns.
    function makeBean(home, p) {
        home.classList.add("fill-bowl-taken");
        const bean = doc.createElement("div");
        bean.home = home;
        bean.className = "fill-bowl-bean";
        Object.assign(bean.style, {
            width: beanW + "px",
            height: beanH + "px",
            left: p.x - beanW / 2 + "px",
            top: p.y - beanH / 2 + "px",
        });
        const img = doc.createElement("img");
        img.src = pictureOf(home);
        img.draggable = false;
        Object.assign(img.style, {
            width: "100%",
            height: "100%",
            pointerEvents: "none",
        });
        bean.appendChild(img);
        bean.addEventListener("pointerdown", (e) => grab(e, bean));
        canvas.appendChild(bean);
        return bean;
    }

    // Where a bean may lie in the bowl: the inside, an ellipse in the upper part of the picture.
    const bowlInside = () => ({
        cx: bowl.offsetLeft + bowl.offsetWidth / 2,
        cy: bowl.offsetTop + bowl.offsetHeight * 0.32,
        rx: bowl.offsetWidth * 0.36,
        ry: bowl.offsetHeight * 0.2,
    });
    const isInBowl = (p) => {
        const s = bowlInside();
        return (
            ((p.x - s.cx) / (s.rx * 1.25)) ** 2 +
                ((p.y - s.cy) / (s.ry * 1.6)) ** 2 <=
            1
        );
    };
    // A free spot in the bowl near p: of a few points tried, the one furthest from the other beans.
    function spotNear(p) {
        const s = bowlInside();
        let best,
            bestGap = -1;
        for (let i = 0; i < 120; i++) {
            const a = Math.random() * Math.PI * 2,
                r = Math.sqrt(Math.random());
            const q = {
                x: s.cx + Math.cos(a) * s.rx * r,
                y: s.cy + Math.sin(a) * s.ry * r,
            };
            const gap =
                Math.min(
                    ...inBowl.map((o) =>
                        Math.hypot(o.spot.x - q.x, (o.spot.y - q.y) * 1.3),
                    ),
                    9999,
                ) -
                Math.hypot(q.x - p.x, q.y - p.y) * 0.05;
            if (gap > bestGap) ((best = q), (bestGap = gap));
        }
        return best;
    }
    function landInBowl(bean, spot) {
        bean.spot = spot;
        inBowl.push(bean);
        bean.dataset.inBowl = "true";
        host.enableCheckButton(true);
        bean.style.zIndex = 1000 + Math.round(spot.y);
        bean.style.left = spot.x - beanW / 2 + "px";
        bean.style.top = spot.y - beanH / 2 + "px";
        bean.style.transform = `rotate(${Math.round(Math.random() * 60 - 30)}deg)`;
    }
    // The bean's own sound, as it comes to rest where it was dropped (the slide takes 0.25 s).
    function playLanding(bean) {
        const name = bean.home.getAttribute("data-sound");
        if (!name) return;
        later(250, () => {
            const audio = new Audio(
                host.urlOfBookFile("audio/" + encodeURIComponent(name)),
            );
            audio.play().catch(() => {}); // a window that has had no click yet may refuse to play
        });
    }
    function backToHeap(bean) {
        delete bean.dataset.inBowl;
        const h = centreOf(bean.home);
        bean.style.left = h.x - beanW / 2 + "px";
        bean.style.top = h.y - beanH / 2 + "px";
        bean.style.transform = `scale(${1 / 0.85})`;
        later(260, () => {
            bean.home.classList.remove("fill-bowl-taken");
            bean.remove();
        });
    }
    function clearCount() {
        words.forEach((w) => w.classList.remove("fill-bowl-lit"));
        inBowl.forEach((b) => b.classList.remove("fill-bowl-lit"));
    }

    // Drag a bean: from the heap (`home` is the heap bean) or from the bowl (`bean`).
    function grab(e, bean, home) {
        // Beans stay put while the game counts, and while a result or the answer shows.
        if (
            counting ||
            /drag-activity-(correct|wrong|solution)/.test(
                page.parentElement.className,
            )
        )
            return;
        if (home?.classList.contains("fill-bowl-taken")) return;
        e.preventDefault();
        e.stopPropagation();
        const p = toCanvas(e);
        if (!bean) bean = makeBean(home, p);
        const i = inBowl.indexOf(bean);
        if (i >= 0) inBowl.splice(i, 1);
        delete bean.dataset.inBowl;
        host.enableCheckButton(inBowl.length > 0);
        Object.assign(bean.style, {
            transition: "none",
            transform: "scale(1.15) rotate(-8deg)",
            zIndex: 1100,
            filter: "drop-shadow(3px 6px 4px rgba(0,0,0,0.35))",
            cursor: "grabbing",
        });
        const move = (m) => {
            const q = toCanvas(m);
            bean.style.left = q.x - beanW / 2 + "px";
            bean.style.top = q.y - beanH / 2 + "px";
        };
        const drop = (u) => {
            doc.removeEventListener("pointermove", move);
            doc.removeEventListener("pointerup", drop);
            doc.removeEventListener("pointercancel", drop);
            Object.assign(bean.style, {
                transition: "",
                filter: "",
                cursor: "",
            });
            const q = toCanvas(u);
            if (isInBowl(q) && inBowl.length < most) {
                landInBowl(bean, spotNear(q));
                playLanding(bean);
            } else backToHeap(bean); // outside the bowl, or the bowl is full
        };
        doc.addEventListener("pointermove", move);
        doc.addEventListener("pointerup", drop);
        doc.addEventListener("pointercancel", drop);
    }
    const onHeap = (e) => grab(e, undefined, e.currentTarget);
    const noNativeDrag = (e) => e.preventDefault();
    heap.forEach((h) => {
        h.addEventListener("pointerdown", onHeap);
        h.addEventListener("dragstart", noNativeDrag);
    });

    // Light the beans in the bowl one by one from the left, each with its number word; then `done`.
    let counting = false;
    function count(done) {
        counting = true;
        clearCount();
        const counted = [...inBowl].sort((a, b) => a.spot.x - b.spot.x);
        let i = 0;
        const step = () => {
            if (i > 0) counted[i - 1].classList.remove("fill-bowl-lit");
            if (i < counted.length) {
                words.forEach((w) => w.classList.remove("fill-bowl-lit"));
                words.get(i + 1)?.classList.add("fill-bowl-lit");
                counted[i].classList.add("fill-bowl-lit");
                i++;
                later(COUNT_STEP_MS, step);
                return;
            }
            counting = false;
            done(counted.length);
        };
        later(200, step);
    }

    // Show Answer: the right number of beans in the bowl, counted.
    function showRightAnswer() {
        clearCount();
        while (inBowl.length > target) backToHeap(inBowl.pop());
        while (inBowl.length < target) {
            const home = heap.find(
                (h) => !h.classList.contains("fill-bowl-taken"),
            );
            const bean = makeBean(home, centreOf(home));
            bean.offsetWidth; // start the slide from the heap
            const inside = bowlInside();
            landInBowl(bean, spotNear({ x: inside.cx, y: inside.cy }));
        }
        later(400, () => count(() => {}));
    }

    bowl.setAttribute("data-game-playing", "true"); // for tests: the game has started

    return {
        isPlayersAnswerRight: () =>
            new Promise((resolve) => count((n) => resolve(n === target))),
        removeWhatCheckShowed: clearCount,
        showRightAnswer,
        stopGame,
    };

    function stopGame() {
        timers.forEach(clearTimeout);
        heap.forEach((h) => {
            h.removeEventListener("pointerdown", onHeap);
            h.removeEventListener("dragstart", noNativeDrag);
        });
        canvas.querySelectorAll(".fill-bowl-bean").forEach((b) => b.remove());
        heap.forEach((h) => h.classList.remove("fill-bowl-taken"));
        words.forEach((w) => w.classList.remove("fill-bowl-lit"));
        style.remove();
    }
}
