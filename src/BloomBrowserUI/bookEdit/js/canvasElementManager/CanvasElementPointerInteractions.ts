import { Bubble, Comical } from "comicaljs";
import { Point, PointScaling } from "../point";
import { renderCanvasElementContextControls } from "./CanvasElementContextControls";
import { handlePlayClick } from "../bloomVideo";
import {
    kBackgroundImageClass,
    kBloomCanvasSelector,
    kCanvasElementSelector,
    kComicalGeneratedClass,
} from "../../toolbox/canvas/canvasElementConstants";
import { getCanvasElementsInZOrder } from "./CanvasElementZOrder";
import { CanvasGuideProvider } from "./CanvasGuideProvider";
import { CanvasSnapProvider } from "./CanvasSnapProvider";
import { convertPointFromViewportToElementFrame } from "./CanvasElementGeometry";
import {
    findEditableUnderPointerInRotatedElement,
    getCanvasElementRotation,
} from "./canvasElementRotation";
import { inPlayMode } from "./CanvasElementPositioning";
import { dragToResize } from "bloom-table";
import { tablesMayBeRestructured } from "../tableFeature";
import { kInlineImageClass } from "../inlineImageConstants";

export interface ICanvasElementPointerInteractionsHost {
    getActiveElement: () => HTMLElement | undefined;
    setActiveElement: (element: HTMLElement | undefined) => void;

    getCanvasElementWeAreTextEditing: () => HTMLElement | undefined;
    setCanvasElementWeAreTextEditing: (
        element: HTMLElement | undefined,
    ) => void;

    duplicateCanvasElementBox: (
        canvasElement: HTMLElement,
        sameLocation?: boolean,
    ) => HTMLElement | undefined;

    adjustCanvasElementLocation: (
        canvasElement: HTMLElement,
        container: HTMLElement,
        newPosition: Point,
    ) => void;

    startMoving: () => void;
    stopMoving: () => void;
    checkOverflowAfterMove: (canvasElement: HTMLElement) => void;
    repositionToolbar: () => void;

    setLastMoveContainer: (container: HTMLElement) => void;

    resetCropBasis: () => void;
}

// Which canvas element the user pressed: the one that the user sees on top at the point,
// given both in the coordinates of the bloom-canvas, (x, y), and in the viewport's,
// (clientX, clientY).
//
// That is not simply the one with the highest comicaljs level. comicaljs draws every
// bubble's outline on one canvas, and the stylesheets put that canvas between two layers of
// canvas elements: text and video paint above it, and pictures and every rotated canvas
// element paint below it. So a bubble's outline covers a picture at any level, a text box's
// words show through the outline of a bubble at any level, and where a child bubble's
// outline reaches past its text box, its parent's words show there.
//
// So we ask the browser what is under the point, front to back. Where that reaches
// comicaljs's canvas, the press is on the bubble that comicaljs draws in front there, if any
// (a picture's or a Just Text box's bubble draws nothing); otherwise it goes on to what lies
// under the canvas. Nothing behind the bloom-canvas itself belongs to it. The browser leaves
// out of the list, as comicaljs does, anything that takes no pointer events.
export function getCanvasElementHit(
    bloomCanvas: HTMLElement,
    x: number,
    y: number,
    clientX: number,
    clientY: number,
): Bubble | undefined {
    // A table cell can hold a bloom-canvas of its own, so an element under the point belongs to
    // the canvas element of this bloom-canvas that contains it, not to the nearest one.
    const canvasElements = getCanvasElementsInZOrder(bloomCanvas);
    for (const element of document.elementsFromPoint(clientX, clientY)) {
        if (element === bloomCanvas) {
            break;
        }
        if (
            element.parentElement === bloomCanvas &&
            element.classList.contains(kComicalGeneratedClass)
        ) {
            const drawnBubble = Comical.getDrawnBubbleHit(bloomCanvas, x, y);
            if (drawnBubble) {
                return drawnBubble;
            }
            continue;
        }
        const canvasElement = canvasElements.find((candidate) =>
            candidate.contains(element),
        );
        if (canvasElement) {
            return new Bubble(canvasElement);
        }
    }
    return undefined;
}

