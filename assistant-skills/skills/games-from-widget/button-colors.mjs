// Chooses the colors of Check, Next and a start button from the scene in which they stand: a color that belongs to it, stands out
// from what is behind the buttons, and does not look like an answer. The scene is measured by a program, so no AI looks at it.

import { spawnSync } from "node:child_process";
import { fromLab, sameHue, toHex, toLab } from "../../tools/lib/colors.mjs";
import { contrastRatio } from "../../tools/lib/theme-contrast.mjs";

const isHex = (color) => /^#[0-9a-f]{6}$/.test(color ?? "");
export const rgbOf = (hex) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const contrast = (a, b) => contrastRatio([...a, 1], [...b, 1]);
const apart = (a, b) => Math.hypot(a.l - b.l, a.a - b.a, a.b - b.b);

/** The pixels of a .bmp picture without compression, from the upper left on: { width, height, pixels }. */
function readBitmap(bytes) {
    const [from, width, height] = [10, 18, 22].map((n) => bytes.readInt32LE(n));
    const step = bytes.readUInt16LE(28) / 8;
    const line = Math.ceil((width * step) / 4) * 4;
    const pixels = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            // The lowest line comes first, and blue before red.
            const at = from + (height - 1 - y) * line + x * step;
            for (let k = 0; k < 3; k++)
                pixels[3 * (y * width + x) + k] = bytes[at + 2 - k];
        }
    return { width, height, pixels };
}

/** The scene is measured at this width. */
const kWidth = 320;

/**
 * Draws what stands still on a page of a plan, small: { width, height, pixels }, with red, green and blue of each. `gm` is Bloom's own
 * picture program and `find` gives the path of a file of the plan. Undefined without the program.
 */
export function drawScene(page, [width, height], { gm, find, ground }) {
    if (!gm) return undefined;
    const scale = kWidth / width;
    const size = [kWidth, Math.round(height * scale)];
    const draw = ([x, y, w, h], item) => {
        const at = [x, y, w, h].map((n) => Math.round(n * scale));
        const fill = item.rectangle ?? item.fill;
        const args = isHex(fill)
            ? [
                  "-fill",
                  fill,
                  "-draw",
                  `rectangle ${at[0]},${at[1]} ${at[0] + at[2]},${at[1] + at[3]}`,
              ]
            : [];
        // It cannot read moving pictures here, nor drawings.
        if (item.image && !/\.(svg|gif)$/i.test(item.image))
            args.push(
                "-draw",
                `image Over ${at[0]},${at[1]} ${Math.max(1, at[2])},${Math.max(1, at[3])} "${find(item.image).replaceAll("\\", "/")}"`,
            );
        return args;
    };
    const { stdout } = spawnSync(
        gm,
        [
            "convert",
            ...["-size", size.join("x"), `xc:${ground}`],
            ...(page.background
                ? draw([0, 0, width, height], { image: page.background })
                : []),
            ...page.items
                .filter(
                    (i) =>
                        !i.shows &&
                        !i.piece &&
                        !i.order &&
                        !i.in &&
                        !isStart(i) &&
                        i.role !== "choice",
                )
                .flatMap((i) => draw(i.box, i)),
            ...["+matte", "-type", "TrueColor", "BMP3:-"],
        ],
        { maxBuffer: 1 << 24, windowsHide: true },
    );
    return stdout?.length && { ...readBitmap(stdout), scale };
}

/** Whether a picture hides nearly all that lies behind it. Its corners may be round. */
export function isOpaque(file, gm) {
    if (/\.jpe?g$/i.test(file)) return true;
    if (!gm) return false;
    const [onWhite, onBlack] = ["#ffffff", "#000000"].map((ground) =>
        drawScene(
            { items: [{ image: file, box: [0, 0, 100, 100] }] },
            [100, 100],
            { gm, find: () => file, ground },
        ),
    );
    if (!onWhite || !onBlack) return false;
    let same = 0;
    for (let i = 0; i < onWhite.pixels.length; i += 3)
        same += Number(Math.abs(onWhite.pixels[i] - onBlack.pixels[i]) < 40);
    return same / (onWhite.pixels.length / 3) > 0.9;
}

