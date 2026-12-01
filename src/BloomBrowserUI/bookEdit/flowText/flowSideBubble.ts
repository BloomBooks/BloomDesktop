// The panels Bloom puts beside the box each one is about, their arrows pointing at the box's
// right edge: the panel a box wears while it holds more text than it shows
// (OverflowChecker/overflowPanel.tsx) and the panel a chained group shows while a refit of its
// chain waits to be run (flowReflowBubble.tsx). They are drawn in the source bubbles' own palette
// (sourceBubbles.less) and this module places them, so the two are one family rather than two
// things that happen to look alike.
//
// They are NOT qtips, although the source bubbles are. Both jquery.qtip.js and
// jquery.qtipSecondary.js keep their one API object per element under the same `qtip` jQuery data
// key, and a second bind to an element that already has one destroys the first (see `init` in
// lib/jquery.qtip.js): a bubble put on a group with a source bubble would take the source bubble
// away.
//
// A panel goes in #page-scaling-container, which is where the source-bubble qtips are placed as
// well (bloomQtipUtils.qtipZoomContainer). That container carries the page zoom, so a panel
// scales with the page, and it is outside the page's own content, so it cannot reach the saved
// page or disturb CKEditor.

const kPageSelector = ".bloom-page";
// Where the source bubbles are placed, and so where these panels are placed: the element that
// carries the page zoom.
const kScalingContainerSelector = "#page-scaling-container";

// How far to the right of the box a panel's own left edge sits: the width of the arrow it wears,
// so that the point of the arrow lands on the box's right edge. The panel is about that box, and
// a panel standing off in the dark area beside the page would be about the page.
const kArrowWidth = 12;
// How far below a source bubble the lowest panel sits when the group is too short for its
// bottom to clear it.
const kGapFromSourceBubble = 6;
// How far apart two panels on the same group sit.
const kGapBetweenBubbles = 6;
// What a source bubble is usually tall, for the case where the group says it has one but there
// is nothing to measure. Erring high keeps a panel clear of it.
const kTypicalSourceBubbleHeight = 160;

/** What a panel is, beyond its own content: the group it is about and where it sits in the stack. */
interface ISideBubble {
    group: HTMLElement;
    bubble: HTMLElement;
    /** 0 is the panel nearest the bottom of the group; each higher rank sits above it. */
    rank: number;
}

// Every panel that is up, in the order they were put up, so that two panels of the same rank
// keep a stable order in the stack.
const bubbles: ISideBubble[] = [];

// The window whose resize we are watching, while any panel is up. A resize moves the page and
// changes its zoom, and a panel is placed against both.
let watchedWindow: Window | undefined;

/** The class every panel of this family wears, which is what editMode.less draws them from. */
export const kSideBubbleClass = "bloom-flow-sideBubble";

/**
 * Put a panel beside the page, about this group, and remember it. `rank` says where it goes in
 * the stack when the group has more than one: 0 sits at the bottom of the group, and each higher
 * rank above the one below it.
 */
export function attachSideBubble(
    group: HTMLElement,
    bubble: HTMLElement,
    rank: number,
): void {
    const page = group.closest<HTMLElement>(kPageSelector);
    if (!page) {
        return;
    }

    getBubbleHome(page).appendChild(bubble);
    bubbles.push({ group, bubble, rank });
    startWatchingForResize(group.ownerDocument.defaultView ?? undefined);
}

/**
 * Take a panel away. The caller owns whatever the panel holds -- a React root, say -- so it
 * unmounts that itself; this takes the element out of the page and forgets it.
 */
export function detachSideBubble(bubble: HTMLElement): void {
    const index = bubbles.findIndex((entry) => entry.bubble === bubble);
    if (index >= 0) {
        bubbles.splice(index, 1);
    }

    bubble.remove();
    if (!bubbles.length) {
        stopWatchingForResize();
    }
}

/** The panels this module is holding for this group, lowest rank first. */
export function getSideBubblesFor(group: HTMLElement): HTMLElement[] {
    return bubbles
        .filter((entry) => entry.group === group)
        .sort((left, right) => left.rank - right.rank)
        .map((entry) => entry.bubble);
}

/**
 * Put every panel of this group where it belongs. Call this after rendering or resizing a panel:
 * the whole group is placed, because the panels of a group are stacked against each other.
 */
export function placeSideBubblesFor(group: HTMLElement): void {
    const stack = getSideBubblesFor(group);
    if (!stack.length) {
        return;
    }

    const container = stack[0].parentElement;
    if (!container) {
        return;
    }

    const containerRect = container.getBoundingClientRect();
    const groupRect = group.getBoundingClientRect();
    const placement = computeSideBubblePlacement({
        containerLeft: containerRect.left,
        containerTop: containerRect.top,
        zoom: getZoom(container),
        groupRight: groupRect.right,
        groupTop: groupRect.top,
        groupBottom: groupRect.bottom,
        bubbleHeight: stack[0].offsetHeight,
        sourceBubbleHeight: getSourceBubbleHeight(group),
    });

    let top = placement.top;
    stack.forEach((bubble, index) => {
        if (index > 0) {
            top -= kGapBetweenBubbles + bubble.offsetHeight;
        }

        bubble.style.left = `${placement.left}px`;
        bubble.style.top = `${top}px`;
    });
}