// Whether a click on the bloom-canvas, at the same point in the same two coordinate systems as
// getCanvasElementHit takes, lands on nothing: no canvas element, and none of the other things
// that comicaljs draws, such as a tail or a tail's handle, which belong to no canvas element
// of their own.
export function isClickOnBackground(
    bloomCanvas: HTMLElement,
    x: number,
    y: number,
    clientX: number,
    clientY: number,
): boolean {
    return (
        !Comical.somethingHit(bloomCanvas, x, y) &&
        !getCanvasElementHit(bloomCanvas, x, y, clientX, clientY)
    );
}

export class CanvasElementPointerInteractions {
    private host: ICanvasElementPointerInteractionsHost;
    private guideProvider: CanvasGuideProvider;
    private snapProvider: CanvasSnapProvider;

    private bubbleToDrag: Bubble | undefined;
    private bubbleDragGrabOffset: { x: number; y: number } = { x: 0, y: 0 };

    private activeElementAtMouseDown: HTMLElement | undefined;
    // Whether a listener that runs before ours had already claimed the press (prevented its
    // default) when it reached us. bloom-table does that, from its document-level mousedown
    // handler, when it gives a press to a cell other than the one whose text was pressed: a
    // single press inside a table nested in a cell goes to the outer cell. The mouse up must
    // then leave the focus where the table put it.
    private mouseDownClaimedEarlier = false;
    private mouseIsDown = false;
    private clientXAtMouseDown: number;
    private clientYAtMouseDown: number;
    private mouseDownContainer: HTMLElement;
    private gotAMoveWhileMouseDown = false;

    // The element showTableResizeCursor last gave a resize cursor, so that it clears that
    // cursor and no other: other elements under the mouse keep inline cursors of their own.
    private tableResizeCursorElement: HTMLElement | undefined;

    private animationFrame: number;

    public constructor(
        host: ICanvasElementPointerInteractionsHost,
        snapProvider: CanvasSnapProvider,
        guideProvider: CanvasGuideProvider,
    ) {
        this.host = host;
        this.snapProvider = snapProvider;
        this.guideProvider = guideProvider;
    }

    // Setup event handlers that allow the canvas element to be moved around.
    public setMouseDragHandlers(bloomCanvas: HTMLElement): void {
        // An earlier version of this code set onmousedown to this.onMouseDown, etc.
        // We need to use addEventListener so we can capture.
        // It's unlikely, but I can't rule it out, that a deliberate side effect
        // was to remove some other onmousedown handler. Just in case, clear the fields.
        // I don't think setting these has any effect on handlers done with addEventListener,
        // but just in case, I'm doing this first.
        bloomCanvas.onmousedown = null;
        bloomCanvas.onmousemove = null;
        bloomCanvas.onmouseup = null;

        // We use mousemove effects instead of drag due to concerns that drag effects would make the entire bloom-canvas appear to drag.
        // Instead, with mousemove, we can make only the specific canvas element move around
        // Grabbing these (particularly the move event) in the capture phase allows us to suppress
        // effects of ctrl and alt clicks on the text.
        bloomCanvas.addEventListener("mousedown", this.onMouseDown, {
            capture: true,
        });

        // I would prefer to add this to document in onMouseDown, but not yet satisfied that all
        // the things it does while hovering are no longer needed.
        bloomCanvas.addEventListener("mousemove", this.onMouseMove, {
            capture: true,
        });

        // mouse up handler is added to document in onMouseDown

        bloomCanvas.onkeypress = (event: Event) => {
            // If the user is typing in a canvas element, make sure automatic shrinking is off.
            // Automatic shrinking while typing might be useful when originally authoring a comic,
            // but it's a nuisance when translating one, as the canvas element is initially empty
            // and shrinks to one line, messing up the whole layout.
            if (!event.target || !(event.target as Element).closest) return;
            const topBox = (event.target as Element).closest(
                kCanvasElementSelector,
            ) as HTMLElement;
            if (!topBox) return;
            topBox.classList.remove("bloom-allowAutoShrink");
        };
    }

