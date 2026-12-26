// Pictures for placing speech bubbles: the canvas of a page, enlarged, with a grid in the pixels that the numbers of a
// bubble count in, and a closer picture around the end of each tail and what it points at.

// So wide and high is the picture of a canvas without tails, and with their ends beside it. Not larger, because an AI
// is given a larger picture at a reduced size.
const kCanvasAlone = 1080;
const kCanvasBesideTails = 720;
/** The ends of the tails stand in rows beside the canvas, and together they are about as high as it. */
const layoutOfEnds = (count) =>
    count > 4 ? { rows: 3, size: 320 } : { rows: 2, size: 480 };

// These stand in the picture, because an AI may see only the picture and not what the tool prints.
const kAskBeforeBubbles =
    "Which way does each speaker look? The balloon goes on that side, and its tail points at the mouth from there, not across the head.";
const kAskAboutBalloons = "Is each balloon whole, and off everybody's face?";
const kAskAboutTail =
    "Does the dashed line go to the speaker's mouth? Does the tail itself stop clear of the face?";

/**
 * The pictures of each canvas of `page` in the open `book`: [{ canvas, ends, rows }], where `ends` are those of its tails,
 * to be placed in so many rows. A picture is { png, width, height, label, question }, and that of a tail has also
 * { words, x, y, isOutside } of the tail. The bubbles are drawn from `data-bubble`, as they are after Bloom has drawn them, because
 * Bloom may not have done so yet.
 */
export async function photographBubbles(book, page) {
    const canvases = await book.tab.run(drawBubbles, page.id);
    const pictures = [];
    for (const [i, { box, hasBubbles, tails }] of canvases.entries()) {
        const photograph = async (part, size, label, question) => {
            const scale = size / Math.max(part.width, part.height);
            await book.tab.run(drawGrid, page.id, i, part, scale);
            const png = await book.tab.photograph(
                { ...part, x: box.x + part.x, y: box.y + part.y },
                scale,
            );
            return {
                png,
                width: part.width * scale,
                height: part.height * scale,
                label,
                question,
            };
        };
        const canvas = await photograph(
            { ...box, x: 0, y: 0 },
            tails.length ? kCanvasBesideTails : kCanvasAlone,
            page.name,
            hasBubbles ? kAskAboutBalloons : kAskBeforeBubbles,
        );
        const { rows, size } = layoutOfEnds(tails.length);
        const part = Math.min(
            Math.max(100, Math.max(box.width, box.height) * 0.35),
            box.width,
            box.height,
        );
        // The tip stands near the edge, so that there is room for the face that it points at.
        const start = (tip, toward, length) =>
            Math.min(
                Math.max(0, tip + toward * part * 0.3 - part / 2),
                length - part,
            );
        const ends = [];
        for (const tail of tails) {
            const isOutside =
                tail.x < 0 ||
                tail.y < 0 ||
                tail.x > box.width ||
                tail.y > box.height;
            const picture = await photograph(
                {
                    x: start(tail.x, tail.towardX, box.width),
                    y: start(tail.y, tail.towardY, box.height),
                    width: part,
                    height: part,
                },
                size,
                `end of the tail of "${tail.words}"${isOutside ? ", which is outside the canvas" : ""}`,
                kAskAboutTail,
            );
            ends.push({ ...picture, ...tail, isOutside });
        }
        pictures.push({ canvas, ends, rows });
    }
    return pictures;
}

/** What to say below ordinary pictures of `pages`: a tail that does not point at the mouth is easily overlooked in them. */
export async function noteAboutTails(book, pages) {
    const ids = await book.tab.run(
        (all) =>
            all.filter((id) =>
                document
                    .getElementById(id)
                    .querySelector(
                        '.bloom-canvas-element[data-bubble*="tipX"]',
                    ),
            ),
        pages.map((p) => p.id),
    );
    if (!ids.length) return [];
    // A book can start its page numbers again.
    const isOnlyOne = (number) =>
        book.pages.filter((p) => p.number === number).length === 1;
    const names = pages
        .filter((p) => ids.includes(p.id))
        .map((p) => (p.number && isOnlyOne(p.number) ? p.number : p.id));
    return [
        `If you placed a speech bubble here, this picture is too small to judge its tail. Run this on the book alone, with --bubbles ${names.join(",")}.`,
    ];
}

/**
 * Runs in the page: draws the bubbles of each canvas, and returns the canvases: { box, hasBubbles, tails: [{ words, x, y,
 * towardX, towardY }] }, where the last two are the direction in which the tip points, as a vector of length 1. A dashed line
 * carries each tail on in that direction.
 * The shapes are those of makeSpeechBubble and ArcTail in comicaljs; every other kind of bubble gets a simpler one.
 */
