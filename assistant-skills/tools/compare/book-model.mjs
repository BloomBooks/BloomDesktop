// Reads a Bloom book's page file into the things that matter to a person: the text, pictures,
// recordings, videos and layout of each page, and the book-wide text in #bloomDataDiv.

import { all, attr, classes, has, kids } from "../lib/nodes.mjs";
import { parse } from "./vendor/parse5.mjs";

const styleOf = (node) =>
    Object.fromEntries(
        (attr(node, "style") ?? "")
            .split(";")
            .map((s) => s.split(/:(.*)/s).map((x) => x.trim()))
            .filter(([k, v]) => k && v)
            .map(([k, v]) => [k.toLowerCase(), v]),
    );

const kEvery = () => true;

const kBlocks = new Set([
    "p",
    "div",
    "br",
    "li",
    "ul",
    "ol",
    "tr",
    "td",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
]);
const kNotContent = new Set(["script", "style", "svg", "label"]);

function rawText(node) {
    if (node.nodeName === "#text") return node.value;
    if (kNotContent.has(node.tagName) || has(node, "bloom-ui")) return "";
    const inner = (node.childNodes ?? []).map(rawText).join("");
    return kBlocks.has(node.tagName) ? `\n${inner}\n` : inner;
}

/** Text as a reader sees it: runs of space are one space, and invisible break marks are left out. */
export const readableText = (raw) =>
    raw
        .replace(/[\u200B\u00AD\u2060\uFEFF]/g, "")
        .replace(/\s+/g, " ")
        .trim();

// Attributes and classes that belong to recordings or to editing, and so are not formatting.
const kNotFormattingAttribute =
    /^(id|recordingmd5|data-.*|contenteditable|tabindex|spellcheck|role|aria-.*)$/;
const kNotFormattingClass =
    /^(audio-sentence|bloom-highlightSegment|ui-.*|cke_.*|bloom-.*Split|disableHighlight|ui-audio.*)$/;

// Elements that add a look to the text in them, and nothing more when they are repeated.
const kLooks = new Set(["b", "strong", "i", "em", "u", "sup", "sub", "s"]);

/**
 * The markup inside a text box, reduced to what changes how the text looks. `around` holds the names of
 * the kLooks elements around the node: Bloom adds one more each time that it saves a wrongly nested
 * <em>, and an <em> in an <em> looks the same.
 */
function formatting(node, around = []) {
    if (node.nodeName === "#text")
        return node.value
            .replace(/\s+/g, " ")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;");
    if (!node.tagName || has(node, "bloom-ui")) return "";
    const isLook = kLooks.has(node.tagName);
    const inner = (node.childNodes ?? [])
        .map((child) =>
            formatting(child, isLook ? [...around, node.tagName] : around),
        )
        .join("");
    const kept = node.attrs
        .map(({ name, value }) =>
            name === "class"
                ? [
                      name,
                      value
                          .split(/\s+/)
                          .filter((c) => c && !kNotFormattingClass.test(c))
                          .sort()
                          .join(" "),
                  ]
                : [name, value.trim()],
        )
        .filter(
            ([name, value]) => value && !kNotFormattingAttribute.test(name),
        );
    if (node.tagName === "span" && !kept.length) return inner;
    if (
        isLook &&
        !kept.length &&
        (!readableText(inner) || around.includes(node.tagName))
    )
        return inner;
    const attributes = kept.map(([n, v]) => ` ${n}="${v}"`).join("");
    return node.tagName === "br"
        ? "<br>"
        : `<${node.tagName}${attributes}>${inner}</${node.tagName}>`;
}
function innerFormatting(node) {
    const inner = (node.childNodes ?? [])
        .map((child) => formatting(child))
        .join("")
        .replace(/\s*(<\/?(?:p|br|ul|ol|li|h\d)\b[^>]*>)\s*/g, "$1")
        // A line break at the end of a paragraph shows nothing, and Bloom takes it out.
        .replace(/<br><\/p>/g, "</p>")
        .trim();
    // Bloom puts bare text into a paragraph, which looks the same.
    return inner && !/<(p|ul|ol|li|h\d|div|table)\b/.test(inner)
        ? `<p>${inner}</p>`
        : inner;
}