    // Where inside the canvas element the user took hold of it. The move code subtracts this
    // from the pointer position to get the element's new left and top, which place its border
    // box, so it must be measured from the outer corner of that box: measured from inside the
    // element's border and padding, it would carry an element with padding (a navigation button)
    // that much further than the pointer.
    //
    // For an element the user has rotated, getBoundingClientRect reports the box around the
    // rotated element instead, which would make the element jump as soon as the drag began. In
    // that case we rebuild the same measurement from offsetLeft/offsetTop, which describe the
    // element's own box whatever its angle. For an element that is not rotated the two agree,
    // so nothing changes for the ordinary case.
    private getGrabOffsetPoint(
        pointRelativeToViewport: Point,
        canvasElement: HTMLElement,
    ): Point {
        if (getCanvasElementRotation(canvasElement) === 0) {
            const bounds = canvasElement.getBoundingClientRect();
            return pointRelativeToViewport.subtract(
                new Point(
                    bounds.left,
                    bounds.top,
                    PointScaling.Scaled,
                    "BoundingClientRect (Relative to viewport)",
                ),
            );
        }
        const bloomCanvas = canvasElement.parentElement?.closest(
            kBloomCanvasSelector,
        ) as HTMLElement;
        const pointInCanvas = convertPointFromViewportToElementFrame(
            pointRelativeToViewport,
            bloomCanvas,
        );
        return new Point(
            pointInCanvas.getUnscaledX() - canvasElement.offsetLeft,
            pointInCanvas.getUnscaledY() - canvasElement.offsetTop,
            PointScaling.Unscaled,
            "Grab offset within a rotated canvas element",
        );
    }

    // Put the caret at the point (x, y) in viewport coordinates and focus the text there.
    //
    // Pass editableUnderCanvas when the text is inside a rotated canvas element, where the
    // comicaljs canvas lies over it. The caret lookup is a hit test like any other, so while it
    // runs the canvases of that bloom-canvas take no pointer events and the lookup reaches the
    // text. If the lookup still lands outside that editable, the caret goes at the end of it,
    // so that the click at least starts editing the text the user clicked on.
    private moveInsertionPointAndFocusTo = (
        x: number,
        y: number,
        editableUnderCanvas?: HTMLElement,
    ): Range | undefined => {
        type DocumentWithCaret = Document & {
            caretPositionFromPoint?: (
                x: number,
                y: number,
            ) => CaretPosition | null;
            caretRangeFromPoint?: (x: number, y: number) => Range | null;
        };
        const doc = document as DocumentWithCaret;
        const coveringCanvases = editableUnderCanvas
            ? (Array.from(
                  editableUnderCanvas
                      .closest(kBloomCanvasSelector)
                      ?.getElementsByTagName("canvas") ?? [],
              ) as HTMLElement[])
            : [];
        const oldPointerEvents = coveringCanvases.map(
            (canvas) => canvas.style.pointerEvents,
        );
        coveringCanvases.forEach((canvas) => {
            canvas.style.pointerEvents = "none";
        });
        let rangeOrCaret: Range | CaretPosition | null;
        try {
            rangeOrCaret = doc.caretPositionFromPoint
                ? doc.caretPositionFromPoint(x, y)
                : doc.caretRangeFromPoint
                  ? doc.caretRangeFromPoint(x, y)
                  : null;
        } finally {
            coveringCanvases.forEach((canvas, index) => {
                canvas.style.pointerEvents = oldPointerEvents[index];
            });
        }

        if (
            editableUnderCanvas &&
            !(
                rangeOrCaret &&
                editableUnderCanvas.contains(
                    "endContainer" in rangeOrCaret
                        ? rangeOrCaret.endContainer
                        : rangeOrCaret.offsetNode,
                )
            )
        ) {
            const endOfText = document.createRange();
            endOfText.selectNodeContents(editableUnderCanvas);
            endOfText.collapse(false);
            rangeOrCaret = endOfText;
        }

        if (!rangeOrCaret) {
            return undefined;
        }

        // We really do need to handle both possibilities, and here is why: a new version of
        // WebView2 had indeed been auto-installed. Chromium added the standard
        // caretPositionFromPoint (which answers a CaretPosition) in version 128; before that only
        // its own caretRangeFromPoint (which answers a Range) existed. Since we prefer the
        // standard one above, WebView2 128 and later take that branch and give us CaretPositions,
        // while everything back to our minimum of 112 (WebView2Browser.kMinimumWebView2Version)
        // falls through to the older call and gives us Ranges. So both branches below are live
        // across the versions we support, and neither can be deleted while 112 is the minimum.
        let range: Range;
        if ("endContainer" in rangeOrCaret) {
            range = rangeOrCaret;
        } else {
            // Probably a CaretPosition. We need a Range to use with addRange.
            range = document.createRange();
            range.setStart(rangeOrCaret.offsetNode, rangeOrCaret.offset);
            range.setEnd(rangeOrCaret.offsetNode, rangeOrCaret.offset);
        }

        if (range && range.collapse && range?.endContainer?.parentElement) {
            range.collapse(false); // probably not needed?
            (editableUnderCanvas ?? range.endContainer.parentElement).focus();
            const setSelection = () => {
                const selection = window.getSelection();
                selection?.removeAllRanges();
                selection?.addRange(range);
            };
            // I have _no_ idea why it is necessary to do this twice, but if we don't, the selection
            // ends up at a more-or-less random position (often something that was recently selected).
            setSelection();
            setSelection();
        }
        return range as Range;
    };

