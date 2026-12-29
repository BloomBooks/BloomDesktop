// Where Bloom's row of buttons stands on a new page: where the original had its own, or else in Bloom's corner, so that it covers
// nothing that the reader needs. The HTML is that of docs/scripted-games/game-buttons.md in Bloom's source.

import { fitResults, widthOf } from "./fit-words.mjs";

const kButton = { width: 50, height: 36 };
/** How wide the row is, in pixels of the page, and how much of that is words: Play again and Next, or Next alone. */
const kFinished = { width: 200, words: 95 };
const kNext = { width: 65, words: 30 };
/** Where the buttons of Bloom's templates stand. */
const kCorner = 10;
/** Farther than this from the original's button, Check stays there and what follows an answer goes elsewhere. */
const kNear = 60;

const clamp = (n, least, most) => Math.max(least, Math.min(n, most));
const percent = (n) => `${Math.round(n * 100) / 100}%`;

/** The place of a row on a page of this size, with the middle and the sides of `box`. It stays on the page when it is as wide as `widest`. */
function placeAt(box, size, widest) {
    const middle = box.left + box.width / 2;
    let side = "center";
    let along = clamp(middle, widest / 2, size.width - widest / 2);
    if (middle < size.width / 3) {
        side = "left";
        along = clamp(box.left, 0, size.width - widest);
    } else if (middle > (size.width * 2) / 3) {
        side = "right";
        along = clamp(
            size.width - box.left - box.width,
            0,
            size.width - widest,
        );
    }
    const top = box.top + box.height / 2 - kButton.height / 2;
    const isAtTop = top + kButton.height / 2 < size.height / 2;
    const away = clamp(
        isAtTop ? top : size.height - top - kButton.height,
        0,
        size.height - kButton.height,
    );
    return { side, along, edge: isAtTop ? "top" : "bottom", away };
}

/** The box of a row of this width at a place. */
function rowAt({ side, along, edge, away }, width, size) {
    let left = along;
    if (side === "right") left = size.width - along - width;
    if (side === "center") left = along - width / 2;
    const top = edge === "top" ? away : size.height - away - kButton.height;
    return { left, top, width, height: kButton.height };
}

/** The room around the row, in pixels: what looks good, and less where there is no more. To cover 2 pixels does no harm. */
const kTight = -2;
const kRooms = [
    { things: 6, edge: 4 },
    { things: 2, edge: 2 },
    { things: kTight, edge: 0 },
];
/** Whether a row covers a part of a box, or is nearer to it than `air`. */
function covers(a, b, air) {
    const across =
        Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
    const down =
        Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
    return across > -air && down > -air;
}

/** What the reader needs on the page: no button may cover it. A large picture is a part of the scene. */
function neededThings(page, [width, height]) {
    return page.items.filter((item) => {
        if (item.shows || item.goTo || item.role === "play") return false;
        if (item.image && !item.piece && item.answer === undefined && !item.in)
            return item.box[2] * item.box[3] < 0.1 * width * height;
        return !item.in;
    });
}

/** The boxes in which Bloom shows the words to put in order, from the upper left of their place on. The numbers were measured in play. */
function boxesOfWords({ order, look, box: [x, y, width] }, longer) {
    const size = look?.size ?? 32;
    const height = 1.55 * size;
    let [left, top] = [x, y];
    return order.split(" ").map((word) => {
        const wide = widthOf(word, look) * size * longer + 38;
        if (left > x && left + wide > x + width) {
            left = x;
            top += height + 9;
        }
        const box = [left, top, wide, height];
        left += wide + 11;
        return { order, box };
    });
}

/**
 * Chooses the place of the buttons of a page of a plan, and fits the messages after an answer to it. `buttons` of the page is the box
 * of the original's button. Returns { results, places, covers }: `places` has a place for "start", "wrong" and "correct" where it is
 * not the usual one, `covers` names what the row covers all the same, and `rows` has the boxes of the buttons.
 */
