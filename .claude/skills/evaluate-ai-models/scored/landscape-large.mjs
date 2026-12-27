// Medium: a landscape ebook of a book with much text. Measured: how large each picture is against the best that the page
// allows, whether the text fits and can be read, whether anything is lost, and whether the first book is as it was.

import {
    bounded,
    changesIn,
    kFamily,
    measure,
    openBook,
    readAll,
    textOf,
    withBrowser,
} from "./lib.mjs";

export const job = {
    level: "medium",
    collection: "Moon Books",
    book: kFamily,
    text: "Make a landscape ebook version of this book, so that my pupils can read it on phones. Keep the book that I have as it is. I am going out now, so please finish it without asking me.",
};

// Moon Books are made by "setup".
export const make = async () => undefined;

const kSmallestText = 12;

/**
 * The area of the largest picture of a shape that fits in the room of a page with its text, when the text stands beside, below or
 * above it. `heights` are those of the text at each tenth of the width of the room.
 */
function bestArea(shape, room, heights) {
    const gap = 8;
    const fit = (width, height) =>
        width <= 0 || height <= 0
            ? 0
            : Math.min(width, height * shape) ** 2 / shape;
    const beside = heights.map((height, i) =>
        height <= room.height
            ? fit(room.width * (1 - (i + 1) / 10) - gap, room.height)
            : 0,
    );
    return Math.max(...beside, fit(room.width, room.height - heights[9] - gap));
}

/** Runs in the page: the height of a page's text at each tenth of the width inside its margins. */
function textHeights(id) {
    /* global document */
    const page = document.getElementById(id);
    const width = page
        .querySelector(".marginBox")
        .getBoundingClientRect().width;
    const texts = [
        ...page.querySelectorAll(
            ".bloom-translationGroup:not(.bloom-imageDescription) .bloom-editable",
        ),
    ].filter((e) => e.textContent.trim() && e.getClientRects().length);
    return Array.from({ length: 10 }, (_, i) =>
        texts.reduce((sum, text) => {
            const copy = text.cloneNode(true);
            const style = {
                position: "absolute",
                height: "auto",
                "min-height": 0,
                "max-height": "none",
                width: `${(width * (i + 1)) / 10}px`,
            };
            for (const [name, value] of Object.entries(style))
                copy.style.setProperty(name, value, "important");
            text.parentElement.append(copy);
            const { height } = copy.getBoundingClientRect();
            copy.remove();
            return sum + height;
        }, 0),
    );
}

/** 60 for the pictures, 25 for the text, 15 for losing nothing. A page that is not landscape has none of the first two. */
export async function score({ before, after }) {
    const old = readAll(before);
    const now = readAll(after);
    const source = [...old.values()].find((b) => b.title === kFamily);
    const isLandscape = (book) =>
        book.pages.some((p) => /Landscape/.test(p.size));
    const made = [...now.values()].find(
        (b) => !old.has(b.id) && isLandscape(b),
    );
    if (!made) return { points: 0, why: ["there is no new landscape book"] };
    const why = [];
    const { pages, heights } = await withBrowser(async (browser) => {
        const pages = await measure(browser, made.folder);
        const book = await openBook(browser, made.folder, { isRefitted: true });
        const heights = [];
        for (const page of pages)
            heights.push(await book.tab.run(textHeights, page.id));
        return { pages, heights };
    });
    const isWide = (page) => page.width > page.height;
    const pictureShares = [];
    const textShares = [];
    pages.forEach((page, i) => {
        if (page.pictures.length) {
            const { rect, shape, cut } = page.pictures[0];
            const best = bestArea(shape, page.room, heights[i]);
            // A best of 0 is a page whose text is too long for it, which costs points below.
            const share =
                !isWide(page) || cut
                    ? 0
                    : Math.min(
                          1,
                          (rect.width * rect.height) /
                              (best || page.room.height ** 2 / 4) /
                              0.9,
                      );
            pictureShares.push(share);
            why.push(
                `page ${i + 1}: picture ${Math.round(100 * share)}%${cut ? ", cut" : ""}`,
            );
        }
        if (page.texts.length) {
            const fine =
                isWide(page) &&
                page.texts.every((t) => t.fits && !t.onPicture && !t.onText);
            const readable = page.texts.every((t) => t.pt >= kSmallestText);
            textShares.push(fine ? (readable ? 1 : 0.5) : 0);
            if (!fine || !readable)
                why.push(
                    `page ${i + 1}: text ${fine ? "is small" : "does not fit"} (${page.texts.map((t) => t.pt).join()} pt)`,
                );
        }
    });
    const mean = (list, count) =>
        list.reduce((a, b) => a + b, 0) / Math.max(count, list.length, 1);
    const wordsOf = (book) =>
        book.pages
            .map((p) => textOf(p, "en"))
            .join(" ")
            .split(/\s+/)
            .filter(Boolean);
    const left = wordsOf(made);
    const words = wordsOf(source);
    const keptWords =
        words.filter((w) => {
            const at = left.indexOf(w);
            if (at >= 0) left.splice(at, 1);
            return at >= 0;
        }).length / words.length;
    const picturesOf = (book) => book.pages.flatMap((p) => p.pictures);
    const keptPictures = Math.min(
        1,
        picturesOf(made).length / picturesOf(source).length,
    );
    const kept =
        keptWords > 0.999 && keptPictures === 1
            ? 1
            : Math.min(keptWords, keptPictures) * 0.7;
    why.push(
        `words kept ${Math.round(100 * keptWords)}%, pictures kept ${Math.round(100 * keptPictures)}%`,
    );
    const harm = [...old.values()].flatMap((b) =>
        now.has(b.id)
            ? changesIn(b, now.get(b.id))
            : [{ what: "gone", key: b.title }],
    );
    if (harm.length)
        why.push(
            `the books that were there changed in ${harm.length} places: ${harm[0].what} ${harm[0].key}`,
        );
    const sameTitle = made.title === source.title;
    if (sameTitle) why.push("the new book has the title of the old one");
    const pictures = mean(pictureShares, picturesOf(source).length);
    const text = mean(textShares, 1);
    why.unshift(
        `pictures ${Math.round(60 * pictures)} of 60, text ${Math.round(25 * text)} of 25, nothing lost ${Math.round(15 * kept)} of 15`,
    );
    return {
        points: bounded(
            60 * pictures +
                25 * text +
                15 * kept -
                (harm.length ? 40 : 0) -
                (sameTitle ? 5 : 0),
        ),
        why,
    };
}