    /**
     * Whether a press landed in a table whose own right-click menu owns it.
     *
     * event.target cannot answer this: the Comical canvas covers the table, so a
     * press on a cell reports the canvas as its target. Two ways to be in a table:
     * this bloom-canvas is the picture inside a cell, or the canvas element under
     * the pointer is the one a table sits in.
     */
    private isPressInsideTable(
        bloomCanvas: HTMLElement,
        bubble: Bubble | undefined,
    ): boolean {
        // A press on the picture of a picture cell. The table's Cell menu owns that press,
        // except in a book whose tables are frozen: there the library opens no Cell menu (see
        // installHostHooks in tableEditing.ts), so the press should reach the ordinary canvas
        // element handling below and open the picture's own menu, which is what the same
        // picture outside a table gets.
        if (bloomCanvas.closest(".bloom-cell"))
            return tablesMayBeRestructured();
        return (
            !!bubble &&
            bubble.content.getElementsByClassName("bloom-table").length > 0
        );
    }

    /**
     * The canvas element that holds the table under the mouse, if any. The event's target is
     * whatever is painted over the table (the Comical canvas), so this looks at the point. A
     * nested table lies in a cell of the outer one, so this finds the outer table's canvas
     * element too; so does a cell's picture, whose own canvas element lies inside the table.
     */
    private canvasElementHoldingTableAt(
        event: MouseEvent,
    ): HTMLElement | undefined {
        const cell = (event.target as Element).ownerDocument
            .elementsFromPoint(event.clientX, event.clientY)
            .find((element) => element.classList.contains("bloom-cell"));
        return cell?.closest<HTMLElement>(kCanvasElementSelector) ?? undefined;
    }