/** Put every panel back where it belongs, because the page has moved or changed size. */
export function placeEverySideBubble(): void {
    const groups: HTMLElement[] = [];
    bubbles.forEach((entry) => {
        if (
            entry.group.isConnected &&
            entry.bubble.isConnected &&
            !groups.includes(entry.group)
        ) {
            groups.push(entry.group);
        }
    });
    groups.forEach(placeSideBubblesFor);
}

/** Where a panel sits, in the coordinates of the container it is placed in. */
export interface ISideBubblePlacement {
    left: number;
    top: number;
}

/**
 * Where the lowest panel of a group goes.
 *
 * Across: just to the right of the group, so that the point of the panel's arrow lands on the
 * box's right edge. That is what says which box the panel is about.
 *
 * Down: its BOTTOM lined up with the bottom of the group it belongs to. A source bubble hangs
 * from the TOP of the same group, so on any group taller than the two of them together that
 * alone keeps the panel clear of it. On a shorter group it would not, so the panel goes below
 * where the source bubble ends instead. A group with no source bubble is only ever
 * bottom-aligned; pass 0 for sourceBubbleHeight to say there is none.
 */
export function computeSideBubblePlacement(args: {
    /** The container's own top left corner, in viewport pixels. */
    containerLeft: number;
    containerTop: number;
    /** The zoom the container's transform carries; its coordinates are multiplied by this. */
    zoom: number;
    /** The group's right edge, top and bottom, in viewport pixels. */
    groupRight: number;
    groupTop: number;
    groupBottom: number;
    /** The panel's own height, in the container's coordinates. */
    bubbleHeight: number;
    /** The height of the source bubble on this group, or 0 when it has none. */
    sourceBubbleHeight: number;
}): ISideBubblePlacement {
    const zoom = args.zoom || 1;
    const left = (args.groupRight - args.containerLeft) / zoom + kArrowWidth;
    const groupTop = (args.groupTop - args.containerTop) / zoom;
    const groupBottom = (args.groupBottom - args.containerTop) / zoom;
    const bottomAligned = groupBottom - args.bubbleHeight;
    if (!args.sourceBubbleHeight) {
        return { left, top: bottomAligned };
    }

    const belowSourceBubble =
        groupTop + args.sourceBubbleHeight + kGapFromSourceBubble;
    return { left, top: Math.max(bottomAligned, belowSourceBubble) };
}

/**
 * Where a panel is put: beside the page, in the element that carries the page zoom, which is
 * where the source bubbles go too. A document without that container, such as a test's, gets
 * the page's own parent.
 */
export function getBubbleHome(page: HTMLElement): HTMLElement {
    return (
        page.ownerDocument.querySelector<HTMLElement>(
            kScalingContainerSelector,
        ) ??
        page.parentElement ??
        page.ownerDocument.body
    );
}

/**
 * How tall the source bubble on this group is, or 0 when it has none.
 *
 * A group's aria-describedby is saved with the page and can name a tooltip that no longer
 * exists, and a group can be marked as having a bubble before that bubble has been rendered
 * (BloomHintBubbles says as much), so a typical height stands in when the group says it has one
 * and there is nothing to measure.
 */
function getSourceBubbleHeight(group: HTMLElement): number {
    if (!group.hasAttribute("data-hasqtip")) {
        return 0;
    }

    const tipId = group.getAttribute("aria-describedby");
    const tip = tipId ? group.ownerDocument.getElementById(tipId) : undefined;
    return tip?.offsetHeight || kTypicalSourceBubbleHeight;
}

/** The zoom the page's container carries, or 1 when it carries none. */
function getZoom(container: HTMLElement): number {
    const view = container.ownerDocument.defaultView;
    const transform = view?.getComputedStyle(container).transform;
    if (!view || !transform || transform === "none") {
        return 1;
    }

    // jsdom has no DOMMatrix, and a transform we cannot read is one we cannot allow for.
    if (!view.DOMMatrix) {
        return 1;
    }

    try {
        return new view.DOMMatrix(transform).a || 1;
    } catch {
        return 1;
    }
}

function startWatchingForResize(view: Window | undefined): void {
    if (!view || watchedWindow === view) {
        return;
    }

    stopWatchingForResize();
    watchedWindow = view;
    view.addEventListener("resize", placeEverySideBubble);
}

function stopWatchingForResize(): void {
    watchedWindow?.removeEventListener("resize", placeEverySideBubble);
    watchedWindow = undefined;
}