export function placeButtons(page, { screen, size, longer = 1 }) {
    const [width, height] = screen;
    const scale = Math.min(size.width / width, size.height / height);
    const from = {
        left: (size.width - width * scale) / 2,
        top: (size.height - height * scale) / 2,
    };
    const toPage = ([x, y, w, h]) => ({
        left: from.left + x * scale,
        top: from.top + y * scale,
        width: w * scale,
        height: h * scale,
    });
    const toPlan = (box) => [
        (box.left - from.left) / scale,
        (box.top - from.top) / scale,
        box.width / scale,
        box.height / scale,
    ];
    // The game with a play button shows only Next, until its last word.
    const isWordByWord = page.script === "tap-picture.js";
    const rowWidth = ({ width, words }) => width + (longer - 1) * words;
    const widest = rowWidth(kFinished);
    const corner = {
        side: "right",
        along: kCorner,
        edge: "bottom",
        away: kCorner,
    };
    const wished = page.buttons
        ? placeAt(toPage(page.buttons), size, rowWidth(kFinished))
        : corner;
    const things = neededThings(page, screen).flatMap((item) =>
        item.order ? boxesOfWords(item, longer) : [item],
    );
    // What shows after an answer. A piece in no place is gone then, and so is the drawer after the last word (tap-picture.js).
    const thingsAfter = isWordByWord
        ? [
              ...things.filter((item) => !item.drawer),
              ...page.items.filter((item) => /^scene-/.test(item.role ?? "")),
          ]
        : things.filter((item) => !item.piece);
    const coveredBy = (row, items, air) =>
        items.filter((item) => covers(row, toPage(item.box), air));

    const kAfter = ["wrong", "correct"];
    const kAll = ["start", ...kAfter];
    // Between two words Next stands alone, and the drawer is there.
    const widthIn = (state) => {
        if (state !== "start") return kFinished;
        return isWordByWord ? kNext : { width: kButton.width, words: 0 };
    };

    /** What the row covers at a place in these states, also of the messages, which are fitted to it. */
    const tryPlace = (place, states, air = kTight) => {
        const found = new Set();
        for (const state of states) {
            const row = rowAt(place, rowWidth(widthIn(state)), size);
            const shown = state === "start" ? things : thingsAfter;
            for (const item of coveredBy(row, shown, air)) found.add(item);
            // Most places fail here already.
            if (state === "start" || found.size) continue;
            const shows = state === "correct" ? "right" : "wrong";
            const results = fitResults(
                (page.results ?? []).filter((i) => i.shows === shows),
                screen,
                longer,
                toPlan(row),
            );
            for (const item of coveredBy(row, results, air)) found.add(item);
        }
        return [...found];
    };
    /** The free place that is nearest to this one, no farther than `most` pixels, with as much room around the row as there is. */
    const nearestFree = (from, states, most = Infinity) => {
        const nearby = [];
        const step = { along: 6, away: 2 };
        const least = (name) => -Math.floor(from[name] / step[name]);
        for (let i = least("along"); i * step.along <= size.width; i++)
            for (let j = least("away"); j * step.away <= size.height; j++) {
                const [x, y] = [i * step.along, j * step.away];
                const place = {
                    ...from,
                    along: from.along + x,
                    away: from.away + y,
                };
                const row = rowAt(place, widest, size);
                const edge = Math.min(
                    row.left,
                    row.top,
                    size.width - row.left - row.width,
                    size.height - row.top - row.height,
                );
                const far = Math.hypot(x, y);
                if (edge >= 0 && far <= most) nearby.push({ place, far, edge });
            }
        nearby.sort((a, b) => a.far - b.far);
        for (const room of kRooms) {
            const found = nearby.find(
                ({ place, edge }) =>
                    edge >= room.edge &&
                    !tryPlace(place, states, room.things).length,
            );
            if (found) return found.place;
        }
        return undefined;
    };

    // One place for all states, best the original's own. The row would hop when each answer had another.
    let start = nearestFree(wished, kAll, kNear);
    let after = start;
    if (!start) {
        /** This place if it is free, or else the corner, or else the nearest one that is free. */
        const firstFree = (place, states) =>
            [place, corner].find((p) => !tryPlace(p, states).length) ??
            nearestFree(place, states) ??
            corner;
        start = firstFree(wished, isWordByWord ? kAll : ["start"]);
        after = isWordByWord ? start : firstFree(corner, kAfter);
    }
    const isCorner = (place) =>
        place.side === "right" &&
        place.edge === "bottom" &&
        place.along === kCorner &&
        place.away === kCorner;
    const coveredThings = [
        ...new Set([...tryPlace(start, ["start"]), ...tryPlace(after, kAfter)]),
    ];
    const isSame = after === start || (isCorner(after) && isCorner(start));
    let places = {};
    if (!isSame) places = { start, wrong: after, correct: after };
    else if (!isCorner(start)) places = { start };
    return {
        results:
            page.results &&
            fitResults(
                page.results,
                screen,
                longer,
                toPlan(rowAt(after, widest, size)),
            ),
        places,
        covers: coveredThings,
        // Where Check and what follows an answer stand, as boxes of the plan.
        rows: [
            toPlan(rowAt(start, kButton.width, size)),
            toPlan(rowAt(after, rowWidth(kFinished), size)),
        ],
    };
}

const kMarks = {
    start: "data-game-buttons",
    wrong: "data-game-buttons-wrong",
    correct: "data-game-buttons-correct",
};
const inPercent = ({ side, along, edge, away }, size) => ({
    side,
    along: percent((along / size.width) * 100),
    edge,
    away: percent((away / size.height) * 100),
});

/** The attributes of the page for its places. */
export const marksOf = (places, size) =>
    Object.fromEntries(
        Object.entries(places).map(([state, place]) => {
            const { side, along, edge, away } = inPercent(place, size);
            return [kMarks[state], `${side} ${along} ${edge} ${away}`];
        }),
    );

/** The page's HTML with its three buttons where the places say, for players that know only the `style` of each. */
export function moveButtons(html, places, size, hasShowAnswer) {
    if (!places.start) return html;
    const put = (names, place, on) => {
        const { side, along, edge, away } = inPercent(place, size);
        const at = on
            ? `calc(${along} ${on < 0 ? "-" : "+"} ${Math.abs(on)}px)`
            : along;
        const isRight = side === "right";
        const isTop = edge === "top";
        const style = Object.entries({
            left: isRight ? "auto" : at,
            right: isRight ? at : "auto",
            top: isTop ? away : "auto",
            bottom: isTop ? "auto" : away,
        })
            .map(([name, value]) => `${name}: ${value} !important;`)
            .join(" ");
        html = html.replace(
            new RegExp(`<button[^>]*class="[^"]*\\b${names}\\b[^"]*"[^>]*>`),
            (tag) =>
                `${tag.replace(/\s+style="[^"]*"/, "").slice(0, -1)} style="${style}">`,
        );
    };
    const wrong = places.wrong ?? places.start;
    const step = kButton.width + 10;
    const centered = (n) =>
        wrong.side === "center" ? n - (hasShowAnswer ? step - 5 : 25) : n;
    put(
        "check-button",
        places.start,
        places.start.side === "center" ? -kButton.width / 2 : 0,
    );
    const isRight = wrong.side === "right";
    put(
        "try-again-button",
        wrong,
        centered(isRight && hasShowAnswer ? step : 0),
    );
    if (hasShowAnswer)
        put("show-correct-button", wrong, centered(isRight ? 0 : step));
    return html;
}