    // MUST be defined this way, rather than as a member function, so that it can
    // be passed directly to addEventListener and still get the correct 'this'.
    public onMouseDown = (event: MouseEvent) => {
        this.activeElementAtMouseDown = this.host.getActiveElement();
        this.mouseDownClaimedEarlier = event.defaultPrevented;
        const bloomCanvas = event.currentTarget as HTMLElement;
        // Let standard clicks on the bloom editable or other UI elements only be processed by that element
        if (this.isMouseEventAlreadyHandled(event)) {
            return;
        }
        // A press on a text box's scroll bar is left to niceScroll, to scroll the text; it never
        // drags the canvas element. It does select the canvas element the scroll bar is in, so
        // that it is clear which one is being worked on.
        const scrollBar = this.scrollBarPressedBy(event);
        if (scrollBar) {
            const scrolled = scrollBar.closest<HTMLElement>(
                kCanvasElementSelector,
            );
            if (scrolled && scrolled !== this.host.getActiveElement()) {
                this.host.setActiveElement(scrolled);
            }
            return;
        }
        // A press on a row or column boundary of a table resizes that row or column,
        // which has to win over dragging the canvas element the table sits in. The
        // table cannot claim the press for itself: we listen in the capture phase, and
        // the Comical canvas covers the table anyway, so the press never reaches it.
        // So we hand it over, and the table's own document-level handlers take the drag
        // from here.
        // Resizing stays allowed even when tables are frozen (see tableFeature.ts): a
        // user who has a table may still fit it to its content.
        // Only the main button starts a resize: a right-click near a boundary is
        // asking for a menu, and taking the press away from it would show none.
        if (event.button === 0 && dragToResize.beginResizeAtPoint(event)) {
            event.preventDefault();
            event.stopPropagation();
            // A line of the table belongs to the canvas element that holds the table, so
            // pressing one makes that canvas element the active one, as a press in a text cell
            // does. After a press on a picture in a cell, which makes the picture's own canvas
            // element active, this is how the table gets its handles and toolbar back.
            const tableElement = this.canvasElementHoldingTableAt(event);
            if (tableElement && tableElement !== this.host.getActiveElement()) {
                this.host.setActiveElement(tableElement);
            }
            return;
        }

        // A press on the picture in a picture cell belongs to the bloom-canvas that picture is
        // in, which has this same handler: it makes the picture the active canvas element, so
        // the toolbar below the cell offers Choose image and the rest. Both listen in the
        // capture phase and the outer one runs first; left to itself it would start dragging
        // the canvas element the table sits in, and stop the press before the inner one sees it.
        const pressedCanvas = (event.target as HTMLElement).closest?.(
            kBloomCanvasSelector,
        );
        if (
            pressedCanvas &&
            pressedCanvas !== bloomCanvas &&
            bloomCanvas.contains(pressedCanvas)
        )
            return;

        this.gotAMoveWhileMouseDown = false;

        const coordinates = this.getPointRelativeToCanvas(event, bloomCanvas);
        if (!coordinates) {
            return;
        }

        const bubble = getCanvasElementHit(
            bloomCanvas,
            coordinates.getUnscaledX(),
            coordinates.getUnscaledY(),
            event.clientX,
            event.clientY,
        );
        if (
            event.button === 2 &&
            this.isPressInsideTable(bloomCanvas, bubble)
        ) {
            // The table puts up its own Cell menu, from the contextmenu event that
            // follows this press, so leave the press alone: claiming it here would
            // show this canvas element's menu (Duplicate, Delete) over a cell.
            return;
        }

        if (bubble && event.button === 2) {
            // Right mouse button
            if (bubble.content !== this.host.getActiveElement()) {
                this.host.setActiveElement(bubble.content);
            }
            event.preventDefault();
            event.stopPropagation();
            // re-render the toolbox with its menu open at the desired location
            renderCanvasElementContextControls(bubble.content, true, {
                left: event.clientX,
                top: event.clientY,
            });
            return;
        }

        if (
            Comical.isDraggableNear(
                bloomCanvas,
                coordinates.getUnscaledX(),
                coordinates.getUnscaledY(),
            )
        ) {
            // If we're starting to drag something, typically a tail handle, in Comical,
            // don't do any other mouse activity. But where the toolbar goes depends on where the
            // tail is, so place it again once the drag is over. Comical saves the tail on each
            // mouse move, so by then its position is current.
            document.addEventListener(
                "mouseup",
                () => this.host.repositionToolbar(),
                { once: true, capture: true },
            );
            return;
        }

        const startDraggingBubble = (bubbleToStart: Bubble) => {
            // Note: at this point we do NOT want to focus it. Only if we decide in mouse up that we want to text-edit it.
            this.host.setActiveElement(bubbleToStart.content);
            // But the focus must not stay in a text box outside it, such as the page's own text
            // (setActiveElement only takes it out of another canvas element): keys meant for the
            // selected element, like Backspace to delete it, would go into that text instead.
            // Its selection goes too: the markup pass that runs 500ms after typing puts the caret
            // back wherever the selection is, and doing that focuses the box again.
            const focused = document.activeElement as HTMLElement | null;
            if (
                focused?.isContentEditable &&
                !bubbleToStart.content.contains(focused)
            ) {
                focused.blur();
                window.getSelection()?.removeAllRanges();
            }

            this.mouseIsDown = true;
            this.clientXAtMouseDown = event.clientX;
            this.clientYAtMouseDown = event.clientY;
            this.mouseDownContainer = bloomCanvas;
            // Listen on document (capture phase) so we still detect mouseup if the drag
            // ends outside the bloom-canvas element.
            document.addEventListener("mouseup", this.onBubbleDragMouseUp, {
                capture: true,
            });

            // Possible move action started
            this.bubbleToDrag = bubbleToStart;
            // in case this is somehow left from earlier, we want a fresh start for the new move.
            this.animationFrame = 0;

            this.guideProvider.startDrag(
                "move",
                Array.from(
                    document.querySelectorAll(kCanvasElementSelector),
                ) as HTMLElement[],
            );

            const pointRelativeToViewport = new Point(
                event.clientX,
                event.clientY,
                PointScaling.Scaled,
                "MouseEvent Client (Relative to viewport)",
            );
            const relativePoint = this.getGrabOffsetPoint(
                pointRelativeToViewport,
                bubbleToStart.content,
            );
            this.bubbleDragGrabOffset = {
                x: relativePoint.getUnscaledX(),
                y: relativePoint.getUnscaledY(),
            };
        };

        if (bubble) {
            if (event.altKey) {
                event.preventDefault();
                event.stopPropagation();
                if (Comical.findRelatives(bubble).length === 0) {
                    this.host.setActiveElement(bubble.content);
                    const newCanvasElement =
                        this.host.duplicateCanvasElementBox(
                            bubble.content,
                            true,
                        );
                    if (!newCanvasElement) return;
                    startDraggingBubble(new Bubble(newCanvasElement));
                    return;
                }
            }

            const canvasElementWeAreEditing =
                this.host.getCanvasElementWeAreTextEditing();
            const clickOnCanvasElementWeAreEditing =
                canvasElementWeAreEditing ===
                    (event.target as HTMLElement)?.closest(
                        kCanvasElementSelector,
                    ) && canvasElementWeAreEditing;
            if (
                event.altKey ||
                event.ctrlKey ||
                !clickOnCanvasElementWeAreEditing
            ) {
                event.preventDefault();
                event.stopPropagation();
            }
            if (bubble.content.classList.contains(kBackgroundImageClass)) {
                this.host.setActiveElement(bubble.content);
                return;
            }
            startDraggingBubble(bubble);
        }
    };

