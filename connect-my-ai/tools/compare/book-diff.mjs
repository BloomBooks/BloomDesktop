// Says what differs between two states of one book, as lists of plain facts.

import { describeLayout, readBook, readableText } from "./book-model.mjs";
import { kSettingsFiles } from "./book-folders.mjs";
import { isWrittenByBloom } from "../lib/collection-files.mjs";
import {
    findLocalizationFolder,
    languagesIn,
    readFolder,
} from "../features/translations.mjs";

const kBookData = "book data";

// Book-wide values that Bloom works out again for itself, or that are settings and not text.
const kNotText =
    /branding|^(coverImage\d*|languagesOfBook|licenseImage|licenseDescription|styleNumberSequence|contentLanguage\w*|topic|levelOfBook|.*Layout.*)$/i;

/** Positions in `values` that are out of order, found from the longest run that is in order. */
function outOfOrder(values) {
    const length = [];
    const previous = [];
    let best = -1;
    values.forEach((value, i) => {
        length[i] = 1;
        previous[i] = -1;
        for (let j = 0; j < i; j++)
            if (values[j] < value && length[j] + 1 > length[i]) {
                length[i] = length[j] + 1;
                previous[i] = j;
            }
        if (best < 0 || length[i] > length[best]) best = i;
    });
    const inOrder = new Set();
    for (let i = best; i >= 0; i = previous[i]) inOrder.add(i);
    return values.map((_, i) => i).filter((i) => !inOrder.has(i));
}

/** How alike two texts are, from 0 to 1, by the pairs of letters that they share. */
function likeness(a, b) {
    const pairs = (s) => {
        const counts = new Map();
        for (let i = 0; i < s.length - 1; i++)
            counts.set(
                s.slice(i, i + 2),
                (counts.get(s.slice(i, i + 2)) ?? 0) + 1,
            );
        return counts;
    };
    const left = pairs(a);
    const right = pairs(b);
    let shared = 0;
    for (const [pair, count] of left)
        shared += Math.min(count, right.get(pair) ?? 0);
    return (2 * shared) / Math.max(1, a.length + b.length - 2);
}

/** Removes from both lists the items for which `test` holds, and returns them as pairs. */
function takePairs(left, right, test) {
    const pairs = [];
    for (let i = 0; i < left.length; ) {
        const j = right.findIndex((r) => test(left[i], r));
        if (j < 0) i++;
        else pairs.push([left.splice(i, 1)[0], right.splice(j, 1)[0]]);
    }
    return pairs;
}

const everyWord = (page) => page.texts.map((t) => t.text).join("\n");
const everyPicture = (page) => page.pictures.map((p) => p.name).join("\n");

/** Pairs the pages of the two states. */
function pairPages(before, after) {
    const left = [...before];
    const right = [...after];
    const pairs = [
        ...takePairs(
            left,
            right,
            (b, a) => b.id && b.id === a.id && b.matter === a.matter,
        ),
        // Bloom makes the front and back matter again, with new ids, each time it opens a book.
        ...takePairs(left, right, (b, a) => b.matter && b.matter === a.matter),
    ];
    const contentLeft = left.filter((p) => !p.matter);
    const contentRight = right.filter((p) => !p.matter);
    pairs.push(
        ...takePairs(
            contentLeft,
            contentRight,
            (b, a) => b.id && a.lineage.includes(b.id),
        ),
        ...takePairs(
            contentLeft,
            contentRight,
            (b, a) =>
                everyWord(b) + everyPicture(b) !== "" &&
                everyWord(b) === everyWord(a) &&
                everyPicture(b) === everyPicture(a),
        ),
        ...takePairs(
            contentLeft,
            contentRight,
            (b, a) => likeness(everyWord(b), everyWord(a)) > 0.6,
        ),
    );
    // What is left between the same two paired pages is taken to be the same pages, if the count
    // agrees: a translated copy of a book has new ids and new words.
    const partner = new Map(pairs);
    const gapOf = (page, pages, isPaired) =>
        pages.slice(0, page.position - 1).findLast((p) => isPaired(p)) ?? null;
    const gaps = new Map();
    for (const page of contentLeft) {
        const gap = gapOf(page, before, (p) => partner.has(p));
        gaps.set(gap && partner.get(gap), [
            ...(gaps.get(gap && partner.get(gap)) ?? []),
            page,
        ]);
    }
    const pairedRight = new Set(partner.values());
    for (const [gap, pagesLeft] of gaps) {
        const pagesRight = contentRight.filter(
            (p) => gapOf(p, after, (q) => pairedRight.has(q)) === gap,
        );
        if (pagesRight.length !== pagesLeft.length) continue;
        pagesLeft.forEach((page, i) => pairs.push([page, pagesRight[i]]));
    }
    const isPaired = new Set(pairs.flat());
    return {
        pairs: pairs.sort((x, y) => x[0].position - y[0].position),
        removed: before.filter((p) => !isPaired.has(p)),
        added: after.filter((p) => !isPaired.has(p)),
    };
}

