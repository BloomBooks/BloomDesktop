// The drawers of a game page while the author edits it: putting canvas elements in a drawer, taking them out, and scrolling it. A
// drawer is a tray that holds more things than fit in it. bloom-player's gameDrawer.ts knows how the page's HTML marks one and where the
// things in it stand; docs/scripted-games/drawer.md describes the HTML.
//
// The things in a drawer are canvas elements beside it, so the rest of the canvas element code selects, resizes and changes them
// like any others. While the author edits, a thing's left and top are where it is seen, scrolled, so that the control frame, the arrow to
// the target and the mouse all find it there. What is saved has them as they are before anyone scrolls (putDrawersAsSaved).

import { Comical } from "comicaljs";
import {
    arrangeDrawer,
    Box,
    DrawerOptions,
    DrawerView,
    getBoxOf,
    getDrawerOf,
    getDrawerOptions,
    getDrawers,
    getTarget,
    getThingsInDrawer,
    kDrawerClass,
    kDrawerIdAttribute,
    kDrawerOrderAttribute,
    kInDrawerAttribute,
    Place,
    putDrawersAsSaved,
    RoomInDrawer,
    setCard,
    setClip,
    setDrawerOptions,
    setPlace,
    setShownAsCard,
} from "bloom-player";
import {
    kBackgroundImageClass,
    kCanvasElementClass,
} from "../../toolbox/canvas/canvasElementConstants";
import { theOneUndoStack } from "../../undo/UndoStack";
import { syncBubbleLevelsToDomOrder } from "./CanvasElementZOrder";

export interface ICanvasElementDrawersHost {
    getAllBloomCanvasesOnPage: () => HTMLElement[];
    getActiveElement: () => HTMLElement | undefined;
    setActiveElement: (element: HTMLElement | undefined) => void;
    // The control frame and the arrow to the target go where the active element now is.
    followActiveElement: () => void;
}

// What the author can change about the drawers of a canvas, to put back with Undo.
type DrawerState = Map<
    HTMLElement,
    {
        inDrawer: string | null;
        order: string | null;
        box: Box;
        // Of a drawer.
        options: DrawerOptions | undefined;
    }
>;

// How near the end of a drawer, in the pixels of the page, something that is dragged scrolls it.
const kScrollEdge = 45;