// ---- pictures ----

/** The file name that a src attribute refers to. */
export function fileNameFromUrl(url) {
    const bare = url.split(/[?#]/)[0].trim();
    try {
        return decodeURIComponent(bare);
    } catch {
        return bare; // A name with a bare % in it is not encoded.
    }
}
const kNotAPicture = /^$|^(data|blob):|(^|\/)(placeHolder\.png|license\.png)$/i;

function readPicture(node, name, box, pane) {
    return {
        name,
        credit: {
            copyright: readableText(attr(node, "data-copyright") ?? ""),
            creator: readableText(attr(node, "data-creator") ?? ""),
            license: readableText(attr(node, "data-license") ?? ""),
        },
        pane,
        box,
    };
}

// ---- what stands on a picture ----

/** The numbers of an element's place, in pixels; undefined for one that is not given in pixels. */
function placeOf(node) {
    const style = styleOf(node);
    const [left, top, width, height] = ["left", "top", "width", "height"].map(
        (k) =>
            /^-?[\d.]+(px)?$/.test(style[k] ?? "")
                ? parseFloat(style[k])
                : undefined,
    );
    return { left, top, width, height };
}

/**
 * What a person can place on the canvases of a page: the crop of each background picture, the place, size
 * and look of each other thing (a text, a second picture), and how each is turned or flipped. Places are fractions of the background
 * picture, because Bloom moves everything along when that gets another size.
 */
function readCanvases(page) {
    return all(page, (n) => has(n, "bloom-canvas")).map((canvas) => {
        const things = kids(canvas).filter((n) =>
            has(n, "bloom-canvas-element"),
        );
        const background = things.find((n) => has(n, "bloom-backgroundImage"));
        const image =
            background && all(background, (n) => n.tagName === "img")[0];
        const hasPicture =
            image &&
            !kNotAPicture.test(fileNameFromUrl(attr(image, "src") ?? ""));
        const frame = hasPicture ? placeOf(background) : undefined;
        return {
            size: attr(canvas, "data-imgsizebasedon") ?? "",
            frame: frame?.width && frame?.height ? frame : undefined,
            things: things.map((node) => {
                const picture = all(node, (n) => n.tagName === "img")[0];
                return {
                    isBackground: node === background,
                    what:
                        readableText(rawText(node)) ||
                        fileNameFromUrl(attr(picture ?? node, "src") ?? "") ||
                        "an empty box",
                    place: placeOf(node),
                    crop: picture && placeOf(picture),
                    // Bloom tilts the thing itself, and turns or flips the picture inside it.
                    transforms: [node, picture]
                        .map((n) => (n && styleOf(n).transform) ?? "")
                        .join(" / "),
                    bubble: readBubble(attr(node, "data-bubble")),
                };
            }),
        };
    });
}

/** The look of a bubble that a person can choose, without its tail, which moves with the bubble. */
function readBubble(data) {
    if (!data) return "";
    try {
        const { style, backgroundColors, outerBorderColor } = JSON.parse(
            data.replaceAll("`", '"'),
        );
        return JSON.stringify([style, backgroundColors, outerBorderColor]);
    } catch {
        return data;
    }
}

// ---- pages ----

const round = (n) => Math.round(n * 10) / 10;
const percent = (style, name) => {
    const value = parseFloat(style[name]);
    return style[name]?.trim().endsWith("%") && !Number.isNaN(value)
        ? value
        : 50;
};

/** The part of the page's margin box that a split pane covers, given the part its parent covers. */
function paneRectangle(node, parent) {
    const style = styleOf(node);
    const slice = { x: 0, y: 0, w: 1, h: 1 };
    if (has(node, "position-top")) slice.h = 1 - percent(style, "bottom") / 100;
    else if (has(node, "position-bottom")) {
        slice.h = percent(style, "height") / 100;
        slice.y = 1 - slice.h;
    } else if (has(node, "position-left"))
        slice.w = 1 - percent(style, "right") / 100;
    else if (has(node, "position-right")) {
        slice.w = percent(style, "width") / 100;
        slice.x = 1 - slice.w;
    } else return parent;
    return {
        x: parent.x + slice.x * parent.w,
        y: parent.y + slice.y * parent.h,
        w: parent.w * slice.w,
        h: parent.h * slice.h,
    };
}

const kSoundAttributes = [
    "data-sound",
    "data-correct-sound",
    "data-wrong-sound",
    "data-backgroundaudio",
];

const stylesOf = (node) =>
    classes(node)
        .filter((c) => c.endsWith("-style"))
        .join(" ");

/** Collects everything in a page, or in #bloomDataDiv. */
function readContent(root, isDataDiv) {
    const content = {
        texts: [],
        pictures: [],
        recordings: [],
        sounds: [],
        videos: [],
        widgets: [],
        emptyPictures: 0,
        placeholders: 0,
    };
    const visit = (node, pane, canvasElement) => {
        const list = classes(node);
        if (list.includes("bloom-ui") || node.tagName === "svg") return;
        if (list.includes("split-pane-component"))
            pane = paneRectangle(node, pane);
        if (
            list.includes("bloom-canvas-element") ||
            list.includes("bloom-textOverPicture")
        )
            canvasElement = node;

        for (const name of kSoundAttributes) {
            const value = attr(node, name);
            const isMusic = name === "data-backgroundaudio";
            // Music that is turned off is "none", or empty from an older Bloom. Without the attribute, the music of
            // the page before goes on, and a game plays Bloom's own sounds. Only for data-sound is "none" the same
            // as nothing.
            if (isMusic ? value === undefined : !value) continue;
            if (name === "data-sound" && value === "none") continue;
            content.sounds.push({
                name: fileNameFromUrl(value) || "none",
                use: name,
                volume:
                    (isMusic && attr(node, "data-backgroundaudiovolume")) || "",
            });
        }
        if (list.includes("audio-sentence") && attr(node, "id"))
            content.recordings.push({
                id: attr(node, "id"),
                text: readableText(rawText(node)),
                timings: attr(node, "data-audiorecordingendtimes") ?? "",
                hasDuration: attr(node, "data-duration") !== undefined,
            });
        const isTextBox =
            list.includes("bloom-editable") ||
            (node.tagName === "textarea" && attr(node, "lang"));
        if (isTextBox && !isDataDiv) {
            const raw = rawText(node);
            if (readableText(raw))
                content.texts.push({
                    lang: attr(node, "lang") ?? "",
                    key: attr(node, "data-book") ?? "",
                    raw: raw.trim(),
                    text: readableText(raw),
                    paragraphs: all(
                        node,
                        (n) => n.tagName === "p" && readableText(rawText(n)),
                    ).length,
                    formatting: innerFormatting(node),
                    // A group's style is that of its boxes, and Bloom moves it to them.
                    style: stylesOf(node) || stylesOf(node.parentNode),
                    visible: list.includes("bloom-visibility-code-on"),
                    group: node.parentNode,
                    // Bloom will write its translations of the string with this id into the same group.
                    awaitsTranslationsOf:
                        attr(node, "data-generate-translations") &&
                        attr(node, "data-i18n"),
                    recordingIds: [node, ...all(node, kEvery)]
                        .map((n) => attr(n, "id"))
                        .filter(Boolean),
                });
        }
        const source = attr(node, "src");
        const background = styleOf(node)["background-image"]?.match(
            /url\(\s*['"]?([^'")]+)/,
        )?.[1];
        const isBranding =
            list.includes("branding") ||
            attr(node, "data-derived") !== undefined;
        if (
            (node.tagName === "img" || background) &&
            !isBranding &&
            !isDataDiv
        ) {
            const name = fileNameFromUrl(background ?? source ?? "");
            if (kNotAPicture.test(name)) {
                content.emptyPictures++;
                if (/placeHolder\.png$/i.test(name)) content.placeholders++;
            } else
                content.pictures.push({
                    ...readPicture(
                        node,
                        name,
                        boxOf(node, canvasElement),
                        pane,
                    ),
                    key: attr(node, "data-book") ?? "",
                });
        }
        if ((node.tagName === "video" || node.tagName === "source") && source)
            content.videos.push({
                name: fileNameFromUrl(source),
                trim: source.split("#")[1] ?? "",
            });
        if (node.tagName === "iframe" && source)
            content.widgets.push({ name: fileNameFromUrl(source) });
        for (const child of kids(node)) visit(child, pane, canvasElement);
    };
    visit(root, { x: 0, y: 0, w: 1, h: 1 }, undefined);
    return content;
}

/** Position and size, in pixels, of a picture in its pane, with the cropping of the picture. */
function boxOf(image, canvasElement) {
    const numbers = (node) => {
        const style = node ? styleOf(node) : {};
        return ["left", "top", "width", "height"]
            .map((k) => style[k] ?? "")
            .join(" ")
            .trim();
    };
    const inner = image.tagName === "img" ? numbers(image) : "";
    return [numbers(canvasElement), inner].filter(Boolean).join(" / picture ");
}

/**
 * What is in a page or a pane, as a tree: { direction, share, first, second } for a split,
 * { holds } for a pane that is not split, or { overlapping: [...] } for a damaged page that has more
 * than one split in the same place. Undefined when a page has no panes.
 */
function readLayout(node) {
    const splits = [];
    let pane;
    const look = (parent) => {
        for (const child of kids(parent)) {
            if (has(child, "split-pane")) splits.push(child);
            else {
                if (has(child, "split-pane-component-inner")) pane ??= child;
                look(child);
            }
        }
    };
    look(node);
    if (splits.length > 1) return { overlapping: splits.map(readSplit) };
    if (splits.length === 1) return readSplit(splits[0]);
    if (has(node, "split-pane-component")) pane = node;
    return pane && { holds: whatPaneHolds(pane) };
}

function readSplit(split) {
    const [first, second] = kids(split).filter((e) =>
        has(e, "split-pane-component"),
    );
    if (!first || !second) return { holds: "half of a broken split" };
    const sideways = has(first, "position-left");
    const whole = { x: 0, y: 0, w: 1, h: 1 };
    return {
        direction: sideways ? "sideways" : "down",
        share: round(paneRectangle(first, whole)[sideways ? "w" : "h"] * 100),
        first: readLayout(first),
        second: readLayout(second),
    };
}

function whatPaneHolds(pane) {
    const { pictures, texts, videos, widgets, emptyPictures } = readContent(
        pane,
        false,
    );
    const holds = [];
    if (pictures.length)
        holds.push(
            pictures.length > 1 ? `${pictures.length} pictures` : "picture",
        );
    if (videos.length) holds.push("video");
    if (widgets.length) holds.push("activity");
    if (texts.length) holds.push("text");
    if (holds.length) return holds.join(" and ");
    if (all(pane, (n) => has(n, "bloom-translationGroup")).length)
        return "text box with no text";
    if (emptyPictures) return "picture box with no picture";
    if (all(pane, (n) => has(n, "bloom-videoContainer")).length)
        return "video box with no video";
    return readableText(rawText(pane)) ? "text outside a text box" : "nothing";
}

/** What each pane that is not split holds. */
function leaves(layout) {
    if (!layout) return [];
    if (layout.overlapping) return layout.overlapping.flatMap(leaves);
    if (layout.direction)
        return [...leaves(layout.first), ...leaves(layout.second)];
    return [layout.holds];
}

/** "top 40% [picture] + bottom 60% [text]" */
export function describeLayout(layout) {
    if (!layout) return "no panes";
    if (layout.overlapping)
        return layout.overlapping
            .map((l) => `(${describeLayout(l)})`)
            .join(" OVERLAPPING ");
    if (!layout.direction) return `[${layout.holds}]`;
    const [one, two] =
        layout.direction === "sideways" ? ["left", "right"] : ["top", "bottom"];
    const nested = (l) =>
        l.direction ? `(${describeLayout(l)})` : describeLayout(l);
    return `${one} ${layout.share}% ${nested(layout.first)} + ${two} ${round(100 - layout.share)}% ${nested(layout.second)}`;
}

/**
 * The number printed on each page, "" for a page without one, by Bloom's own rule
 * (HtmlDom.GetPageNumberOfPage). Each page is { classes, number }, where `number` is its
 * data-page-number: what Bloom last wrote there wins, since that is what the person sees.
 */
export function printedNumbers(pages) {
    let number = 0;
    return pages.map(({ classes: list, number: written }) => {
        const isNumbered = list.includes("numberedPage");
        if (isNumbered || list.includes("countPageButDoNotShowNumber"))
            number++;
        if (list.includes("bloom-startPageNumbering")) number = 1;
        return isNumbered ? written || String(number) : "";
    });
}

const kPageSize = /(Portrait|Landscape|Square)$/;
// Bloom works these out again whenever it opens the book, or uses them only while editing.
const kPassingPageClass =
    /^(bloom-page|side-left|side-right|currentPage|bloom-(mono|bi|tri)lingual|numberedPage|pageOverflows)$/;

function readPage(node) {
    const list = classes(node);
    // The whole page, because a damaged page can have two margin boxes, one on top of the other.
    const layout = readLayout(node);
    const marginBoxes = all(node, (n) => has(n, "marginBox"));
    const panes = leaves(layout);
    return {
        id: attr(node, "id") ?? "",
        lineage: (attr(node, "data-pagelineage") ?? "").split(";"),
        matter:
            attr(node, "data-xmatter-page") ??
            (list.some((c) => /^bloom-(front|back)Matter$/.test(c))
                ? "front or back matter"
                : ""),
        isNumbered: list.includes("numberedPage"),
        size: list.filter((c) => kPageSize.test(c)).join(" "),
        classes: list
            .filter((c) => !kPageSize.test(c) && !kPassingPageClass.test(c))
            .sort(),
        activity: [attr(node, "data-activity"), attr(node, "data-tool-id")]
            .filter(Boolean)
            .join(" "),
        ...readMarks(node),
        canvases: readCanvases(node),
        looseText: readableText(marginBoxes.map(textOutsideBoxes).join(" ")),
        layout,
        panes: panes.length,
        emptyPanes: panes.filter((p) => p === "nothing").length,
        ...readContent(node, false),
    };
}

// What a person or an AI sets on a part of a page: the look, language and order of a box, motion, where a button
// leads, and what makes a game right or wrong.
const kMarkAttribute =
    /^data-(initialrect|finalrect|href|draggable-id|target-of|activityrole|show-.+|same-size|column-widths|row-heights|span-[xy]|bg|v?align|pad|corners|edges-[hv]|border-default)$/;
const kMarkClass =
    /^(bloom-borderstyle-.+|bloom-.+-border-off|bloom-background-gray|bloom-transparent|bloom-opaque|correct-answer|drag-item-.+)$/;

// The parts of a page that are counted, to tell which of them has a mark. Bloom adds backgrounds and picture
// descriptions by itself, so those are not counted.
const kCountedParts = {
    "checkbox-and-textbox-choice": "choice",
    "player-button": "button",
    "bloom-translationGroup": "text box",
    "bloom-canvas-element": "thing on a picture",
    "bloom-cell": "cell",
};
const kNotCounted = ["bloom-backgroundImage", "bloom-imageDescription"];

/**
 * The marks of a page, as a sorted list of words such as "data-href=#page-1", and as `placedMarks` the same with
 * the part of the page that has each, such as "correct-answer (choice 2)".
 */
function readMarks(page) {
    const counts = {};
    const partOf = (n) => {
        const part = classes(n).find((c) => Object.hasOwn(kCountedParts, c));
        if (!part || kNotCounted.some((c) => has(n, c))) return undefined;
        counts[part] = (counts[part] ?? 0) + 1;
        return `${kCountedParts[part]} ${counts[part]}`;
    };
    const found = [page, ...all(page, kEvery)]
        .filter((n) => !has(n, "bloom-ui"))
        .flatMap((n) => {
            const part = partOf(n);
            const isGroup = has(n, "bloom-translationGroup");
            const languages = attr(n, "data-default-languages");
            const order = attr(n, "tabindex");
            return [
                ...n.attrs
                    .filter((a) => kMarkAttribute.test(a.name) && a.value)
                    .map((a) => `${a.name}=${a.value}`),
                ...classes(n).filter((c) => kMarkClass.test(c)),
                isGroup &&
                    languages &&
                    !/^auto$/i.test(languages) &&
                    `languages=${languages}`,
                isGroup && Number(order) > 0 && `reading order ${order}`,
            ]
                .filter(Boolean)
                .map((mark) => ({ mark, part }));
        })
        .sort((x, y) => (x.mark < y.mark ? -1 : x.mark > y.mark ? 1 : 0))
        // Bloom repeats the motion of an old book on a part inside the canvas.
        .filter(
            ({ mark }, i, marks) =>
                !/rect=/.test(mark) || mark !== marks[i - 1]?.mark,
        );
    return {
        marks: found.map(({ mark }) => mark),
        placedMarks: found.map(({ mark, part }) =>
            part && !/rect=/.test(mark) ? `${mark} (${part})` : mark,
        ),
    };
}

/** Text placed straight in a page, where Bloom gives no way to edit it. */
function textOutsideBoxes(node) {
    if (node.nodeName === "#text") return node.value;
    if (kNotContent.has(node.tagName) || node.tagName === "textarea") return "";
    if (has(node, "bloom-editable") || has(node, "bloom-ui")) return "";
    return (node.childNodes ?? []).map(textOutsideBoxes).join(" ");
}

function readBookData(node) {
    const entries = new Map();
    for (const child of kids(node)) {
        const key = [
            "data-book",
            "data-derived",
            "data-library",
            "data-collection",
        ]
            .map((a) => attr(child, a))
            .find(Boolean);
        if (!key) continue;
        const raw = rawText(child);
        entries.set(`${key} (${attr(child, "lang") ?? ""})`, {
            key,
            lang: attr(child, "lang") ?? "",
            raw: raw.trim(),
            text: readableText(raw),
            formatting: innerFormatting(child),
            picture: /^coverImage\d*$/.test(key)
                ? {
                      ...readPicture(
                          child,
                          fileNameFromUrl(raw),
                          "",
                          undefined,
                      ),
                      key,
                  }
                : undefined,
        });
    }
    return entries;
}

/**
 * The style definitions in the head that belong to the book: those that a person made with Bloom's Format
 * dialog, and the color of the cover in a book without appearance.json. Map of selector to rules.
 */
function readUserStyles(document) {
    const rules = new Map();
    for (const style of all(
        document,
        (n) =>
            n.tagName === "style" &&
            (attr(n, "title") === "userModifiedStyles" ||
                n.childNodes.some((c) => c.value?.includes("coverColor"))),
    )) {
        const css = style.childNodes
            .map((n) => n.value ?? "")
            .join("")
            .replace(/\/\*[\s\S]*?\*\//g, "");
        for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
            rules.set(
                selector.replace(/\s+/g, " ").trim(),
                body
                    .split(";")
                    .map((d) => d.replace(/\s+/g, " ").trim())
                    .filter(Boolean)
                    .sort()
                    .join("; "),
            );
    }
    return rules;
}

/** Reads a page file. The parser accepts what a browser accepts, so it need not be strict XML. */
export function readBook(html) {
    const document = parse(html.replace(/^\uFEFF/, ""));
    const dataDiv = all(document, (n) => attr(n, "id") === "bloomDataDiv")[0];
    const nodes = all(document, (n) => has(n, "bloom-page"));
    const pages = nodes.map(readPage);
    const printed = printedNumbers(
        nodes.map((n) => ({
            classes: classes(n),
            number: attr(n, "data-page-number"),
        })),
    );
    pages.forEach((page, index) => {
        page.position = index + 1;
        page.name = `page at position ${index + 1}`;
        if (page.matter) page.name = page.matter;
        else if (printed[index]) page.name = `page ${printed[index]}`;
    });
    const nothing = {
        texts: [],
        pictures: [],
        recordings: [],
        sounds: [],
        videos: [],
        widgets: [],
    };
    return {
        pages,
        data: dataDiv ? readBookData(dataDiv) : new Map(),
        dataContent: dataDiv ? readContent(dataDiv, true) : nothing,
        styles: readUserStyles(document),
        // Whether it is a decodable or leveled reader.
        kinds: all(document, (n) => n.tagName === "body")
            .flatMap(classes)
            .filter((c) => /^(decodable|leveled)-reader$/.test(c)),
    };
}