function drawBubbles(pageId) {
    /* global document, scrollX, scrollY */
    const kSvg = "http://www.w3.org/2000/svg";
    const add = (parent, name, attributes) => {
        const e = document.createElementNS(kSvg, name);
        for (const [key, value] of Object.entries(attributes))
            e.setAttribute(key, value);
        return parent.appendChild(e);
    };
    /** The outline around a box of text. */
    const outline = (svg, { x, y, width, height, spec }) => {
        // Comical gives this style a little space around the words.
        if (spec.style === "none")
            return add(svg, "path", {
                d: `M${x - 3} ${y - 3}h${width + 6}v${height + 6}h${-width - 6}Z`,
            });
        if (/caption|rectangle/.test(spec.style))
            return add(svg, "path", {
                d: `M${x} ${y}h${width}v${height}h${-width}Z`,
            });
        const [cx, cy] = [x + width / 2, y + height / 2];
        const balloon = (w, h) => {
            const [a, b, p, q] = [w / 2, h / 2, w * 0.3, h * 0.4];
            return [
                `M${cx} ${cy - b}`,
                `C${cx + p} ${cy - b} ${cx + a} ${cy - q} ${cx + a} ${cy}`,
                `C${cx + a} ${cy + q} ${cx + p} ${cy + b} ${cx} ${cy + b}`,
                `C${cx - p} ${cy + b} ${cx - a} ${cy + q} ${cx - a} ${cy}`,
                `C${cx - a} ${cy - q} ${cx - p} ${cy - b} ${cx} ${cy - b}Z`,
            ].join("");
        };
        const path = add(svg, "path", { d: balloon(width, height) });
        // The corner of the text touches the outline this far along its first quarter.
        const corner = path.getPointAtLength(
            ((path.getTotalLength() / 4) * width) / (width + height),
        );
        path.setAttribute(
            "d",
            balloon(
                (width * width) / 2 / (corner.x - cx),
                (height * height) / 2 / (cy - corner.y),
            ),
        );
        return path;
    };
    /**
     * A tail from the middle of a box of text to its tip: the outline, and the direction in which the tip points. A joiner
     * has the same width all along.
     */
    const shapeOfTail = (e, { tipX, tipY, midpointX, midpointY, joiner }) => {
        const from = { x: e.x + e.width / 2, y: e.y + e.height / 2 };
        const [mid, tip] = [
            { x: midpointX, y: midpointY },
            { x: tipX, y: tipY },
        ];
        const length = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
        const along = {
            x: (tip.x - from.x) / length,
            y: (tip.y - from.y) / length,
        };
        const side = (p, by) => ({
            x: p.x - along.y * by,
            y: p.y + along.x * by,
        });
        const toMid = Math.hypot(mid.x - from.x, mid.y - from.y);
        const toTip = Math.hypot(tip.x - mid.x, tip.y - mid.y);
        const [h1, h2] = [
            Math.min(length * 0.3, toMid / 2),
            Math.min(length * 0.3, toTip / 2),
        ];
        const half = joiner ? 4 : (6 * toTip) / (toMid + toTip || 1);
        const curve = (sign) => {
            const m = side(mid, sign * half);
            return {
                start: side(from, sign * (joiner ? half : 9)),
                before: { x: m.x - along.x * h1, y: m.y - along.y * h1 },
                m,
                after: { x: m.x + along.x * h2, y: m.y + along.y * h2 },
                end: joiner ? side(tip, sign * half) : tip,
            };
        };
        const [a, b] = [curve(1), curve(-1)];
        const s = (...points) => points.map((p) => `${p.x} ${p.y}`).join(" ");
        // Halfway between the two points from which the sides bend to the tip.
        const last = {
            x: mid.x + along.x * h2,
            y: mid.y + along.y * h2,
        };
        const toEnd = Math.hypot(tip.x - last.x, tip.y - last.y) || 1;
        return {
            d: `M${s(a.start)}C${s(a.start, a.before, a.m)}C${s(a.after, a.end, a.end)}L${s(b.end)}C${s(b.end, b.after, b.m)}C${s(b.before, b.start, b.start)}Z`,
            towardX: (tip.x - last.x) / toEnd,
            towardY: (tip.y - last.y) / toEnd,
        };
    };
    const hasFill = ({ style, backgroundColors: colors }) =>
        colors ? colors.join() !== "transparent" : style !== "none";
    /** Whether anything of an element shows but its words. */
    const isVisible = ({ spec }) =>
        !/^(caption|none)$/.test(spec.style) ||
        spec.tails?.length ||
        spec.shadowOffset ||
        (spec.outerBorderColor ?? "none") !== "none" ||
        hasFill(spec);
    const readBubbles = (canvas) =>
        [
            ...canvas.querySelectorAll(
                ":scope>.bloom-canvas-element[data-bubble]",
            ),
        ]
            .map((e) => ({
                words: (
                    e.querySelector(".bloom-visibility-code-on") ?? e
                ).innerText
                    .trim()
                    .slice(0, 40),
                spec: JSON.parse(
                    e.getAttribute("data-bubble").replaceAll("`", '"'),
                ),
                x: e.offsetLeft,
                y: e.offsetTop,
                width: e.offsetWidth,
                height: e.offsetHeight,
            }))
            .filter(isVisible);
    /** Draws the bubbles of one level, which are parts of one bubble: the outlines first, and then what is inside. */
    const drawFamily = (svg, family) => {
        const shapes = family.flatMap((e) => {
            const tails = (e.spec.tails ?? []).map((tail) =>
                add(svg, "path", { d: shapeOfTail(e, tail).d }),
            );
            for (const tail of tails) tail.setAttribute("stroke", "black");
            if (e.spec.style === "none" && !hasFill(e.spec)) return tails;
            const box = outline(svg, e);
            if (e.spec.style !== "none") box.setAttribute("stroke", "black");
            return [...tails, box];
        });
        const { spec } = family[0];
        const fill = hasFill(spec)
            ? (spec.backgroundColors?.[0] ?? "white")
            : "transparent";
        for (const shape of shapes) {
            const inside = svg.appendChild(shape.cloneNode());
            inside.setAttribute("fill", fill);
            inside.removeAttribute("stroke");
            shape.setAttribute("fill", "none");
            shape.setAttribute("stroke-width", 4);
            shape.setAttribute("stroke-linejoin", "round");
        }
    };
    const page = document.getElementById(pageId);
    return [...page.querySelectorAll(".bloom-canvas")].map((canvas) => {
        const bubbles = readBubbles(canvas);
        for (const old of canvas.querySelectorAll(":scope>.comical-generated"))
            old.remove();
        const svg = add(canvas, "svg", {
            class: "comical-generated",
            style: "position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible",
        });
        const families = Map.groupBy(bubbles, ({ spec }) => spec.level);
        for (const [, family] of [...families].sort(([a], [b]) => a - b))
            drawFamily(svg, family);
        const tails = bubbles.flatMap((e) =>
            (e.spec.tails ?? [])
                .filter((tail) => !tail.joiner)
                .map((tail) => {
                    const { towardX, towardY } = shapeOfTail(e, tail);
                    const { tipX: x, tipY: y } = tail;
                    return { words: e.words, x, y, towardX, towardY };
                }),
        );
        const r = canvas.getBoundingClientRect();
        const aims = add(canvas, "svg", {
            class: "bubble-aims",
            style: "position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;z-index:99998",
        });
        for (const { x, y, towardX, towardY } of tails) {
            const length = Math.max(r.width, r.height) * 0.3;
            const d = `M${x} ${y}l${towardX * length} ${towardY * length}`;
            const line = { d, fill: "none", "stroke-dasharray": "5 4" };
            add(aims, "path", { ...line, stroke: "white", "stroke-width": 3 });
            add(aims, "path", {
                ...line,
                stroke: "#0040ff",
                "stroke-width": 1.5,
            });
        }
        return {
            box: {
                x: r.left + scrollX,
                y: r.top + scrollY,
                width: r.width,
                height: r.height,
            },
            hasBubbles: bubbles.length > 0,
            tails,
        };
    });
}