// Whether a canvas element can go in a drawer. Not the page's background and header, what shows only with a result, the sentence of
// an Order Words page, another drawer, nor a text with a drawn bubble, which comicaljs draws on a canvas of its own.
export function canGoInDrawer(element: HTMLElement): boolean {
    const bubble = element.getAttribute("data-bubble");
    const style =
        bubble && (JSON.parse(bubble.replace(/`/g, '"')).style as string);
    return (
        element.classList.contains(kCanvasElementClass) &&
        (!style || style === "none") &&
        ![
            kBackgroundImageClass,
            kDrawerClass,
            "bloom-passive-element",
            "drag-item-correct",
            "drag-item-wrong",
            "drag-item-order-sentence",
        ].some((name) => element.classList.contains(name))
    );
}

// Gives the drawer an id that no other drawer of the page has.
export function giveDrawerNewId(drawer: HTMLElement): void {
    const used = getDrawers(drawer.ownerDocument).map((other) =>
        other.getAttribute(kDrawerIdAttribute),
    );
    let n = 1;
    while (used.includes(`drawer${n}`)) n++;
    drawer.setAttribute(kDrawerIdAttribute, `drawer${n}`);
}

export class CanvasElementDrawers {
    private views = new Map<HTMLElement, DrawerView>();
    private observer: MutationObserver | undefined;
    private canvases: HTMLElement[] = [];
    // What the author is dragging, if it could go in a drawer. It is in none until it is let go.
    private dragged: HTMLElement | undefined;
    // What the author is resizing or cropping, which decides itself where it is.
    private resized: HTMLElement | undefined;
    // The drawers as they were before what the author is doing now.
    private stateBefore: DrawerState | undefined;
    private scrollTimer: number | undefined;

    public constructor(private host: ICanvasElementDrawersHost) {}

    // Starts showing the drawers for editing. Call it when the canvas elements are in place for the current language.
    public start(): void {
        this.stop();
        this.canvases = this.host
            .getAllBloomCanvasesOnPage()
            .filter((canvas) => !canvas.closest(`.${kCanvasElementClass}`));
        // Whatever changes a drawer or the size of something in one, the row follows at once: an observer hears before the
        // browser draws the page.
        this.observer = new MutationObserver((records) => {
            if (records.some(isAboutCanvasElements)) this.refresh();
        });
        this.canvases.forEach((canvas) => {
            this.observer!.observe(canvas, {
                attributes: true,
                attributeFilter: ["style", "class", kInDrawerAttribute],
                childList: true,
                subtree: true,
            });
            canvas.addEventListener("wheel", this.handleWheel, {
                passive: false,
            });
        });
        this.refresh();
    }

    // Leaves the page as it is saved.
    public stop(): void {
        this.observer?.disconnect();
        this.observer = undefined;
        this.stopScrolling();
        this.dragged = undefined;
        this.resized = undefined;
        this.stateBefore = undefined;
        this.views.forEach((view) => view.remove());
        this.views.clear();
        this.canvases.forEach((canvas) => {
            canvas.removeEventListener("wheel", this.handleWheel);
            putDrawersAsSaved(canvas);
        });
        this.canvases = [];
    }

    // Shows every drawer, and what is in it, as they now are.
    public refresh(): void {
        if (!this.observer) return;
        const active = this.host.getActiveElement();
        const placeOfActive = active?.getAttribute("style");
        const drawers = this.canvases.flatMap((canvas) => getDrawers(canvas));
        this.views.forEach((view, drawer) => {
            if (drawers.includes(drawer)) return;
            view.remove();
            this.views.delete(drawer);
        });
        this.canvases.forEach((canvas) => {
            canvas
                .querySelectorAll<HTMLElement>(`[${kInDrawerAttribute}]`)
                .forEach((thing) => {
                    // Its drawer is gone, or was on another page.
                    if (!getDrawerOf(thing)) this.takeOut(thing);
                });
        });
        drawers.forEach((drawer) => {
            this.keepBehindItsThings(drawer);
            this.getView(drawer).show();
        });
        // What this changed is no news.
        this.observer.takeRecords();
        if (active && active.getAttribute("style") !== placeOfActive) {
            this.host.followActiveElement();
            this.observer.takeRecords();
        }
    }

    private getView(drawer: HTMLElement): DrawerView {
        let view = this.views.get(drawer);
        if (!view) {
            view = new DrawerView(
                drawer,
                () => this.getItems(drawer),
                (thing, { place, clip, card }) => {
                    setCard(thing, card);
                    if (thing === this.resized) {
                        setClip(thing, "");
                        return;
                    }
                    setPlace(thing, place);
                    setClip(thing, clip);
                },
                () => this.handleScrolled(drawer),
                false,
                true,
            );
            this.views.set(drawer, view);
            const scroll = readRememberedScroll(drawer);
            if (scroll) {
                view.show(); // so that it knows how far it can go
                view.scrollTo(scroll);
            }
        }
        return view;
    }

    // What is in the row: with room, where it would go, for what is being dragged over the drawer.
    private getItems(drawer: HTMLElement): (HTMLElement | RoomInDrawer)[] {
        const items: (HTMLElement | RoomInDrawer)[] = getThingsInDrawer(drawer);
        const dragged = this.dragged;
        const view = this.views.get(drawer);
        if (dragged && view && this.findDrawerUnder(dragged) === drawer) {
            const [{ length }] = arrangeDrawer(drawer, [dragged]).entries;
            items.splice(view.countThingsBefore(getMiddleOf(dragged)), 0, {
                room: length,
            });
        }
        return items;
    }

    // The things of a drawer are drawn on top of it only when they come after it.
    private keepBehindItsThings(drawer: HTMLElement): void {
        const canvas = drawer.parentElement!;
        const first = Array.from(canvas.children).find(
            (child) =>
                child.getAttribute(kInDrawerAttribute) ===
                drawer.getAttribute(kDrawerIdAttribute),
        );
        if (
            first &&
            first.compareDocumentPosition(drawer) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ) {
            canvas.insertBefore(drawer, first);
            syncBubbleLevelsToDomOrder(canvas);
        }
    }

    private handleScrolled(drawer: HTMLElement): void {
        rememberScroll(drawer, this.views.get(drawer)?.scroll ?? 0);
        this.observer?.takeRecords();
        const active = this.host.getActiveElement();
        if (!active || active === this.dragged) return;
        if (getDrawerOf(active) !== drawer) return;
        if (this.views.get(drawer)!.isInSight(active)) {
            this.host.followActiveElement();
        } else {
            // Its control frame would stand over something else.
            this.host.setActiveElement(undefined);
        }
        this.observer?.takeRecords();
    }

    private handleWheel = (e: WheelEvent): void => {
        if (e.ctrlKey) return; // this zooms the page
        const canvas = e.currentTarget as HTMLElement;
        const drawer = this.findDrawerAt(canvas, getPointOn(canvas, e));
        if (drawer && this.getView(drawer).turnWheel(e)) {
            e.preventDefault();
            e.stopPropagation();
        }
    };

    private findDrawerAt(
        canvas: HTMLElement,
        point: Place,
    ): HTMLElement | undefined {
        return getDrawers(canvas).find((drawer) => {
            const { left, top, width, height } = getBoxOf(drawer);
            return (
                drawer.offsetWidth > 0 &&
                point.x > left &&
                point.x < left + width &&
                point.y > top &&
                point.y < top + height
            );
        });
    }

    private findDrawerUnder(element: HTMLElement): HTMLElement | undefined {
        const canvas = element.parentElement;
        return canvas && this.canvases.includes(canvas)
            ? this.findDrawerAt(canvas, getMiddleOf(element))
            : undefined;
    }

    // Scrolls its drawer as far as it takes to show all of the element, if it is in one.
    public reveal(element: HTMLElement): void {
        const drawer = getDrawerOf(element);
        if (drawer) this.views.get(drawer)?.reveal(element);
        this.observer?.takeRecords();
    }

    // The author starts to drag a canvas element. What is in a drawer comes out of it.
    public startDragging(element: HTMLElement): void {
        if (!this.hasDrawers()) return;
        this.stateBefore = this.getState();
        if (!canGoInDrawer(element)) return;
        this.dragged = element;
        this.takeOut(element);
        this.scrollTimer = window.setInterval(
            this.scrollUnderDragged,
            25,
        ) as number;
    }

    // The author starts to resize, crop or turn a canvas element.
    public startResizing(element: HTMLElement): void {
        if (!this.hasDrawers()) return;
        this.stateBefore = this.getState();
        this.resized = element;
    }

    // Most pages have none, and then there is nothing to keep track of.
    private hasDrawers(): boolean {
        return this.canvases.some((canvas) => getDrawers(canvas).length > 0);
    }

    // The author lets go of what startDragging or startResizing got.
    public endChange(): void {
        const before = this.stateBefore;
        const dragged = this.dragged;
        this.stopScrolling();
        this.stateBefore = undefined;
        this.dragged = undefined;
        this.resized = undefined;
        if (!before) return;
        if (dragged) this.putInDrawerUnder(dragged, getMiddleOf(dragged));
        this.refresh();
        if (dragged) this.reveal(dragged);
        this.pushUndo(before);
    }

    // While something is held over an end of a drawer, the row goes that way.
    private scrollUnderDragged = (): void => {
        const drawer = this.dragged && this.findDrawerUnder(this.dragged);
        if (!drawer) return;
        const view = this.getView(drawer);
        const box = getBoxOf(drawer);
        const middle = getMiddleOf(this.dragged!);
        const before = view.isUpright
            ? middle.y - box.top
            : middle.x - box.left;
        const after = (view.isUpright ? box.height : box.width) - before;
        const direction = view.isReversed ? -1 : 1;
        if (before < kScrollEdge) view.scrollTo(view.scroll - 5 * direction);
        else if (after < kScrollEdge)
            view.scrollTo(view.scroll + 5 * direction);
    };

    private stopScrolling(): void {
        window.clearInterval(this.scrollTimer);
        this.scrollTimer = undefined;
    }

    // Puts a new canvas element, dropped from a tool at this point of the window, in the drawer there, if there is one.
    public putInDrawerAt(
        element: HTMLElement,
        point: { clientX: number; clientY: number },
    ): void {
        if (!canGoInDrawer(element)) return;
        this.putInDrawerUnder(
            element,
            getPointOn(element.parentElement!, point),
        );
        this.refresh();
        this.reveal(element);
        // Its target was put near the place where it was dropped, which is in the drawer.
        const target = getDrawerOf(element) && getTarget(element);
        if (target) moveTargetToFreePlace(target);
        this.host.followActiveElement();
    }

    private putInDrawerUnder(element: HTMLElement, point: Place): void {
        const drawer = this.findDrawerAt(element.parentElement!, point);
        if (!drawer) return;
        const index = this.getView(drawer).countThingsBefore(point);
        this.putIn(drawer, element, index);
    }

    private putIn(
        drawer: HTMLElement,
        element: HTMLElement,
        index: number,
    ): void {
        const things = getThingsInDrawer(drawer).filter((t) => t !== element);
        things.splice(index, 0, element);
        element.setAttribute(
            kInDrawerAttribute,
            drawer.getAttribute(kDrawerIdAttribute)!,
        );
        things.forEach((thing, i) => {
            const order = `${i + 1}`;
            if (thing.getAttribute(kDrawerOrderAttribute) !== order) {
                thing.setAttribute(kDrawerOrderAttribute, order);
            }
        });
    }

    private takeOut(element: HTMLElement): void {
        element.removeAttribute(kInDrawerAttribute);
        element.removeAttribute(kDrawerOrderAttribute);
        setClip(element, "");
        // It goes on looking like a card if it did.
        setCard(element, undefined);
    }

    // The copy of a drawer is an empty one. The copy of something in a drawer goes in after it.
    public handleDuplicated(source: HTMLElement, copy: HTMLElement): void {
        if (source.classList.contains(kDrawerClass)) {
            copy.classList.add(kDrawerClass);
            giveDrawerNewId(copy);
            setDrawerOptions(copy, getDrawerOptions(source));
        }
        const drawer = getDrawerOf(source);
        if (drawer) {
            const things = getThingsInDrawer(drawer);
            this.putIn(drawer, copy, things.indexOf(source) + 1);
        }
        this.refresh();
        this.reveal(copy);
    }

    // The author changes how the drawer works.
    public setOptions(
        drawer: HTMLElement,
        change: Partial<DrawerOptions>,
    ): void {
        const before = this.getState();
        setDrawerOptions(drawer, { ...getDrawerOptions(drawer), ...change });
        this.refresh();
        this.pushUndo(before);
    }

    // The author says of one picture, in a drawer or not, whether it is shown as a card.
    public showAsCard(picture: HTMLElement, isCard: boolean): void {
        setShownAsCard(picture, isCard);
        this.refresh();
    }

    // Moves something in a drawer one place along the row, for an arrow key. Returns whether it is in a drawer.
    public moveAlongRow(element: HTMLElement, dx: number, dy: number): boolean {
        const drawer = getDrawerOf(element);
        if (!drawer) return false;
        const view = this.getView(drawer);
        const along = view.isUpright ? dy : view.isReversed ? -dx : dx;
        const index = getThingsInDrawer(drawer).indexOf(element);
        if (along !== 0) {
            const before = this.getState();
            this.putIn(drawer, element, Math.max(0, index + Math.sign(along)));
            this.refresh();
            this.reveal(element);
            this.pushUndo(before);
        }
        return true;
    }

    // The author deletes a canvas element. When it is a drawer, what is in it stays on the page: in rows from where the drawer was,
    // or higher when the page has no room below. Returns what to call when the element is gone, which records the Undo.
    public prepareForDelete(element: HTMLElement): () => void {
        if (!element.classList.contains(kDrawerClass)) return () => {};
        const before = this.getState();
        const canvas = element.parentElement!;
        const things = getThingsInDrawer(element);
        things.forEach((thing) => this.takeOut(thing));
        layOutInRows(canvas, things, getBoxOf(element).top);
        return () => {
            this.refresh();
            this.pushUndo(before);
        };
    }

    private getState(): DrawerState {
        const state: DrawerState = new Map();
        this.canvases.forEach((canvas) =>
            canvas
                .querySelectorAll<HTMLElement>(
                    `:scope > .${kCanvasElementClass}`,
                )
                .forEach((element) =>
                    state.set(element, {
                        inDrawer: element.getAttribute(kInDrawerAttribute),
                        order: element.getAttribute(kDrawerOrderAttribute),
                        box: getBoxOf(element),
                        options: element.classList.contains(kDrawerClass)
                            ? getDrawerOptions(element)
                            : undefined,
                    }),
                ),
        );
        return state;
    }

    // Records what the author has just done to a drawer or its things as a step that Undo takes back. Bloom does not undo the moves
    // of other canvas elements.
    private pushUndo(before: DrawerState): void {
        const after = this.getState();
        const isDrawer = (element: HTMLElement) =>
            element.classList.contains(kDrawerClass);
        const isSame = (element: HTMLElement) => {
            const a = before.get(element);
            const b = after.get(element);
            return (
                a?.inDrawer === b?.inDrawer &&
                a?.order === b?.order &&
                // What is in a drawer moves with it, and as the drawer scrolls.
                (!isDrawer(element) ||
                    JSON.stringify([a?.box, a?.options]) ===
                        JSON.stringify([b?.box, b?.options]))
            );
        };
        const changed = Array.from(new Set([...before.keys(), ...after.keys()]))
            // Not what has been added or deleted, except the drawer.
            .filter(
                (element) =>
                    isDrawer(element) ||
                    (before.has(element) && after.has(element)),
            )
            .filter((element) => !isSame(element));
        if (changed.length === 0) return;
        const canvas = (this.canvases.find((c) => c.contains(changed[0])) ??
            this.canvases[0]) as HTMLElement;
        const goTo = (to: DrawerState, from: DrawerState) => {
            // Something else may have changed them since, such as deleting one.
            changed.forEach((element) => {
                const expected = from.get(element);
                if (
                    canvas.contains(element) !== !!expected ||
                    (expected &&
                        element.getAttribute(kInDrawerAttribute) !==
                            expected.inDrawer)
                ) {
                    throw new Error("The drawer has changed since that step.");
                }
            });
            this.applyState(canvas, changed, to);
        };
        theOneUndoStack.push({
            label: "Change a drawer",
            kind: "custom",
            undo: () => goTo(before, after),
            redo: () => goTo(after, before),
        });
    }

    private applyState(
        canvas: HTMLElement,
        elements: HTMLElement[],
        state: DrawerState,
    ): void {
        const active = this.host.getActiveElement();
        elements.forEach((element) => {
            const wanted = state.get(element);
            if (!wanted) {
                if (active === element) this.host.setActiveElement(undefined);
                element.remove();
                return;
            }
            // A drawer goes under everything but the background, and refresh() needs it there before its things.
            if (!canvas.contains(element)) {
                const background = canvas.querySelector(
                    `:scope > .${kBackgroundImageClass}`,
                );
                canvas.insertBefore(
                    element,
                    background ? background.nextSibling : canvas.firstChild,
                );
            }
            const setAttribute = (name: string, value: string | null) =>
                value === null
                    ? element.removeAttribute(name)
                    : element.setAttribute(name, value);
            setAttribute(kInDrawerAttribute, wanted.inDrawer);
            setAttribute(kDrawerOrderAttribute, wanted.order);
            if (wanted.options) setDrawerOptions(element, wanted.options);
            if (wanted.inDrawer === null) {
                setClip(element, "");
                setCard(element, undefined);
                const { left, top, width, height } = wanted.box;
                setPlace(element, { x: left, y: top });
                element.style.width = `${width}px`;
                element.style.height = `${height}px`;
            }
        });
        syncBubbleLevelsToDomOrder(canvas);
        Comical.update(canvas);
        this.refresh();
        this.host.followActiveElement();
    }
}

// Whether a change is one of a canvas element of the page, and not, say, of what the author types in it.
function isAboutCanvasElements(record: MutationRecord): boolean {
    const isCanvasElement = (node: Node) =>
        (node as Element).classList?.contains(kCanvasElementClass);
    return record.type === "childList"
        ? [
              ...Array.from(record.addedNodes),
              ...Array.from(record.removedNodes),
          ].some(isCanvasElement)
        : isCanvasElement(record.target);
}

function getMiddleOf(element: HTMLElement): Place {
    const { left, top, width, height } = getBoxOf(element);
    return { x: left + width / 2, y: top + height / 2 };
}

// The point of the window in the pixels of the canvas.
function getPointOn(
    canvas: HTMLElement,
    { clientX, clientY }: { clientX: number; clientY: number },
): Place {
    const box = canvas.getBoundingClientRect();
    const zoom = box.width / canvas.offsetWidth || 1;
    return { x: (clientX - box.left) / zoom, y: (clientY - box.top) / zoom };
}

// Moves the target as short a way as it takes to be clear of the drawers, the other targets and the page's header. It stays where it is when
// the page has no such place.
function moveTargetToFreePlace(target: HTMLElement): void {
    const canvas = target.parentElement!;
    const step = 10;
    const taken = Array.from(
        canvas.querySelectorAll<HTMLElement>(
            `:scope > .${kDrawerClass}, :scope > .bloom-passive-element, :scope > [data-target-of]`,
        ),
    )
        .filter((other) => other !== target)
        .map((other) => ({
            left: other.offsetLeft,
            top: other.offsetTop,
            right: other.offsetLeft + other.offsetWidth,
            bottom: other.offsetTop + other.offsetHeight,
        }));
    const { offsetWidth: width, offsetHeight: height } = target;
    const isFree = (x: number, y: number) =>
        taken.every(
            (box) =>
                x >= box.right + step ||
                x + width + step <= box.left ||
                y >= box.bottom + step ||
                y + height + step <= box.top,
        );
    const { offsetLeft, offsetTop } = target;
    let best: Place | undefined;
    let shortest = Infinity;
    for (let y = step; y + height + step <= canvas.clientHeight; y += step) {
        for (let x = step; x + width + step <= canvas.clientWidth; x += step) {
            const distance = Math.hypot(x - offsetLeft, y - offsetTop);
            if (distance < shortest && isFree(x, y)) {
                best = { x, y };
                shortest = distance;
            }
        }
    }
    if (best && !isFree(offsetLeft, offsetTop)) setPlace(target, best);
}

function layOutInRows(
    canvas: HTMLElement,
    things: HTMLElement[],
    wantedTop: number,
): void {
    const gap = 10;
    const boxes = things.map(getBoxOf);
    const rows: { top: number; height: number }[] = [{ top: 0, height: 0 }];
    let left = gap;
    const places = boxes.map(({ width, height }) => {
        let row = rows[rows.length - 1];
        if (left > gap && left + width > canvas.clientWidth - gap) {
            row = { top: row.top + row.height + gap, height: 0 };
            rows.push(row);
            left = gap;
        }
        const place = { x: left, y: row.top };
        left += width + gap;
        row.height = Math.max(row.height, height);
        return place;
    });
    const last = rows[rows.length - 1];
    const total = last.top + last.height;
    const room = canvas.clientHeight - 2 * gap;
    const top = Math.max(gap, Math.min(wantedTop, room + gap - total));
    // When the page is too low for them all, the rows overlap, but every one of them is on the page.
    const squeeze =
        total > room && last.top > 0
            ? Math.max(0, room - last.height) / last.top
            : 1;
    things.forEach((thing, i) =>
        setPlace(thing, { x: places[i].x, y: top + places[i].y * squeeze }),
    );
}

// How far the drawers of the page are scrolled, for when the page is loaded again with the author still on it.
type RememberedScroll = { pageId: string; byDrawer: Record<string, number> };
const topWindow = (): { bloomDrawerScroll?: RememberedScroll } =>
    (window.top ?? window) as never;

const getPageId = (drawer: HTMLElement) =>
    drawer.closest(".bloom-page")?.id ?? "";

function readRememberedScroll(drawer: HTMLElement): number {
    const remembered = topWindow().bloomDrawerScroll;
    return remembered?.pageId === getPageId(drawer)
        ? (remembered.byDrawer[drawer.getAttribute(kDrawerIdAttribute)!] ?? 0)
        : 0;
}

function rememberScroll(drawer: HTMLElement, scroll: number): void {
    const pageId = getPageId(drawer);
    let remembered = topWindow().bloomDrawerScroll;
    if (remembered?.pageId !== pageId) remembered = { pageId, byDrawer: {} };
    remembered.byDrawer[drawer.getAttribute(kDrawerIdAttribute)!] = scroll;
    topWindow().bloomDrawerScroll = remembered;
}
