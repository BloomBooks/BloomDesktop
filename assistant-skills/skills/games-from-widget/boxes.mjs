// Sums with the boxes of things on a page, each [left, top, width, height].

export const area = ([, , w, h]) => w * h;

/** The area that two boxes share. */
export const overlap = ([ax, ay, aw, ah], [bx, by, bw, bh]) =>
    Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) *
    Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));

/** One box around all of these. */
export function boxAround(boxes) {
    const [left, top] = [0, 1].map((i) => Math.min(...boxes.map((b) => b[i])));
    const [right, bottom] = [0, 1].map((i) =>
        Math.max(...boxes.map((b) => b[i] + b[i + 2])),
    );
    return [left, top, right - left, bottom - top];
}