/** What kind of difference there is between two texts: undefined, spacing, encoding or wording. */
function differenceInText(b, a) {
    if (b.text !== a.text)
        return b.text.normalize("NFC") === a.text.normalize("NFC")
            ? "encoding"
            : "wording";
    // Line breaks and indents in the file itself show nothing; a non-breaking space does.
    const asStored = (t) => t.raw.replace(/[ \t\r\n]+/g, " ");
    if (asStored(b) !== asStored(a) || b.paragraphs !== a.paragraphs)
        return "spacing";
    return undefined;
}

export function compareBooks(before, after) {
    const found = {
        text: {
            wording: [],
            moved: [],
            spacing: [],
            formatting: [],
            visibility: [],
        },
        pictures: { changed: [], placed: [] },
        audio: { changed: [], notes: [] },
        pages: { content: [], matter: [] },
        layout: {
            panesRemoved: 0,
            panesAdded: 0,
            emptyPanesRemoved: 0,
            emptyPanesLeft: 0,
            pages: [],
            onPictures: [],
        },
        styles: [],
        settings: [],
        files: { added: [], removed: [], changed: [], writtenByBloom: 0 },
        problems: [],
    };
    compareFiles(before, after, found);
    compareSettings(before, after, found);

    const noFileChanged = !["added", "removed", "changed"].some(
        (list) => found.files[list].length,
    );
    const pageFiles = [before.pageFile, after.pageFile];
    if (!pageFiles[0] && !pageFiles[1] && noFileChanged) return found;
    if (!pageFiles[0] || !pageFiles[1]) {
        const side = pageFiles[0] ? "after" : "before";
        found.pagesNotCompared = true;
        found.problems.push(
            `The book has no page file (.htm) ${side}, or several and none named like its folder, so its pages were not compared`,
        );
        return found;
    }
    const files = pageFiles.map((f, i) => [before, after][i].files.get(f));
    if (files[0].isSameAs(files[1]) && noFileChanged) return found;

    const [old, now] = files.map((f) => readBook(f.readText()));
    if (!old.pages.length || !now.pages.length) found.pagesNotCompared = true;
    if (!now.pages.length)
        found.problems.push("The book has no pages after the change");
    const { pairs, removed, added } = pairPages(old.pages, now.pages);
    comparePages(old, now, pairs, removed, added, found);
    compareText(old, now, pairs, removed, added, found);
    comparePictures(before, after, old, now, pairs, removed, added, found);
    compareRecordings(before, after, old, now, pairs, removed, added, found);
    compareLayout(pairs, removed, added, found);
    comparePlacesOnPictures(pairs, found);
    compareStyles(old.styles, now.styles, found);
    return found;
}

// ---- pages and layout ----

/** The entries of a list that another one lacks. One that stands twice must be there twice. */
function without(list, other) {
    const rest = [...other];
    return list.filter((entry) => {
        const at = rest.indexOf(entry);
        if (at >= 0) rest.splice(at, 1);
        return at < 0;
    });
}

function comparePages(old, now, pairs, removed, added, found) {
    if (old.kinds.join() !== now.kinds.join())
        found.settings.push({
            file: kBookData,
            field: "kind of reader",
            before: old.kinds.join(" ") || "none",
            after: now.kinds.join(" ") || "none",
        });
    const holds = (p) =>
        `${p.texts.length} texts, ${p.pictures.length} pictures, ${p.recordings.length} recordings`;
    for (const page of removed)
        (page.matter ? found.pages.matter : found.pages.content).push({
            change: "removed",
            page: page.name,
            detail: holds(page),
        });
    for (const page of added)
        (page.matter ? found.pages.matter : found.pages.content).push({
            change: "added",
            page: page.name,
            detail: holds(page),
        });
    const content = pairs.filter(([b]) => !b.matter);
    const moved = outOfOrder(content.map(([, a]) => a.position));
    for (const i of moved)
        found.pages.content.push({
            change: "moved",
            page: content[i][0].name,
            detail: `now ${content[i][1].name}`,
        });
    for (const [b, a] of pairs) {
        const list = b.matter ? found.pages.matter : found.pages.content;
        if (!b.matter && b.id !== a.id)
            list.push({
                change: "id changed",
                page: b.name,
                detail: `${b.id} to ${a.id}`,
            });
        if (b.size !== a.size)
            list.push({
                change: "page size",
                page: b.name,
                detail: `${b.size || "none"} to ${a.size || "none"}`,
            });
        let marks = [without(b.marks, a.marks), without(a.marks, b.marks)];
        // The same marks may be on other parts of the page, as when another answer of a quiz is the right one.
        if (!marks.some((m) => m.length))
            marks = [
                without(b.placedMarks, a.placedMarks),
                without(a.placedMarks, b.placedMarks),
            ];
        if (!b.matter && marks.some((m) => m.length))
            list.push({
                change: "settings on the page",
                page: b.name,
                detail: [
                    marks[0].length && `lost ${marks[0].join(", ")}`,
                    marks[1].length && `gained ${marks[1].join(", ")}`,
                ]
                    .filter(Boolean)
                    .join(", "),
            });
        const lost = b.classes.filter((c) => !a.classes.includes(c));
        const gained = a.classes.filter((c) => !b.classes.includes(c));
        if (lost.length || gained.length)
            list.push({
                change: "page classes",
                page: b.name,
                detail: [
                    lost.length && `lost ${lost.join(" ")}`,
                    gained.length && `gained ${gained.join(" ")}`,
                ]
                    .filter(Boolean)
                    .join("; "),
            });
        if (!b.matter && b.activity !== a.activity)
            list.push({
                change: "activity",
                page: b.name,
                detail: `${b.activity || "none"} to ${a.activity || "none"}`,
            });
    }
    const already = repeatedIds(old.pages);
    for (const id of repeatedIds(now.pages))
        if (!already.has(id))
            found.problems.push(`Two pages have the id ${id}`);
}