/** Whether an item of a plan is the button that starts the game. */
export const isStart = (item) => item.start ?? item.role === "play";

/** The colors in a part of a scene, or in all of it, the most frequent first: [{ rgb, lab, share }]. Colors that look alike count as one. */
export function colorsIn({ width, height, scale, pixels }, box) {
    const [x, y, w, h] = box?.map((n) => n * scale) ?? [0, 0, width, height];
    const counts = new Map();
    let all = 0;
    const until = (n, most) => Math.min(most, Math.ceil(n));
    for (let j = Math.max(0, Math.floor(y)); j < until(y + h, height); j++)
        for (let i = Math.max(0, Math.floor(x)); i < until(x + w, width); i++) {
            const at = 3 * (j * width + i);
            const rgb = [...pixels.subarray(at, at + 3)];
            const key = rgb.map((v) => v >> 4).join();
            const known = counts.get(key) ?? { sum: [0, 0, 0], n: 0 };
            known.n++;
            rgb.forEach((v, k) => (known.sum[k] += v));
            counts.set(key, known);
            all++;
        }
    const groups = [];
    for (const { sum, n } of [...counts.values()].sort((a, b) => b.n - a.n)) {
        const rgb = sum.map((v) => Math.round(v / n));
        const lab = toLab(rgb);
        const like = groups.find((g) => apart(g.lab, lab) < 0.07);
        if (like) like.share += n / all;
        else groups.push({ rgb, lab, share: n / all });
    }
    return groups.sort((a, b) => b.share - a.share);
}

/** What a button must differ from what is behind it, and its words from the button. */
const kLeast = { behind: 3, words: 4.5 };
/** How far apart the hues of two colors are, whatever their lightness. */
const hueApart = (a, b) => Math.hypot(a.a - b.a, a.b - b.b);
const isRed = ({ a, b, strength }) =>
    strength > 0.1 && Math.abs(Math.atan2(b, a) - 0.45) < 0.25;
/** Two colors that are nearer than this look alike at a glance. */
const kAlike = 0.13;

/** White, or else a dark shade of the button's own color. */
function wordsOn(rgb) {
    const white = [255, 255, 255];
    if (contrast(white, rgb) >= kLeast.words) return "#ffffff";
    return toHex(
        sameHue(rgb)
            .filter((c) => contrast(c, rgb) >= 7)
            .at(-1) ?? [0, 0, 0],
    );
}

/** How much of what is behind a button differs enough from its color, from 0 to 1. */
export const clearShare = (color, behind) => {
    const all = behind.reduce((sum, b) => sum + b.share, 0);
    const clear = behind.filter(
        (b) => contrast(rgbOf(color), b.rgb) >= kLeast.behind,
    );
    return clear.reduce((sum, b) => sum + b.share, 0) / (all || 1);
};

/**
 * The colors for the buttons: { background, words, clear, score }, with a higher `score` for a better one. `behind` are the colors behind the buttons and `scenes` those of each whole
 * page, as colorsIn gives them, `own` the color of the original's button, `pieces` those of what the reader moves or chooses, and
 * `page` that of the page and its messages.
 */
