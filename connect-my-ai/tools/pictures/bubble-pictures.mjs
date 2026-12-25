// Pictures for placing speech bubbles: the canvas of a page, enlarged, with a grid in the pixels that the numbers of a
// bubble count in, and a closer picture around the end of each tail.

// So wide and high is the picture of a canvas without tails, and with their ends beside it. Not larger, because an AI
// is given a larger picture at a reduced size.
const kCanvasAlone = 1080;
const kCanvasBesideTails = 720;
const tailEndSize = (count) => (count > 4 ? 320 : 480);

// These stand in the picture, because an AI may see only the picture and not what the tool prints.
const kAskBeforeBubbles =
    "Which way does each speaker look? The balloon goes on that side, and its tail comes to the mouth from there, not across the head.";
const kAskAboutBalloons = "Is each balloon whole, and off everybody's face?";
const kAskAboutTail = "Beside the mouth, and not across the face?";

/**
 * The pictures of the canvases of `page` in the open `book`: { cells, tails, hasCanvas }. The bubbles are drawn from
 * `data-bubble`, as they are after Bloom has drawn them, because Bloom may not have done so yet.
 */
export async function photographBubbles(book, page) {
    const canvases = await book.tab.run(drawBubbles, page.id);
    const cells = [];
    const tails = [];
    for (const [i, canvas] of canvases.entries()) {
        const longSide = Math.max(canvas.box.width, canvas.box.height);
        const photograph = async (part, size, label, question) => {
            const scale = size / Math.max(part.width, part.height);
            await book.tab.run(drawGrid, page.id, i, part, scale);
            const png = await book.tab.photograph(
                {
                    ...part,
                    x: canvas.box.x + part.x,
                    y: canvas.box.y + part.y,
                },
                scale,
            );
            cells.push({
                png,
                width: part.width * scale,
                height: part.height * scale,
                label,
                question,
            });
        };
        await photograph(
            { ...canvas.box, x: 0, y: 0 },
            canvas.tails.length ? kCanvasBesideTails : kCanvasAlone,
            page.name,
            canvas.hasBubbles ? kAskAboutBalloons : kAskBeforeBubbles,
        );
        for (const tail of canvas.tails) {
            const size = Math.min(
                Math.max(100, longSide * 0.3),
                canvas.box.width,
                canvas.box.height,
            );
            const start = (tip, length) =>
                Math.min(Math.max(0, tip - size / 2), length - size);
            await photograph(
                {
                    x: start(tail.x, canvas.box.width),
                    y: start(tail.y, canvas.box.height),
                    width: size,
                    height: size,
                },
                tailEndSize(canvas.tails.length),
                `end of the tail of "${tail.words}"`,
                kAskAboutTail,
            );
            tails.push(tail);
        }
    }
    return { cells, tails, hasCanvas: canvases.length > 0 };
}