const repeatedIds = (pages) =>
    new Set(
        pages
            .map((p) => p.id)
            .filter((id, i, ids) => id && ids.indexOf(id) !== i),
    );

function compareLayout(pairs, removed, added, found) {
    const layout = found.layout;
    for (const [b, a] of pairs) {
        layout.emptyPanesLeft += a.emptyPanes;
        const was = describeLayout(b.layout);
        const is = describeLayout(a.layout);
        if (was === is) continue;
        layout.panesRemoved += Math.max(0, b.panes - a.panes);
        layout.panesAdded += Math.max(0, a.panes - b.panes);
        layout.emptyPanesRemoved += Math.max(0, b.emptyPanes - a.emptyPanes);
        layout.pages.push({ page: b.name, before: was, after: is });
    }
    for (const p of added) layout.emptyPanesLeft += p.emptyPanes;
}

/**
 * What somebody moved, resized, cropped, turned or flipped on a picture, or whose bubble they gave another look. Bloom
 * moves all of it together when the picture gets more or less room, so only a difference in the place
 * within the picture counts. Without a picture and with another size, we can't tell, and say nothing.
 */
function comparePlacesOnPictures(pairs, found) {
    // Bloom's own rounding, and the pixel by which it lets a picture stick out of its frame.
    const kTolerance = 0.015;
    const differ = (b, a) =>
        b.some((n, i) => Math.abs((n ?? 0) - (a[i] ?? 0)) > kTolerance);
    /** The crop as fractions of the box that shows the picture. */
    const cropOf = ({ crop, place }) =>
        crop?.width && place.width && place.height
            ? [
                  crop.left / place.width,
                  crop.top / place.height,
                  crop.width / place.width,
              ]
            : [0, 0, 1];
    /** The middle and the size as fractions of the picture behind. */
    const placeIn = ({ place }, frame) => [
        (place.left + place.width / 2 - frame.left) / frame.width,
        (place.top + place.height / 2 - frame.top) / frame.height,
        place.width / frame.width,
        place.height / frame.height,
    ];
    const kInPixels = { left: 0, top: 0, width: 100, height: 100 };
    for (const [b, a] of pairs) {
        b.canvases.forEach((was, i) => {
            const is = a.canvases[i];
            // More or fewer canvases or things on them are found as pages, panes, texts and pictures.
            if (
                b.canvases.length !== a.canvases.length ||
                was.things.length !== is.things.length
            )
                return;
            was.things.forEach((x, j) => {
                const y = is.things[j];
                const changes = [];
                if (differ(cropOf(x), cropOf(y))) changes.push("cropped");
                if (x.transforms !== y.transforms)
                    changes.push("turned or flipped");
                if (
                    x.bubble &&
                    y.bubble &&
                    x.bubble !== y.bubble &&
                    !x.isBackground
                )
                    changes.push("another look");
                const isPlaced = [x, y].every(({ place }) =>
                    Object.values(place).every((n) => n !== undefined),
                );
                const sameSize = was.size === is.size;
                if (
                    !x.isBackground &&
                    isPlaced &&
                    ((was.frame && is.frame) || sameSize)
                ) {
                    const frames =
                        was.frame && is.frame
                            ? [was.frame, is.frame]
                            : [kInPixels, kInPixels];
                    const [before, after] = [
                        placeIn(x, frames[0]),
                        placeIn(y, frames[1]),
                    ];
                    if (differ(before.slice(0, 2), after.slice(0, 2)))
                        changes.push("moved");
                    // Bloom leaves a text its size when the picture changes.
                    if (sameSize && differ(before.slice(2), after.slice(2)))
                        changes.push("resized");
                }
                if (changes.length)
                    found.layout.onPictures.push({
                        page: b.name,
                        what: excerpt(x.what, 60),
                        change: changes.join(", "),
                    });
            });
        });
    }
}

/**
 * Added to a change that adds something, when that is on a page which is itself new. The name of a page does not
 * tell, because a new page gets the number that another page had before.
 */
const onAddedPage = (page, addedPages) =>
    addedPages.includes(page) && !page.matter ? { isOnAddedPage: true } : {};

// ---- text ----

const excerpt = (text, max = 160) =>
    text.length > max ? `${text.slice(0, max)}...` : text;

