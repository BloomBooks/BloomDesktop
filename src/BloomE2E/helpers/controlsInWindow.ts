// Judge a whole screen of Bloom the way a person does when they make the window small: can every
// control still be reached, and does any control lie on top of another?
//
// A control is reachable when it lies inside the window, or inside a scroller that can scroll it
// into view, and that scroller is reachable in turn, out to the window. A control that sticks out
// past the edge of something that clips it without scrolling, or past the window when the window
// does not scroll, is cut off: a person cannot get to its hidden part. A frame (the page list, the
// page, the toolbox, a preview) is judged the same way, and the controls inside it against the
// frame's own window, so a control is reachable when it is reachable in its frame and the frame
// is reachable in the window.
//
// Two controls overlap when the parts of them that a person can see share area. Each control is
// first cut down to what its clipping ancestors and frames show, so a page thumbnail scrolled out
// of sight under the page list's header does not count as lying on the header. A control nested
// inside another (an icon button inside a tab) is not an overlap.
//
// Everything is read in one evaluate in the shell page, which reaches into the frames of the Edit
// tab and the Publish screens directly, because they are served from the same origin as the shell.

import type { Page } from "@playwright/test";
import { describeRect, type IRect } from "./geometry";

/** What counts as a control: something a person clicks, types into or chooses from. */
const kControlSelector = [
    "button",
    "a[href]",
    "input:not([type=hidden])",
    "select",
    "textarea",
    "[role=button]",
    "[role=tab]",
    "[role=checkbox]",
    "[role=radio]",
    "[role=switch]",
    "[role=combobox]",
    "[role=menuitem]",
    "[role=slider]",
    "[role=link]",
    "[role=textbox]",
    "[contenteditable=true]",
].join(",");

/** One control or frame that a person cannot fully get to, or two controls that cover each other. */
export interface ILayoutProblem {
    kind: "cut off" | "overlap";
    description: string;
}

/** What checkControlsInWindow found. */
export interface IControlsInWindow {
    /** How many visible controls it looked at, so a test can tell that it looked at something. */
    controlCount: number;
    /** The frames it looked into, by id, name or file name. */
    frames: string[];
    problems: ILayoutProblem[];
}

/**
 * Look at every visible control in the Bloom window, in the shell and in every frame below it,
 * and say which ones a person cannot reach and which overlap. `mayBeCutOff` is a CSS selector
 * (matched in the shell and in every frame) for a part of the window whose controls are left out
 * of the check for being cut off, though not of the check for overlap: a test uses it for a known
 * and accepted limit at a size, and says which card accepted it.
 */