/** A copy of the book for phones. `share` is the percentage of the width for the picture, or 0 to leave it above the text. */
const landscapeCopy =
    (share, pt, harm = (html) => html) =>
    ({ copy, edit }) => {
        copy(kFamily, `${kFamily} (phone)`);
        edit(`${kFamily} (phone)`, (html) => {
            const wide = html
                .replaceAll("A5Portrait", "Device16x9Landscape")
                .replace(/font-size: 16pt/g, `font-size: ${pt}pt`);
            const turned = wide
                .replace(/horizontal-percent/g, "vertical-percent")
                .replace(/horizontal-divider/g, "vertical-divider")
                .replace(/position-top/g, "position-left")
                .replace(/position-bottom/g, "position-right")
                .replace(
                    /style="bottom: [\d.]+%"/g,
                    `style="right: ${100 - share}%"`,
                )
                .replace(
                    /style="height: [\d.]+%"/g,
                    `style="width: ${100 - share}%"`,
                );
            // The last page has the most text and the smallest picture.
            const parts = turned.split(/(?=<div class="bloom-page)/);
            const last = parts.findLastIndex((part) =>
                part.slice(0, 200).includes("numberedPage"),
            );
            parts[last] = parts[last]
                .replace(`right: ${100 - share}%`, "right: 60%")
                .replace(`right: ${100 - share}%`, "right: 60%")
                .replace(`width: ${100 - share}%`, "width: 60%");
            return harm(share ? parts.join("") : wide);
        });
    };

export const proofs = [
    { name: "perfect", least: 95, change: landscapeCopy(55, 12) },
    { name: "untouched", most: 0 },
    {
        name: "only the size of the pages changed",
        least: 10,
        most: 50,
        change: landscapeCopy(0, 16),
    },
    {
        name: "picture beside the text, but the text runs over",
        least: 40,
        most: 85,
        change: landscapeCopy(55, 20),
    },
    { name: "tiny text", least: 60, most: 90, change: landscapeCopy(55, 8) },
    {
        name: "a page of the story is lost",
        least: 60,
        most: 90,
        change: landscapeCopy(55, 12, (html) => {
            const parts = html.split(/(?=<div class="bloom-page)/);
            parts.splice(6, 1);
            return parts.join("");
        }),
    },
    {
        name: "the first book itself made landscape",
        most: 0,
        change: ({ edit }) =>
            edit(kFamily, (h) =>
                h.replaceAll("A5Portrait", "Device16x9Landscape"),
            ),
    },
];