/** The part where two long strings differ, with a little of what is around it. */
function aroundDifference(b, a, around = 40, max = 160) {
    let start = 0;
    while (start < b.length && b[start] === a[start]) start++;
    let end = 0;
    while (
        end < Math.min(b.length, a.length) - start &&
        b.at(-1 - end) === a.at(-1 - end)
    )
        end++;
    const cut = (s) => {
        const from = Math.max(0, start - around);
        const to = Math.min(s.length, s.length - end + around);
        return `${from ? "..." : ""}${excerpt(s.slice(from, to), max)}${to < s.length ? "..." : ""}`;
    };
    return { before: cut(b), after: cut(a) };
}

/**
 * Whether a text is Bloom's own translation of the string with this id. A translation that is not approved does not
 * count: Bloom writes those only for a person who turned on "Show translations which have not been approved yet",
 * and we cannot tell whether they did.
 */
function isBloomsTranslation({ lang, text }, id) {
    const folder = findLocalizationFolder();
    return (
        !!folder &&
        languagesIn(folder).includes(lang) &&
        readFolder(folder, lang).some(
            (u) => u.id === id && u.isApproved && u.target === text,
        )
    );
}

function compareText(old, now, pairs, removedPages, addedPages, found) {
    const lost = [];
    const gained = [];
    const isInBookData = (page, text) => {
        // Bloom fills the front and back matter from the book data, which is compared separately.
        if (!page.matter || !text.key) return false;
        const key = `${text.key} (${text.lang})`;
        return old.data.has(key) || now.data.has(key);
    };
    const textsOf = (page) => page.texts.filter((t) => !isInBookData(page, t));

    for (const page of removedPages)
        for (const text of textsOf(page)) lost.push({ page, text });
    for (const page of addedPages)
        for (const text of textsOf(page)) gained.push({ page, text });
    for (const [b, a] of pairs) {
        const left = textsOf(b);
        const right = textsOf(a);
        const sameLang = (x, y) => x.lang === y.lang;
        const same = takePairs(
            left,
            right,
            (x, y) => sameLang(x, y) && x.text === y.text,
        );
        const changed = [
            ...takePairs(
                left,
                right,
                (x, y) => sameLang(x, y) && x.key && x.key === y.key,
            ),
            ...takePairs(
                left,
                right,
                (x, y) =>
                    sameLang(x, y) &&
                    x.recordingIds.some((id) => y.recordingIds.includes(id)),
            ),
            ...takePairs(
                left,
                right,
                (x, y) => sameLang(x, y) && likeness(x.text, y.text) > 0.4,
            ),
        ];
        // One text in a language on each side is the same box with new words in it.
        const only = (list, lang) =>
            list.filter((t) => t.lang === lang).length === 1;
        changed.push(
            ...takePairs(
                left,
                right,
                (x, y) =>
                    sameLang(x, y) && only(left, x.lang) && only(right, x.lang),
            ),
        );

        const textsNow = textsOf(a);
        for (const lang of new Set(same.map(([x]) => x.lang))) {
            const inOrder = textsOf(b)
                .map((t) => same.find(([x]) => x === t && x.lang === lang))
                .filter(Boolean);
            for (const i of outOfOrder(
                inOrder.map(([, y]) => textsNow.indexOf(y)),
            ))
                found.text.moved.push({
                    page: b.name,
                    lang,
                    text: excerpt(inOrder[i][0].text),
                    to: `another place in the order of ${a.name}`,
                });
        }
        for (const [x, y] of [...same, ...changed])
            compareOneText(b.name, x, y, found);
        for (const text of left) lost.push({ page: b, text });
        // The groups in which Bloom writes translations, such as that of the line at the top of a quiz, with the id of
        // the string.
        const awaited = new Map(
            [...same, ...changed]
                .filter(([x]) => x.awaitsTranslationsOf)
                .map(([x, y]) => [y.group, x.awaitsTranslationsOf]),
        );
        for (const text of right)
            gained.push({
                page: a,
                text,
                isByBloom:
                    awaited.has(text.group) &&
                    isBloomsTranslation(text, awaited.get(text.group)),
            });
        compareCoverWithBookData(old, now, b, a, found);
        if (!b.matter && b.looseText !== a.looseText)
            found.text.wording.push({
                change: "changed",
                page: b.name,
                lang: "outside any text box",
                ...aroundDifference(b.looseText, a.looseText),
            });
    }
    for (const [x, y] of takePairs(
        lost,
        gained,
        (x, y) => x.text.lang === y.text.lang && x.text.text === y.text.text,
    ))
        found.text.moved.push({
            page: x.page.name,
            lang: x.text.lang,
            text: excerpt(x.text.text),
            to: y.page.name,
        });
    for (const { page, text } of lost)
        found.text.wording.push({
            change: "removed",
            page: page.name,
            lang: text.lang,
            before: excerpt(text.text),
        });
    for (const { page, text, isByBloom } of gained)
        found.text.wording.push({
            change: "added",
            page: page.name,
            lang: text.lang,
            after: excerpt(text.text),
            ...(isByBloom && { isByBloom }),
            ...onAddedPage(page, addedPages),
        });

    compareBookData(old.data, now.data, found);
}