/** Runs in the page: puts a grid with numbers over a part of a canvas, for a picture of that part at `scale`. */
function drawGrid(pageId, index, part, scale) {
    for (const old of document.querySelectorAll(".bubble-grid")) old.remove();
    const page = document.getElementById(pageId);
    const canvas = page.querySelectorAll(".bloom-canvas")[index];
    const step = [10, 20, 50, 100].find((n) => n * scale >= 45) ?? 200;
    const lines = [];
    const numbers = [];
    const line = (d) =>
        lines.push(
            `<path d="${d}" stroke="white" stroke-opacity=".5" stroke-width="${2 / scale}"/><path d="${d}" stroke="#c00000" stroke-opacity=".6" stroke-width="${0.8 / scale}"/>`,
        );
    // The book's stylesheets say how large text is, so these say it more strongly.
    const number = (x, y, n) =>
        numbers.push(
            `<text x="${x}" y="${y}" style="font:bold ${14 / scale}px Arial!important;fill:#c00000;stroke:white;stroke-width:${4 / scale};paint-order:stroke">${n}</text>`,
        );
    const [right, bottom] = [part.x + part.width, part.y + part.height];
    const from = (start) => Math.ceil(start / step) * step;
    for (let x = from(part.x); x < right; x += step) {
        line(`M${x} ${part.y}V${bottom}`);
        number(x - 8 / scale, part.y + 14 / scale, x);
    }
    for (let y = from(part.y); y < bottom; y += step) {
        line(`M${part.x} ${y}H${right}`);
        // Not where the numbers of the other lines stand.
        if (y > part.y + 25 / scale)
            number(part.x + 2 / scale, y + 5 / scale, y);
    }
    // The lines first, so that they do not run through the numbers.
    canvas.insertAdjacentHTML(
        "beforeend",
        `<svg class="bubble-grid" style="position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;z-index:99999">${[...lines, ...numbers].join("")}</svg>`,
    );
}