/** What to say below ordinary pictures of `pages`: a tail that misses the mouth is easily overlooked in them. */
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
 * Runs in the page: draws the bubbles of each canvas, and returns the canvases: { box, hasBubbles, tails: [{ words, x, y }] }.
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
    /** The outline of a balloon around a box of text. */
    const balloon = (svg, { x, y, width, height, style }) => {
        const [cx, cy] = [x + width / 2, y + height / 2];
        const path = add(svg, "path", {});
        const shape = (w, h) => {
            const [a, b] = [w / 2, h / 2];
            const quarter = (from, to) =>
                `C${from[0]} ${from[1]} ${to.map(([px, py]) => `${px} ${py}`).join(" ")}`;
            return [
                `M${cx} ${cy - b}`,
                quarter(
                    [cx + a * 0.6, cy - b],
                    [
                        [cx + a, cy - b * 0.8],
                        [cx + a, cy],
                    ],
                ),
                quarter(
                    [cx + a, cy + b * 0.8],
                    [
                        [cx + a * 0.6, cy + b],
                        [cx, cy + b],
                    ],
                ),
                quarter(
                    [cx - a * 0.6, cy + b],
                    [
                        [cx - a, cy + b * 0.8],
                        [cx - a, cy],
                    ],
                ),
                quarter(
                    [cx - a, cy - b * 0.8],
                    [
                        [cx - a * 0.6, cy - b],
                        [cx, cy - b],
                    ],
                ),
                "Z",
            ].join("");
        };
        if (/caption|rectangle/.test(style)) {
            path.setAttribute("d", `M${x} ${y}h${width}v${height}h${-width}Z`);
            return path;
        }
        // The corner of the text touches the outline this far along its first quarter.
        path.setAttribute("d", shape(width, height));
        const corner = path.getPointAtLength(
            ((path.getTotalLength() / 4) * width) / (width + height),
        );
        path.setAttribute(
            "d",
            shape(
                (width * width) / 2 / (corner.x - cx),
                (height * height) / 2 / (cy - corner.y),
            ),
        );
        return path;
    };
    /** A tail from the middle of its balloon to its tip. A joiner has the same width all along. */
    const tailPath = (from, { tipX, tipY, midpointX, midpointY, joiner }) => {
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
        return `M${s(a.start)}C${s(a.start, a.before, a.m)}C${s(a.after, a.end, a.end)}L${s(b.end)}C${s(b.end, b.after, b.m)}C${s(b.before, b.start, b.start)}Z`;
    };
    const page = document.getElementById(pageId);
    return [...page.querySelectorAll(".bloom-canvas")].map((canvas) => {
        const elements = [
            ...canvas.querySelectorAll(
                ":scope>.bloom-canvas-element[data-bubble]",
            ),
        ].map((e) => ({
            words: (e.querySelector(".bloom-visibility-code-on") ?? e).innerText
                .trim()
                .slice(0, 40),
            spec: JSON.parse(
                e.getAttribute("data-bubble").replaceAll("`", '"'),
            ),
            x: e.offsetLeft,
            y: e.offsetTop,
            width: e.offsetWidth,
            height: e.offsetHeight,
        }));
        const drawn = elements.filter(
            ({ spec }) => spec.style !== "none" || spec.tails?.length,
        );
        const families = Map.groupBy(drawn, ({ spec }) => spec.level);
        for (const old of canvas.querySelectorAll(":scope>.comical-generated"))
            old.remove();
        const svg = add(canvas, "svg", {
            class: "comical-generated",
            style: "position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible",
        });
        for (const [, family] of [...families].sort(([a], [b]) => a - b)) {
            const shapes = family.flatMap((e) => [
                ...(e.spec.tails ?? []).map((tail) =>
                    add(svg, "path", {
                        d: tailPath(
                            {
                                x: e.x + e.width / 2,
                                y: e.y + e.height / 2,
                            },
                            tail,
                        ),
                    }),
                ),
                // This style has no outline, but it can have a tail.
                ...(e.spec.style === "none"
                    ? []
                    : [balloon(svg, { ...e, style: e.spec.style })]),
            ]);
            const fill = family[0].spec.backgroundColors?.[0] ?? "white";
            for (const shape of shapes) {
                const inside = svg.appendChild(shape.cloneNode());
                inside.setAttribute("fill", fill);
                shape.setAttribute("fill", "none");
                shape.setAttribute("stroke", "black");
                shape.setAttribute("stroke-width", 4);
                shape.setAttribute("stroke-linejoin", "round");
            }
        }
        const r = canvas.getBoundingClientRect();
        return {
            box: {
                x: r.left + scrollX,
                y: r.top + scrollY,
                width: r.width,
                height: r.height,
            },
            hasBubbles: drawn.length > 0,
            tails: drawn.flatMap(({ words, spec }) =>
                (spec.tails ?? [])
                    .filter((tail) => !tail.joiner)
                    .map(({ tipX, tipY }) => ({ words, x: tipX, y: tipY })),
            ),
        };
    });
}

/** Runs in the page: puts a grid with numbers over a part of a canvas, for a picture of that part at `scale`. */
function drawGrid(pageId, index, part, scale) {
    for (const old of document.querySelectorAll(".bubble-grid")) old.remove();
    const page = document.getElementById(pageId);
    const canvas = page.querySelectorAll(".bloom-canvas")[index];
    const step = [10, 20, 50, 100].find((n) => n * scale >= 45) ?? 200;
    const parts = [];
    // The book's stylesheets say how large text is, so these say it more strongly.
    const text = (x, y, n) =>
        parts.push(
            `<text x="${x}" y="${y}" style="font:bold ${14 / scale}px Arial!important;fill:#c00000;stroke:white;stroke-width:${4 / scale};paint-order:stroke">${n}</text>`,
        );
    const line = (x1, y1, x2, y2) =>
        parts.push(
            `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="white" stroke-opacity=".5" stroke-width="${2 / scale}"/><path d="M${x1} ${y1}L${x2} ${y2}" stroke="#c00000" stroke-opacity=".6" stroke-width="${0.8 / scale}"/>`,
        );
    // The lines first, so that they do not run through the numbers.
    const [right, bottom] = [part.x + part.width, part.y + part.height];
    const from = (start) => Math.ceil(start / step) * step;
    for (let x = from(part.x); x < right; x += step) line(x, part.y, x, bottom);
    for (let y = from(part.y); y < bottom; y += step) line(part.x, y, right, y);
    for (let x = from(part.x); x < right; x += step)
        text(x - 8 / scale, part.y + 14 / scale, x);
    for (let y = from(part.y); y < bottom; y += step)
        if (y > part.y + 25 / scale) text(part.x + 2 / scale, y + 5 / scale, y);
    canvas.insertAdjacentHTML(
        "beforeend",
        `<svg class="bubble-grid" style="position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;z-index:99999">${parts.join("")}</svg>`,
    );
}