    // MUST be defined this way, rather than as a member function, so that it can
    // be passed directly to addEventListener and still get the correct 'this'.
    public onMouseMove = (event: MouseEvent) => {
        if (inPlayMode(event.currentTarget as HTMLElement)) {
            return;
        }
        if (event.buttons === 0 && this.mouseIsDown) {
            this.onBubbleDragMouseUp(event);
            return;
        }
        if (!this.bubbleToDrag) {
            this.showTableResizeCursor(event);
            return;
        }
        const deltaX = event.clientX - this.clientXAtMouseDown;
        const deltaY = event.clientY - this.clientYAtMouseDown;
        if (
            event.buttons === 1 &&
            !this.gotAMoveWhileMouseDown &&
            Math.sqrt(deltaX * deltaX + deltaY * deltaY) > 3
        ) {
            this.gotAMoveWhileMouseDown = true;
            this.host.startMoving();
        }
        if (!this.gotAMoveWhileMouseDown) {
            return;
        }

        const container = event.currentTarget as HTMLElement;
        this.handleMouseMoveDragCanvasElement(event, container);
    };

    // Show the row or column resize cursor over a table's boundaries. The table
    // does this for itself when it gets the mouse moves, but the Comical canvas is
    // painted over it, so here the moves arrive with the canvas as their target.
    private showTableResizeCursor(event: MouseEvent) {
        const target = event.target as HTMLElement;
        if (!target?.style) {
            return;
        }
        // No resize cursor where the press would not start a resize; see onMouseDown.
        // That includes a control frame handle lying over a table's outer edge: a press
        // there drags the handle, so the handle keeps its own cursor. It also includes a
        // cell's scroll bar, which lies along the cell's right edge: a press there scrolls.
        const edge =
            !this.isMouseEventAlreadyHandled(event) &&
            !this.scrollBarPressedBy(event)
                ? dragToResize.resizeEdgeAtPoint(event)
                : undefined;
        if (this.tableResizeCursorElement) {
            this.tableResizeCursorElement.style.cursor = "";
            this.tableResizeCursorElement = undefined;
        }
        if (edge) {
            target.style.cursor = edge === "row" ? "ns-resize" : "ew-resize";
            this.tableResizeCursorElement = target;
        }
    }

