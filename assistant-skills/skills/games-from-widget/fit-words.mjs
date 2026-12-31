// How much room words take on a new page, worked out from the letters alone, and the box that shows after an answer, made to fit
// what is in it. The numbers are those of the plan.

/** A line is words, or a list of runs: words, or { text, color, bold, italic, underline } where they differ from the others. */
export const plainOf = (line) =>
    [line]
        .flat()
        .map((run) => run.text ?? run)
        .join("");

/** About how wide words are in the fonts that come with Bloom, for letters of the height 1. */
export const widthOf = (words, look) =>
    [...words].reduce((sum, c) => {
        let width = 0.6;
        if (c === "\u00a0") width = 0.26;
        else if (/\p{Lu}/u.test(c) || /[mwMW@%]/.test(c)) width = 0.8;
        else if (/[\s.,;:!|ijl'()]/.test(c)) width = 0.35;
        return sum + width;
    }, 0) * (look?.bold ? 1.06 : 1);

/** Less than 1.3 would let the yellow of a recording that is read aloud cut off the line above. */
export const lineHeightOf = ({ look, sound, piece }) => {
    const height = Math.min(1.7, Math.max(1.1, look?.lineHeight ?? 1.3));
    const least = sound && !piece ? Math.max(1.3, height) : height;
    return Math.round(least * 10) / 10;
};

/** How many lines the words of an item take in a box of this width. */
export function countLines({ text, look }, width, longer = 1) {
    // A text that is half as long again takes about the lines that it would with letters half as wide again.
    const size = (look?.size ?? 32) * longer;
    return [text].flat().reduce((sum, line) => {
        let [lines, used] = [1, 0];
        for (const word of plainOf(line).split(/\s+/)) {
            const wide = widthOf(word, look) * size;
            const space = used ? 0.35 * size : 0;
            if (used && used + space + wide > width) {
                lines++;
                used = wide;
            } else used += space + wide;
        }
        return sum + lines;
    }, 0);
}

const heightOf = (item, lines) =>
    lines * (item.look?.size ?? 32) * (lineHeightOf(item) + 0.05);

/** A translation can well be half as long again. */
export const kLonger = 1.5;

/** Whether words that are half as long again would fit in the box of an item, with letters of the same size. */
export function fitsHalfAgain(item) {
    const [, , width, height] = item.box;
    const words = [item.text]
        .flat()
        .flatMap((line) => plainOf(line).split(/\s+/));
    const widest = Math.max(...words.map((word) => widthOf(word, item.look)));
    return (
        widest * (item.look?.size ?? 32) * kLonger <= width - 14 &&
        heightOf(item, countLines(item, width - 14, kLonger)) <=
            Math.max(height, heightOf(item, 1)) * 1.1
    );
}

const kAround = 18;
const kBetween = 6;

const share = ([ax, ay, aw, ah], [bx, by, bw, bh]) =>
    (Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) *
        Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by))) /
    (aw * ah);
/** The empty edges of a picture and of centered words may touch. */
const areBeside = ([ax, , aw], [bx, , bw]) => {
    const slack = Math.max(2, 0.08 * Math.min(aw, bw));
    return ax + aw <= bx + slack || bx + bw <= ax + slack;
};

/** Whether one lies on the other on purpose, as a hand on a circle does, or words that reach over the empty edge of a picture. */
const areStacked = (a, b) =>
    Boolean(a.image || b.image) &&
    Math.max(share(a.box, b.box), share(b.box, a.box)) > 0.15;

const isOver = (item, box) => share(item.box, box) > 0.6;

/**
 * Words on a picture of a board, as in "Spell the Word" of Education for Life: the look stays, and the box of the words grows as far
 * as the board and what else lies on it allow. `hasRoom` says whether words half as long again would fit.
 */
function fitOnBoard(shown) {
    const texts = shown.filter((item) => item.text);
    const board = shown
        .filter(
            (item) =>
                item.image &&
                texts.some((text) => share(text.box, item.box) > 0.8),
        )
        .sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0];
    if (!board) return shown;
    const [bx, by, bw, bh] = board.box;
    const [left, top, right, bottom] = [
        bx + 0.05 * bw,
        by + 0.1 * bh,
        bx + 0.95 * bw,
        by + 0.88 * bh,
    ];
    const others = shown.filter((item) => item.image && item !== board);
    const onBoard = texts
        .filter((item) => share(item.box, board.box) > 0.8)
        .sort((a, b) => a.box[1] - b.box[1]);
    const made = new Map();
    let used = top;
    onBoard.forEach((item, i) => {
        const [x, y, w, h] = item.box;
        const middle = x + w / 2;
        const lines = countLines(item, w - 8);
        const start = Math.max(used, y + h / 2 - heightOf(item, lines) / 2);
        const next = onBoard[i + 1];
        const end = next
            ? Math.max(
                  start + heightOf(item, lines),
                  next.box[1] +
                      next.box[3] / 2 -
                      heightOf(next, countLines(next, next.box[2] - 8)) / 2 -
                      kBetween,
              )
            : bottom;
        let [from, to] = [left, right];
        for (const { box } of others)
            if (box[1] < end && box[1] + box[3] > start) {
                if (box[0] + box[2] / 2 < middle)
                    from = Math.max(from, box[0] + box[2]);
                else to = Math.min(to, box[0]);
            }
        // Words in the middle stay in the middle.
        const half = Math.max(w / 2, Math.min(middle - from, to - middle));
        const isCentered = item.look?.align === "center";
        const box = isCentered
            ? [middle - half, start, 2 * half, end - start]
            : [x, start, Math.max(w, to - x), end - start];
        const fitted = { ...item, box, isMiddle: false, isOnBoard: true };
        fitted.lines = countLines(fitted, box[2] - 8);
        fitted.hasRoom = fitsHalfAgain(fitted);
        made.set(item, fitted);
        used = start + heightOf(item, fitted.lines) + kBetween;
    });
    return shown.map((item) => made.get(item) ?? item);
}