export async function checkControlsInWindow(
    page: Page,
    options?: { mayBeCutOff?: string },
): Promise<IControlsInWindow> {
    const found = await page.evaluate(
        ({ controlSelector, mayBeCutOff }) => {
            interface IR {
                x: number;
                y: number;
                width: number;
                height: number;
            }
            interface IControl {
                element: Element;
                name: string;
                visible: IR | undefined;
            }
            const tolerance = 1.5;
            const intersect = (a: IR, b: IR): IR | undefined => {
                const x = Math.max(a.x, b.x);
                const y = Math.max(a.y, b.y);
                const r = Math.min(a.x + a.width, b.x + b.width);
                const btm = Math.min(a.y + a.height, b.y + b.height);
                if (r - x <= tolerance || btm - y <= tolerance)
                    return undefined;
                return { x, y, width: r - x, height: btm - y };
            };
            const nameOf = (e: Element): string => {
                const label =
                    e.getAttribute("aria-label") ||
                    e.getAttribute("title") ||
                    e.getAttribute("data-testid") ||
                    (e.textContent ?? "").trim().replace(/\s+/g, " ") ||
                    e.getAttribute("name") ||
                    e.id ||
                    "";
                const role = e.getAttribute("role") || e.tagName.toLowerCase();
                return `${role} "${label.slice(0, 50)}"`;
            };
            const cutOff: string[] = [];
            const frames: string[] = [];
            const controls: IControl[] = [];

            // Walk one document. `offset` puts its coordinates into the shell's: where its origin
            // lies, and how much the frames above scale it (the Publish previews draw their
            // frame at a fraction of its size with a CSS transform). `clip` is the part of it
            // that the frames above show (undefined when none of it shows).
            const visit = (
                doc: Document,
                offset: { x: number; y: number; scale: number },
                clip: IR | undefined,
                where: string,
            ) => {
                const win = doc.defaultView!;
                const toShell = (r: DOMRect): IR => ({
                    x: offset.x + r.x * offset.scale,
                    y: offset.y + r.y * offset.scale,
                    width: r.width * offset.scale,
                    height: r.height * offset.scale,
                });
                const viewport: IR = {
                    x: offset.x,
                    y: offset.y,
                    width: win.innerWidth * offset.scale,
                    height: win.innerHeight * offset.scale,
                };
                // Whether the document as a whole scrolls in this direction.
                const rootScrolls = (axis: "x" | "y"): boolean => {
                    const root = doc.scrollingElement ?? doc.documentElement;
                    for (const e of [doc.documentElement, doc.body]) {
                        if (!e) continue;
                        const style = win.getComputedStyle(e);
                        const overflow =
                            axis === "x" ? style.overflowX : style.overflowY;
                        if (overflow === "hidden" || overflow === "clip")
                            return false;
                    }
                    return axis === "x"
                        ? root.scrollWidth > win.innerWidth + tolerance
                        : root.scrollHeight > win.innerHeight + tolerance;
                };

                // Why a person cannot get to all of `element`, or undefined when they can. Climbs
                // the clipping ancestors: where the element sticks out of one, that one must scroll
                // in that direction, and then the question becomes whether it can be reached.
                // Also returns the part of the element that shows now.
                const reach = (
                    element: Element,
                    rect: IR,
                ): { problem?: string; visible?: IR } => {
                    let current = rect;
                    let visible = clip ? intersect(rect, clip) : undefined;
                    for (
                        let ancestor = element.parentElement;
                        ancestor &&
                        ancestor !== doc.body &&
                        ancestor !== doc.documentElement;
                        ancestor = ancestor.parentElement
                    ) {
                        const style = win.getComputedStyle(ancestor);
                        const clipsX = style.overflowX !== "visible";
                        const clipsY = style.overflowY !== "visible";
                        if (!clipsX && !clipsY) continue;
                        const box = toShell(ancestor.getBoundingClientRect());
                        // The ancestor's padding box, without its borders and scroll bars.
                        const inner: IR = {
                            x: box.x + ancestor.clientLeft * offset.scale,
                            y: box.y + ancestor.clientTop * offset.scale,
                            width: ancestor.clientWidth * offset.scale,
                            height: ancestor.clientHeight * offset.scale,
                        };
                        if (visible)
                            visible = intersect(visible, {
                                x: clipsX ? inner.x : -1e6,
                                y: clipsY ? inner.y : -1e6,
                                width: clipsX ? inner.width : 2e6,
                                height: clipsY ? inner.height : 2e6,
                            });
                        const outX =
                            clipsX &&
                            (current.x < inner.x - tolerance ||
                                current.x + current.width >
                                    inner.x + inner.width + tolerance);
                        const outY =
                            clipsY &&
                            (current.y < inner.y - tolerance ||
                                current.y + current.height >
                                    inner.y + inner.height + tolerance);
                        if (!outX && !outY) continue;
                        const scrolls = (overflow: string) =>
                            overflow === "auto" || overflow === "scroll";
                        const canX =
                            scrolls(style.overflowX) &&
                            ancestor.scrollWidth >
                                ancestor.clientWidth + tolerance;
                        const canY =
                            scrolls(style.overflowY) &&
                            ancestor.scrollHeight >
                                ancestor.clientHeight + tolerance;
                        if ((outX && !canX) || (outY && !canY))
                            return {
                                problem:
                                    `it sticks out of ${nameOf(ancestor)}, which clips it ` +
                                    `without scrolling ${outX && !canX ? "sideways" : "up and down"}`,
                                visible,
                            };
                        // Scrolling brings it into the ancestor's box; carry on with that box.
                        current = inner;
                    }
                    const outX =
                        current.x < viewport.x - tolerance ||
                        current.x + current.width >
                            viewport.x + viewport.width + tolerance;
                    const outY =
                        current.y < viewport.y - tolerance ||
                        current.y + current.height >
                            viewport.y + viewport.height + tolerance;
                    if (
                        (outX && !rootScrolls("x")) ||
                        (outY && !rootScrolls("y"))
                    )
                        return {
                            problem: `it sticks out of ${where}, which does not scroll to it`,
                            visible,
                        };
                    return { visible };
                };

                for (const element of Array.from(
                    doc.querySelectorAll(controlSelector),
                )) {
                    if (
                        !(element as HTMLElement).checkVisibility?.({
                            opacityProperty: true,
                            visibilityProperty: true,
                        })
                    )
                        continue;
                    const own = element.getBoundingClientRect();
                    if (own.width < 2 || own.height < 2) continue;
                    // A control that something has deliberately put far outside the window, as
                    // screen-reader helpers do, is not part of the layout.
                    if (
                        own.right < -1000 ||
                        own.bottom < -1000 ||
                        own.left > win.innerWidth + 1000 ||
                        own.top > win.innerHeight + 1000
                    )
                        continue;
                    const name = `${nameOf(element)} in ${where}`;
                    const rect = toShell(own);
                    const { problem, visible } = reach(element, rect);
                    if (
                        problem &&
                        !(mayBeCutOff && element.closest(mayBeCutOff))
                    )
                        cutOff.push(
                            `${name} at ${JSON.stringify(rect)}: ${problem}`,
                        );
                    controls.push({ element, name, visible });
                }

                for (const frame of Array.from(
                    doc.querySelectorAll("iframe"),
                )) {
                    if (!frame.checkVisibility?.({ visibilityProperty: true }))
                        continue;
                    const own = frame.getBoundingClientRect();
                    if (own.width < 2 || own.height < 2) continue;
                    const frameName =
                        frame.id ||
                        frame.name ||
                        frame.src.split("?")[0].split("/").pop() ||
                        "";
                    frames.push(frameName);
                    const rect = toShell(own);
                    const { problem, visible } = reach(frame, rect);
                    if (problem && !(mayBeCutOff && frame.closest(mayBeCutOff)))
                        cutOff.push(
                            `frame "${frameName}" in ${where} at ${JSON.stringify(rect)}: ${problem}`,
                        );
                    // A frame whose document this page cannot read (a PDF viewer, another
                    // origin) is judged only as a whole, above.
                    let inner: Document | null = null;
                    try {
                        inner = frame.contentDocument;
                    } catch {
                        inner = null;
                    }
                    if (!inner?.defaultView) continue;
                    // How much a CSS transform on the frame scales what it draws.
                    const frameScale =
                        frame.offsetWidth > 0
                            ? offset.scale * (own.width / frame.offsetWidth)
                            : offset.scale;
                    visit(
                        inner,
                        {
                            x: rect.x + frame.clientLeft * frameScale,
                            y: rect.y + frame.clientTop * frameScale,
                            scale: frameScale,
                        },
                        visible,
                        `frame "${frameName}"`,
                    );
                }
            };

            visit(
                document,
                { x: 0, y: 0, scale: 1 },
                {
                    x: 0,
                    y: 0,
                    width: window.innerWidth,
                    height: window.innerHeight,
                },
                "the window",
            );

            const overlaps: string[] = [];
            for (let i = 0; i < controls.length; i++)
                for (let j = i + 1; j < controls.length; j++) {
                    const a = controls[i];
                    const b = controls[j];
                    if (!a.visible || !b.visible) continue;
                    if (
                        a.element.contains(b.element) ||
                        b.element.contains(a.element)
                    )
                        continue;
                    if (intersect(a.visible, b.visible))
                        overlaps.push(
                            `${a.name} at ${JSON.stringify(a.visible)} overlaps ${b.name} at ` +
                                `${JSON.stringify(b.visible)}`,
                        );
                }
            return { controlCount: controls.length, cutOff, overlaps, frames };
        },
        {
            controlSelector: kControlSelector,
            mayBeCutOff: options?.mayBeCutOff ?? "",
        },
    );
    // Write each rectangle as geometry.ts does in its failure messages.
    const tidy = (text: string) =>
        text.replace(/\{"x":[^}]*\}/g, (json) =>
            describeRect(JSON.parse(json) as IRect),
        );
    return {
        controlCount: found.controlCount,
        frames: found.frames,
        problems: [
            ...found.cutOff.map((d) => ({
                kind: "cut off" as const,
                description: tidy(d),
            })),
            ...found.overlaps.map((d) => ({
                kind: "overlap" as const,
                description: tidy(d),
            })),
        ],
    };
}