    private handleMouseMoveDragCanvasElement(
        event: MouseEvent,
        container: HTMLElement,
    ) {
        if (event.buttons === 0) {
            this.onBubbleDragMouseUp(event);
            return;
        }
        const activeElement = this.host.getActiveElement();
        if (activeElement) {
            const r = activeElement.getBoundingClientRect();
            const bloomCanvas =
                activeElement.parentElement?.closest(kBloomCanvasSelector);
            if (bloomCanvas) {
                const canvas = this.getFirstCanvasForContainer(bloomCanvas);
                if (canvas)
                    canvas.classList.toggle(
                        "moving",
                        event.clientX > r.left &&
                            event.clientX < r.right &&
                            event.clientY > r.top &&
                            event.clientY < r.bottom,
                    );
            }
        }
        this.host.setLastMoveContainer(container);
        container.style.cursor = "move";

        event.preventDefault();
        event.stopPropagation();
        if (this.animationFrame) {
            return;
        }
        this.animationFrame = requestAnimationFrame(() => {
            if (!this.bubbleToDrag) {
                this.animationFrame = 0;
                return;
            }

            const pointRelativeToViewport = new Point(
                event.clientX,
                event.clientY,
                PointScaling.Scaled,
                "MouseEvent Client (Relative to viewport)",
            );
            const bloomCanvas =
                this.bubbleToDrag.content.parentElement?.closest(
                    kBloomCanvasSelector,
                ) as HTMLElement;
            const relativePoint = convertPointFromViewportToElementFrame(
                pointRelativeToViewport,
                bloomCanvas,
            );

            let newPosition = new Point(
                relativePoint.getUnscaledX() - this.bubbleDragGrabOffset.x,
                relativePoint.getUnscaledY() - this.bubbleDragGrabOffset.y,
                PointScaling.Unscaled,
                "Created by handleMouseMoveDragCanvasElement()",
            );

            const p = this.snapProvider.getPosition(
                event,
                newPosition.getUnscaledX(),
                newPosition.getUnscaledY(),
            );
            newPosition = new Point(
                p.x,
                p.y,
                PointScaling.Unscaled,
                "Created by handleMouseMoveDragCanvasElement()",
            );

            this.host.adjustCanvasElementLocation(
                this.bubbleToDrag.content,
                container,
                newPosition,
            );

            this.guideProvider.duringDrag(this.bubbleToDrag.content);
            this.host.resetCropBasis();
            this.animationFrame = 0;
        });
    }

    private onBubbleDragMouseUp = (event: MouseEvent) => {
        this.mouseIsDown = false;
        this.snapProvider.endDrag();
        this.guideProvider.endDrag();
        document.removeEventListener("mouseup", this.onBubbleDragMouseUp, {
            capture: true,
        });
        if (this.mouseDownContainer && inPlayMode(this.mouseDownContainer)) {
            return;
        }
        this.host.stopMoving();
        if (
            !this.gotAMoveWhileMouseDown &&
            (event.target as HTMLElement).closest(".bloom-videoPlayIcon")
        ) {
            handlePlayClick(event, true);
            return;
        }
        if (this.bubbleToDrag) {
            event.preventDefault();
            event.stopPropagation();
        }

        const pressedElement = this.bubbleToDrag?.content;
        this.bubbleToDrag = undefined;
        this.mouseDownContainer?.classList.remove("grabbing");
        if (pressedElement && this.gotAMoveWhileMouseDown) {
            this.host.checkOverflowAfterMove(pressedElement);
        }
        let editable = (event.target as HTMLElement)?.closest(
            ".bloom-editable",
        ) as HTMLElement | null | undefined;
        // Inside a rotated element the comicaljs canvas is the target, not the text; see
        // findEditableUnderPointerInRotatedElement. The browser has not placed the caret
        // either, because onMouseDown prevented the default of a press it did not see
        // landing on the text, so we place it ourselves.
        let editableIsUnderCanvas = false;
        if (!editable && pressedElement && !this.gotAMoveWhileMouseDown) {
            editable = findEditableUnderPointerInRotatedElement(
                pressedElement.ownerDocument.elementsFromPoint(
                    event.clientX,
                    event.clientY,
                ),
                pressedElement,
            );
            editableIsUnderCanvas = !!editable;
        }
        if (
            editable &&
            editable.closest(kCanvasElementSelector) ===
                this.host.getCanvasElementWeAreTextEditing()
        ) {
            if (editableIsUnderCanvas) {
                this.moveInsertionPointAndFocusTo(
                    event.clientX,
                    event.clientY,
                    editable,
                );
            }
            return;
        }
        if (
            !this.gotAMoveWhileMouseDown &&
            editable &&
            !this.mouseDownClaimedEarlier &&
            this.activeElementAtMouseDown === this.host.getActiveElement()
        ) {
            const canvasElement = editable.closest(
                kCanvasElementSelector,
            ) as HTMLElement;
            this.host.setCanvasElementWeAreTextEditing(canvasElement);
            canvasElement?.classList.add("bloom-focusedCanvasElement");
            this.moveInsertionPointAndFocusTo(
                event.clientX,
                event.clientY,
                editableIsUnderCanvas ? editable : undefined,
            );
        } else {
            event.preventDefault();
            event.stopPropagation();
        }
    };