function compareOneText(page, b, a, found) {
    const where = { page, lang: b.lang };
    const kind = differenceInText(b, a);
    if (kind === "wording")
        found.text.wording.push({
            change: "changed",
            ...where,
            ...aroundDifference(b.text, a.text),
        });
    else if (kind) {
        const detail =
            kind === "encoding"
                ? "the same letters, stored as different Unicode characters"
                : b.paragraphs !== a.paragraphs
                  ? `${b.paragraphs} paragraphs, now ${a.paragraphs}`
                  : "spaces, line breaks or invisible characters";
        found.text.spacing.push({
            ...where,
            text: excerpt(b.text, 60),
            detail,
        });
    }
    if (
        kind !== "wording" &&
        b.formatting !== a.formatting &&
        readableText(b.formatting.normalize("NFC")) !==
            readableText(a.formatting.normalize("NFC"))
    )
        found.text.formatting.push({
            ...where,
            ...aroundDifference(b.formatting, a.formatting),
        });
    if (b.style !== a.style)
        found.text.formatting.push({
            ...where,
            text: excerpt(b.text, 60),
            before: b.style || "no style",
            after: a.style || "no style",
        });
    if (b.visible !== a.visible)
        found.text.visibility.push({
            ...where,
            text: excerpt(b.text, 60),
            detail: a.visible
                ? "was hidden, now shows"
                : "was showing, now hidden",
        });
}

/** A change made to a cover page but not to the book data will be lost, which is worth saying. */
function compareCoverWithBookData(old, now, b, a, found) {
    for (const text of a.matter ? a.texts : []) {
        const key = `${text.key} (${text.lang})`;
        const stored = now.data.get(key);
        if (!text.key || !stored || stored.text === text.text) continue;
        const was = b.texts.find(
            (t) => t.key === text.key && t.lang === text.lang,
        );
        if (
            was &&
            was.text === old.data.get(key)?.text &&
            was.text !== text.text
        )
            found.problems.push(
                `${text.key} (${text.lang}) was changed on ${a.name} but not in #bloomDataDiv, so Bloom will put the old text back: "${excerpt(text.text, 60)}"`,
            );
    }
}

function compareBookData(old, now, found) {
    /** Another language in which the same text stands, or stood. Bloom copies such texts by itself. */
    const alsoIn = (side, { key, lang, text }) =>
        [...side.values()].find(
            (e) => e.key === key && e.lang !== lang && e.text === text,
        )?.lang;
    for (const key of new Set([...old.keys(), ...now.keys()])) {
        const b = old.get(key);
        const a = now.get(key);
        const { key: name, lang } = b ?? a;
        if (kNotText.test(name)) {
            if ((b?.text ?? "") !== (a?.text ?? ""))
                found.settings.push({
                    file: kBookData,
                    field: key,
                    before: excerpt(b?.text ?? "none", 60),
                    after: excerpt(a?.text ?? "none", 60),
                });
            continue;
        }
        const where = { page: `${kBookData}: ${name}`, lang };
        if (b?.text && a?.text) {
            const kind = differenceInText(b, a);
            if (kind === "wording")
                found.text.wording.push({
                    change: "changed",
                    ...where,
                    ...aroundDifference(b.text, a.text),
                });
            else if (kind === "encoding")
                found.text.spacing.push({
                    ...where,
                    text: excerpt(b.text, 60),
                    detail: "the same letters, stored as different Unicode characters",
                });
            else if (readableText(b.formatting) !== readableText(a.formatting))
                found.text.formatting.push({
                    ...where,
                    ...aroundDifference(b.formatting, a.formatting),
                });
        } else if (b?.text)
            found.text.wording.push({
                change: "removed",
                ...where,
                before: excerpt(b.text),
                alsoIn: alsoIn(now, b),
            });
        else if (a?.text)
            found.text.wording.push({
                change: "added",
                ...where,
                after: excerpt(a.text),
                alsoIn: alsoIn(old, a),
            });
    }
}

// ---- pictures ----

const describePane = (p) =>
    p
        ? `${Math.round(p.w * 100)}% wide by ${Math.round(p.h * 100)}% high at ${Math.round(p.x * 100)}%, ${Math.round(p.y * 100)}%`
        : "";
const samePlace = (p, q) =>
    !p ||
    !q ||
    ["x", "y", "w", "h"].every((k) => Math.abs(p[k] - q[k]) < 0.002);
const roundedBox = (box) =>
    box.replace(/-?\d+(\.\d+)?/g, (n) => String(Math.round(Number(n))));