/** The same message in a plain box: the board goes, and what else lay on it stands at the left of the words. */
export function withoutBoard(results) {
    return ["right", "wrong"].flatMap((side) => {
        const shown = results.filter((item) => item.shows === side);
        const texts = shown.filter((item) => item.text);
        const board = shown.find(
            (item) =>
                item.image &&
                texts.some((text) => share(text.box, item.box) > 0.8),
        );
        if (!board || shown.some((item) => item.rectangle)) return shown;
        const [x, y, w, h] = board.box;
        const picture = shown.find(
            (item) =>
                item.image &&
                item !== board &&
                share(item.box, board.box) > 0.2,
        );
        const high = h - 2 * kAround;
        const wide = picture ? (high * picture.box[2]) / picture.box[3] : 0;
        const from = x + kAround + (wide && wide + kAround);
        return [
            { rectangle: "#ffffff", box: board.box, shows: side },
            ...(picture
                ? [{ ...picture, box: [x + kAround, y + kAround, wide, high] }]
                : []),
            ...texts.map((item) => ({
                ...item,
                box: [from, item.box[1], x + w - kAround - from, item.box[3]],
            })),
            ...shown.filter(
                (item) => item !== board && item !== picture && !item.text,
            ),
        ];
    });
}

/**
 * What shows after an answer, with its words below one another, and the box behind them as large as they and its pictures need. The
 * original's box had room for a button, and its font took another height. A picture that only touches the box stays where it is.
 * `longer` is how much longer a text may become in another language, and `buttons` the box where Next and Play again stand: the message
 * goes above or below them.
 */
export function fitResults(
    results,
    [screenWidth, screenHeight],
    longer = 1,
    buttons = [
        (900 / 1280) * screenWidth,
        (620 / 720) * screenHeight,
        screenWidth,
        100,
    ],
) {
    return ["right", "wrong"].flatMap((side) => {
        const shown = results.filter((item) => item.shows === side);
        const frame = shown.find((item) => item.rectangle);
        if (!frame) return fitOnBoard(shown);
        const isInside = (item) => item !== frame && isOver(item, frame.box);
        const inside = shown
            .filter(isInside)
            .sort((a, b) => a.box[1] + a.box[3] / 2 - (b.box[1] + b.box[3] / 2))
            .map((item) => ({ ...item, original: item }));
        if (!inside.length) return shown;
        const placed = [];
        for (const item of inside) {
            let [x, y, w, h] = item.box;
            if (item.text) {
                const middle = y + h / 2;
                item.lines = countLines(item, w - 8);
                h = heightOf(item, item.lines);
                y = middle - h / 2;
                h = heightOf(item, countLines(item, w - 8, longer));
                item.isMiddle = false;
            }
            // A picture and the words beside it can start at any height.
            for (const other of placed)
                if (
                    !areBeside(item.box, other.box) &&
                    !areStacked(item.original, other.original)
                )
                    y = Math.max(y, other.box[1] + other.box[3] + kBetween);
            item.box = [x, y, w, h];
            placed.push(item);
        }
        const [fx, , fw] = frame.box;
        const left = Math.min(fx, ...placed.map(({ box }) => box[0] - kAround));
        const right = Math.max(
            fx + fw,
            ...placed.map(({ box }) => box[0] + box[2] + kAround),
        );
        const top = Math.min(...placed.map(({ box }) => box[1])) - kAround;
        const bottom =
            Math.max(...placed.map(({ box }) => box[1] + box[3])) + kAround;
        // Higher or lower, if it would cover the buttons or leave the page.
        const [bx, by, bw, bh] = buttons;
        const isBeside = right <= bx || left >= bx + bw;
        const isAbove = by + bh / 2 > (top + bottom) / 2;
        const lowest = !isBeside && isAbove ? by : screenHeight;
        const highest = !isBeside && !isAbove ? by + bh : 0;
        const move =
            bottom - top > lowest - highest
                ? -top
                : Math.min(lowest - bottom, Math.max(0, highest - top));
        for (const item of placed) {
            item.box[1] += move;
            delete item.original;
        }
        return [
            { ...frame, box: [left, top + move, right - left, bottom - top] },
            ...placed,
            ...shown.filter((item) => item !== frame && !isInside(item)),
        ];
    });
}