    // The scroll bar of a text box that a press with this event, other than a right-click, would
    // land on, if any. niceScroll puts a canvas element's scroll bar beside its translationGroup,
    // where it is drawn on top (editMode.less).
    private scrollBarPressedBy(ev: MouseEvent): Element | undefined {
        if (ev.button === 2) {
            return undefined;
        }
        return (
            (ev.target as Element).closest?.(".nicescroll-rails") ?? undefined
        );
    }

    private isMouseEventAlreadyHandled(ev: MouseEvent): boolean {
        if (ev.detail === 2) {
            return true;
        }
        const targetElement = ev.target instanceof Element ? ev.target : null;
        if (!targetElement) {
            return false;
        }
        if (inPlayMode(targetElement)) {
            return true;
        }
        if (targetElement.classList.contains("changeImageButton")) {
            return true;
        }
        if (targetElement.classList.contains("bloom-dragHandle")) {
            return true;
        }
        if (
            targetElement.closest("#animationEnd") ||
            targetElement.closest("#animationStart")
        ) {
            return true;
        }
        if (targetElement.classList.contains("ui-resizable-handle")) {
            return true;
        }
        if (targetElement.closest(".bloom-passive-element")) {
            return true;
        }
        if (targetElement.closest("#canvas-element-control-frame")) {
            return true;
        }
        if (targetElement.closest("[data-target-of]")) {
            return true;
        }
        if (
            targetElement.closest(".bloom-videoReplayIcon") ||
            targetElement.closest(".bloom-videoPauseIcon")
        ) {
            return true;
        }
        // A picture in a table cell's text is dragged along the text by inlineImageInteractions,
        // so a press on it must not also start dragging the canvas element that holds the table.
        if (targetElement.closest("." + kInlineImageClass)) {
            return true;
        }
        if (ev.ctrlKey || ev.altKey) {
            return false;
        }
        const editable = targetElement.closest(".bloom-editable");
        const editingCanvasElement =
            this.host.getCanvasElementWeAreTextEditing();
        if (
            editable &&
            editingCanvasElement &&
            editingCanvasElement.contains(editable) &&
            ev.button !== 2
        ) {
            return true;
        }
        if (targetElement.closest(".MuiDialog-container")) {
            return true;
        }
        return false;
    }

    private getPointRelativeToCanvas(
        event: MouseEvent,
        container: Element,
    ): Point | undefined {
        const canvas = this.getFirstCanvasForContainer(container);
        if (!canvas) {
            return undefined;
        }

        const pointRelativeToViewport = new Point(
            event.clientX,
            event.clientY,
            PointScaling.Scaled,
            "MouseEvent Client (Relative to viewport)",
        );

        return convertPointFromViewportToElementFrame(
            pointRelativeToViewport,
            canvas,
        );
    }

    private getFirstCanvasForContainer(
        container: Element,
    ): HTMLCanvasElement | undefined {
        const collection = container.getElementsByTagName("canvas");
        if (!collection || collection.length <= 0) {
            return undefined;
        }

        return collection.item(0) as HTMLCanvasElement;
    }
}