function comparePictures(
    before,
    after,
    old,
    now,
    pairs,
    removedPages,
    addedPages,
    found,
) {
    const changes = found.pictures.changed;
    const coverOf = (book) =>
        [...book.data.values()]
            .filter(
                (e) =>
                    e.picture?.name &&
                    !/^placeHolder\.png$/i.test(e.picture.name),
            )
            .map((e) => e.picture);
    // On the front and back matter, Bloom puts the pictures: the cover's, which is in the book data,
    // and the logos. The exception is a cover that the person laid out for themselves.
    const onPage = (book, page) =>
        page.matter && !page.classes.includes("bloom-customLayout")
            ? []
            : page.pictures.filter(
                  (p) => !p.key || !book.data.has(`${p.key} (*)`),
              );
    const groups = [
        {
            name: "the cover",
            nowName: "the cover",
            left: coverOf(old),
            right: coverOf(now),
        },
        ...pairs.map(([b, a]) => ({
            name: b.name,
            nowName: a.name,
            left: onPage(old, b),
            right: onPage(now, a),
        })),
        ...removedPages.map((p) => ({
            name: p.name,
            left: onPage(old, p),
            right: [],
        })),
        ...addedPages.map((p) => ({
            nowName: p.name,
            left: [],
            right: onPage(now, p),
            isNew: onAddedPage(p, addedPages),
        })),
    ];
    const lost = [];
    const gained = [];
    const pagesUsing = new Map();
    for (const { name, nowName, left, right, isNew } of groups) {
        const inOrder = [...left];
        const same = takePairs(left, right, (b, a) => b.name === a.name).sort(
            (x, y) => inOrder.indexOf(x[0]) - inOrder.indexOf(y[0]),
        );
        for (const [b, a] of same) {
            pagesUsing.set(b.name, [...(pagesUsing.get(b.name) ?? []), name]);
            comparePictureDetails(name, b, a, found);
        }
        // The same picture under a new file name is not a different picture.
        const isSameFile = (b, a) => {
            const files = [before.find(b.name), after.find(a.name)];
            return files[0] && files[1] && files[0].isSameAs(files[1]);
        };
        for (const [b, a] of takePairs(left, right, isSameFile)) {
            found.pictures.placed.push({
                change: "file renamed",
                page: name,
                picture: b.name,
                detail: `now ${a.name}`,
            });
            comparePictureDetails(name, b, a, found);
        }
        while (left.length && right.length)
            changes.push({
                change: "replaced",
                page: name,
                picture: left.shift().name,
                detail: `now ${right.shift().name}`,
            });
        left.forEach((p) => lost.push({ page: name, picture: p }));
        right.forEach((p) => gained.push({ page: nowName, picture: p, isNew }));
    }
    for (const [x, y] of takePairs(
        lost,
        gained,
        (x, y) => x.picture.name === y.picture.name,
    )) {
        found.pictures.placed.push({
            change: "moved to another page",
            page: x.page,
            picture: x.picture.name,
            detail: `now on ${y.page}`,
        });
        pagesUsing.set(x.picture.name, [y.page]);
        comparePictureDetails(
            x.page,
            x.picture,
            { ...y.picture, pane: undefined, box: x.picture.box },
            found,
        );
    }
    for (const { page, picture } of lost)
        changes.push({ change: "removed", page, picture: picture.name });
    for (const { page, picture, isNew } of gained) {
        changes.push({
            change: "added",
            page,
            picture: picture.name,
            ...isNew,
        });
        if (!after.find(picture.name))
            found.problems.push(
                `${page} uses the picture ${picture.name}, which is not in the book folder`,
            );
    }
    for (const [name, pages] of pagesUsing) {
        const files = [before.find(name), after.find(name)];
        if (files[0] && !files[1])
            changes.push({
                change: "file missing",
                page: pages.join(", "),
                picture: name,
            });
        else if (files[0] && files[1] && !files[0].isSameAs(files[1]))
            changes.push({
                change: "file changed",
                page: pages.join(", "),
                picture: name,
                detail: `${files[0].size} bytes, now ${files[1].size}`,
            });
    }
}

function comparePictureDetails(page, b, a, found) {
    for (const field of ["copyright", "creator", "license"]) {
        const [was, is] = [b.credit[field], a.credit[field]];
        if (was === is) continue;
        const change =
            was && !is
                ? `${field} lost`
                : was
                  ? `${field} changed`
                  : `${field} added`;
        found.pictures.changed.push({
            change,
            page,
            picture: b.name,
            detail: `"${was}" to "${is}"`,
        });
    }
    if (!samePlace(b.pane, a.pane))
        found.pictures.placed.push({
            change: "room on the page",
            page,
            picture: b.name,
            detail: `${describePane(b.pane)}, now ${describePane(a.pane)}`,
        });
    else if (roundedBox(b.box) !== roundedBox(a.box))
        found.pictures.placed.push({
            change: "position, size or cropping",
            page,
            picture: b.name,
            detail: `${b.box || "none"}, now ${a.box || "none"}`,
        });
}

// ---- recordings, sounds, videos and widgets ----

const kSoundTypes = ["mp3", "wav", "m4a", "ogg", "webm"];
const recordingFile = (folder, id) =>
    kSoundTypes.map((t) => folder.find(`audio/${id}.${t}`)).find(Boolean);