export function chooseButtonColors({ behind, scenes, own, pieces, page }) {
    const isThere = (c) =>
        c.lab.strength >= 0.06 &&
        c.share >= (c.lab.strength > 0.12 ? 0.0015 : 0.004);
    /** How much of a scene has about this color. */
    const shareIn = (scene, lab) =>
        scene
            .filter((c) => apart(c.lab, lab) < 0.08)
            .reduce((sum, c) => sum + c.share, 0);
    // A color must belong to each of the scenes.
    const sources = scenes
        .flat()
        .filter(isThere)
        .map((c) => ({
            ...c,
            wish:
                scenes.reduce(
                    (sum, scene) =>
                        sum + Math.min(0.35, Math.sqrt(shareIn(scene, c.lab))),
                    0,
                ) / scenes.length,
        }))
        .sort((a, b) => b.wish - a.wish)
        .filter(
            (c, i, all) =>
                !all.slice(0, i).some((d) => apart(c.lab, d.lab) < 0.05),
        );
    const ownLab = isHex(own) ? toLab(rgbOf(own)) : undefined;
    if (ownLab?.strength >= 0.03)
        sources.push({ rgb: rgbOf(own), lab: ownLab, wish: 0.6 });
    const shareOfAll = behind.reduce((sum, b) => sum + b.share, 0) || 1;
    const labsOfPieces = pieces.filter(isHex).map((p) => toLab(rgbOf(p)));
    const best = (from) => {
        let found;
        for (const { rgb, lab, wish } of from)
            for (const shade of sameHue(rgb)) {
                const it = toLab(shade);
                const fromPieces = Math.min(
                    1,
                    ...labsOfPieces.map((p) => apart(p, it)),
                );
                const color = toHex(shade);
                const clear = clearShare(color, behind);
                const least = Math.min(
                    ...behind
                        .filter((b) => b.share >= 0.05)
                        .map((b) => contrast(shade, b.rgb)),
                );
                const hueFromPieces = Math.min(
                    1,
                    ...labsOfPieces.map((p) => hueApart(p, it)),
                );
                const hueFromBehind = behind.reduce(
                    (sum, b) => sum + b.share * hueApart(b.lab, it),
                    0,
                );
                const score =
                    // Nearly all of it must be clear. The rest is taste.
                    20 * Math.min(clear, 0.9) +
                    (fromPieces < kAlike ? -4 : 0) +
                    -8 * Math.max(0, 0.1 - hueFromPieces) +
                    wish +
                    // White words look cleanest, where the scene allows a button that is dark enough.
                    (wordsOn(shade) === "#ffffff" ? 0.25 : 0) +
                    // Nearly black is dull, and on a middle tone neither white nor dark words are clear.
                    -6 * Math.max(0, 0.43 - it.l) +
                    Math.min(7, contrast(rgbOf(wordsOn(shade)), shade)) * 0.12 +
                    Math.min(it.strength, 0.2) * 4 +
                    (Math.min(0.2, hueFromBehind / shareOfAll) * 3 +
                        Math.min(least, 6) * 0.06) -
                    apart(lab, it) * 1.2 +
                    // Red says that something was wrong, unless the author chose it.
                    (isRed(it) && !(ownLab && isRed(ownLab)) ? -0.7 : 0) +
                    (isHex(page) && contrast(shade, rgbOf(page)) >= 3
                        ? 0.15
                        : 0);
                if (!found || score > found.score)
                    found = { color, clear, fromPieces, score };
            }
        return found;
    };
    let chosen = best(sources);
    if (!chosen || chosen.clear < 0.9 || chosen.fromPieces < kAlike) {
        // The scene has nothing that would do. A color from the other side of the color wheel goes with it.
        const main = scenes.flat().find((c) => c.lab.strength >= 0.04)?.lab;
        const angle = main ? Math.atan2(main.b, main.a) : 0.5;
        const accents = [180, 150, 210, 120, 240].flatMap((turn) => {
            const to = angle + (turn / 180) * Math.PI;
            for (let strength = 0.16; strength > 0.03; strength -= 0.02) {
                const rgb = fromLab({
                    l: 0.6,
                    a: strength * Math.cos(to),
                    b: strength * Math.sin(to),
                });
                if (rgb) return [{ rgb, lab: toLab(rgb), wish: 0 }];
            }
            return [];
        });
        const accent = best(accents);
        if (accent && (!chosen || accent.score > chosen.score + 0.5))
            chosen = accent;
    }
    return {
        background: chosen.color,
        words: wordsOn(rgbOf(chosen.color)),
        clear: chosen.clear,
        score: chosen.score,
    };
}