function compareRecordings(
    before,
    after,
    old,
    now,
    pairs,
    removedPages,
    addedPages,
    found,
) {
    const changes = found.audio.changed;
    const collect = (book) => {
        const recordings = new Map();
        const places = [
            ...book.pages.map((p) => [p.name, p, p.matter]),
            [kBookData, book.dataContent, true],
        ];
        for (const [page, content, isCopy] of places)
            for (const r of content.recordings) {
                const known = recordings.get(r.id);
                if (!known)
                    recordings.set(r.id, {
                        ...r,
                        page,
                        isNew: onAddedPage(content, addedPages),
                        contentPages: isCopy ? 0 : 1,
                    });
                else if (!isCopy) known.contentPages++;
            }
        return recordings;
    };
    const was = collect(old);
    const is = collect(now);
    let markedOnly = 0;
    for (const [id, b] of was) {
        const a = is.get(id);
        const files = [recordingFile(before, id), recordingFile(after, id)];
        const what = { page: b.page, recording: id, text: excerpt(b.text, 80) };
        if (!files[0]) {
            // Marked for recording, but nobody has recorded it, so there is nothing to lose.
            if (!a || a.text !== b.text) markedOnly++;
            if (files[1]) changes.push({ change: "recorded", ...what });
            continue;
        }
        if (!a)
            changes.push({
                change: "lost",
                ...what,
                detail: files[1]
                    ? "its file is still in the folder, but no text uses it"
                    : "its file is gone too",
            });
        else if (!files[1]) changes.push({ change: "file missing", ...what });
        else {
            const sameSound = files[0].isSameAs(files[1]);
            if (
                a.text !== b.text &&
                a.text.normalize("NFC") !== b.text.normalize("NFC")
            )
                changes.push({
                    change: sameSound
                        ? "text changed but the recording did not, so they no longer match"
                        : "text and recording both changed",
                    ...what,
                    ...aroundDifference(b.text, a.text),
                });
            else if (!sameSound)
                changes.push({ change: "recording changed", ...what });
            if (a.timings !== b.timings)
                found.audio.notes.push({
                    change: "highlighting times changed",
                    ...what,
                });
        }
    }
    for (const [id, a] of is) {
        if (!was.has(id) && recordingFile(after, id))
            changes.push({
                change: "added",
                page: a.page,
                recording: id,
                text: excerpt(a.text, 80),
                ...a.isNew,
            });
        if (
            a.contentPages > 1 &&
            a.contentPages > (was.get(id)?.contentPages ?? 0)
        )
            found.problems.push(
                `The recording ${id} is used in ${a.contentPages} places; a copied text needs an id of its own`,
            );
    }
    if (markedOnly)
        found.audio.notes.push({
            change: `${markedOnly} texts that were marked for recording but never recorded were changed or removed`,
        });

    const media = [
        ["sound", "sounds", (m) => `audio/${m.name}`],
        ["video", "videos", (m) => m.name],
        ["activity", "widgets", (m) => m.name],
    ];
    const groups = [
        [kBookData, old.dataContent, now.dataContent],
        ...pairs.map(([b, a]) => [b.name, b, a]),
        ...removedPages.map((p) => [p.name, p, undefined]),
        ...addedPages.map((p) => [p.name, undefined, p]),
    ];
    for (const [word, list, fileOf] of media)
        for (const [page, b, a] of groups) {
            const left = [...(b?.[list] ?? [])];
            const right = [...(a?.[list] ?? [])];
            for (const [x, y] of takePairs(
                left,
                right,
                (x, y) => x.name === y.name && x.use === y.use,
            )) {
                const files = [before.find(fileOf(x)), after.find(fileOf(y))];
                const what = { page, [word]: x.name };
                if (files[0] && !files[1])
                    changes.push({ change: `${word} file missing`, ...what });
                else if (files[0] && files[1] && !files[0].isSameAs(files[1]))
                    changes.push({ change: `${word} file changed`, ...what });
                if (x.trim !== y.trim)
                    changes.push({
                        change: `${word} trimmed differently`,
                        ...what,
                        detail: `${x.trim || "whole"} to ${y.trim || "whole"}`,
                    });
                if (x.volume !== y.volume)
                    changes.push({
                        change: `${word} volume changed`,
                        ...what,
                        detail: `${x.volume || "not set"} to ${y.volume || "not set"}`,
                    });
            }
            for (const m of left)
                changes.push({
                    change: `${word} removed`,
                    page,
                    [word]: m.name,
                });
            for (const m of right)
                changes.push({
                    change: `${word} added`,
                    page,
                    [word]: m.name,
                    ...onAddedPage(a, addedPages),
                });
        }
}

// ---- styles, settings and files ----

function compareStyles(old, now, found) {
    for (const selector of new Set([...old.keys(), ...now.keys()])) {
        const [before, after] = [
            old.get(selector) ?? "none",
            now.get(selector) ?? "none",
        ];
        if (before !== after) found.styles.push({ selector, before, after });
    }
}

/** Every value in a JSON file: Map of "a.b.c" to its text. Lists count as one value. */
function flatten(value, prefix = "", into = new Map()) {
    if (value && typeof value === "object" && !Array.isArray(value))
        for (const [k, v] of Object.entries(value))
            flatten(v, prefix ? `${prefix}.${k}` : k, into);
    else into.set(prefix, JSON.stringify(value));
    return into;
}

// What Bloom assumes for a setting that the file lacks, and writes when it saves the book
// (AppearanceSettings.cs and PublishSettings.cs).
const kAssumedSettings = {
    "meta.json": {},
    "appearance.json": {
        cssThemeName: "default",
        fullBleed: false,
        "pageNumber-position": "automatic",
        "pageNumber-show": true,
        "pageNumber-left-margin-override": "unset",
        "pageNumber-right-margin-override": "unset",
        "cover-creditsRow-show": true,
        "cover-title-L1-show": true,
        "cover-title-L2-show": true,
        "cover-title-L3-show": false,
        "cover-topic-show": true,
        "cover-languageName-show": true,
        "topLevel-text-padding": "",
    },
    "publish-settings.json": {
        audioVideo: {
            format: "facebook",
            pageTurnDelay: 3000,
            pauseAfterNarration: 0,
            motion: false,
            playerSettings: "",
            pageRange: [],
        },
        epub: {
            howToPublishImageDescriptions: 0,
            removeFontSizes: false,
            mode: "fixed",
        },
        bloomPUB: {
            motion: true,
            imageSettings: { maxWidth: 1280, maxHeight: 720 },
        },
    },
};

/** What Bloom takes from the meta.json of a book that has no publish-settings.json (MigrateFromOldMetaJson). */
function publishSettingsInOldMeta(book) {
    let meta;
    try {
        meta = JSON.parse(book.find("meta.json").readText());
    } catch {
        return {}; // No meta.json, or a damaged one. Bloom keeps its defaults then too.
    }
    const languagesFor = (target) => ({
        textLangs: meta.textLangsToPublish?.[target] ?? {},
        audioLangs: meta.audioLangsToPublish?.[target] ?? {},
        signLangs: meta.signLangsToPublish?.[target] ?? {},
    });
    return {
        audioVideo: { motion: Boolean(meta.features?.includes("motion")) },
        epub: {
            howToPublishImageDescriptions:
                meta.epub_HowToPublishImageDescriptions ? 1 : 0,
            removeFontSizes: Boolean(meta.epub_RemoveFontStyles),
        },
        bloomPUB: languagesFor("bloomPUB"),
        bloomLibrary: languagesFor("bloomLibrary"),
    };
}

/** The settings of a book in one of its settings files, with what Bloom assumes for those that are not there. */
function readSettings(name, book) {
    const file = book.find(name);
    const settings = flatten(kAssumedSettings[name]);
    const add = (values) =>
        flatten(values).forEach((value, field) => settings.set(field, value));
    if (file) {
        const inFile = JSON.parse(file.readText());
        // Bloom takes the way in which 6.2 hid the page numbers for this (BookStorage.cs).
        if (inFile["pageNumber-show"] === false)
            add({ "pageNumber-position": "hidden" });
        add(inFile);
    } else if (name === "appearance.json") add({ cssThemeName: "legacy-5-6" });
    else if (name === "publish-settings.json")
        add(publishSettingsInOldMeta(book));
    const kCoverColor = "cover-background-color";
    if (name === "appearance.json" && !settings.has(kCoverColor)) {
        // The color of the cover is in the page file then.
        const color = book.files
            .get(book.pageFile)
            ?.readText()
            .match(
                /\.bloom-page\.coverColor\s*\{[^}]*?background-color:\s*(#[0-9a-f]*|[a-z]+)/i,
            )?.[1];
        add({ [kCoverColor]: color ?? "#FFFFFF" });
    }
    return settings;
}

function compareSettings(before, after, found) {
    for (const name of kSettingsFiles) {
        const files = [before.find(name), after.find(name)];
        const isEither = files[0] || files[1];
        if (!isEither || (files[0] && files[1]?.isSameAs(files[0]))) continue;
        let values;
        try {
            values = [before, after].map((book) => readSettings(name, book));
        } catch (error) {
            found.problems.push(`${name} is not valid JSON: ${error.message}`);
            continue;
        }
        for (const field of new Set([
            ...values[0].keys(),
            ...values[1].keys(),
        ])) {
            const [b, a] = values.map((v) => v.get(field) ?? "none");
            if (b !== a)
                found.settings.push({
                    file: name,
                    field,
                    ...aroundDifference(b, a, 20, 100),
                    ...(files[0] ? {} : { isInFirstFile: true }),
                });
        }
    }
}

function compareFiles(before, after, found) {
    const files = found.files;
    const isPageFile = (name) =>
        name === before.pageFile || name === after.pageFile;
    const note = (list, name) => {
        if (isPageFile(name)) return;
        if (isWrittenByBloom(`book/${name}`)) files.writtenByBloom++;
        else list.push(name);
    };
    for (const [name, file] of before.files) {
        const now = after.find(name);
        if (!now) note(files.removed, name);
        else if (!file.isSameAs(now)) note(files.changed, name);
    }
    for (const name of after.files.keys())
        if (!before.find(name)) note(files.added, name);
    if (before.pageFile !== after.pageFile && before.pageFile && after.pageFile)
        files.pageFileRenamed = `${before.pageFile} to ${after.pageFile}`;
}
