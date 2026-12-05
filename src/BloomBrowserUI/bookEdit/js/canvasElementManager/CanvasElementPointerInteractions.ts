import { Bubble, Comical } from "comicaljs";
import { Point, PointScaling } from "../point";
import { renderCanvasElementContextControls } from "./CanvasElementContextControls";
import { handlePlayClick } from "../bloomVideo";
import {
    kBackgroundImageClass,
    kBloomCanvasSelector,
    kCanvasElementClass,
    kCanvasElementSelector,
} from "../../toolbox/canvas/canvasElementConstants";
import { CanvasGuideProvider } from "./CanvasGuideProvider";
import { CanvasSnapProvider } from "./CanvasSnapProvider";
import {
    convertPointFromViewportToElementFrame,
    getLeftAndTopBorderWidths,
    getLeftAndTopPaddings,
} from "./CanvasElementGeometry";
import {
    findEditableUnderPointerInRotatedElement,
    getCanvasElementRotation,
    isPointInsideRotatedCanvasElement,
    kRotatedClass,
} from "./canvasElementRotation";
import { inPlayMode } from "./CanvasElementPositioning";
import { dragToResize } from "bloom-table";
import { tablesMayBeRestructured } from "../tableFeature";

export interface ICanvasElementPointerInteractionsHost {
    getActiveElement: () => HTMLElement | undefined;
    setActiveElement: (element: HTMLElement | undefined) => void;

    getCanvasElementWeAreTextEditing: () => HTMLElement | undefined;
    setCanvasElementWeAreTextEditing: (
        element: HTMLElement | undefined,
    ) => void;

    isPictureCanvasElement: (canvasElement: HTMLElement) => boolean;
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

    setLastMoveContainer: (container: HTMLElement) => void;

    resetCropBasis: () => void;
}

// Whether canvas element `element` paints in front of canvas element `other`, where they
// overlap. Level is comicaljs's stacking order, and the higher one is in front. A parent bubble
// and its children share a level, and then the one later in the DOM is in front.
function isInFrontOf(element: HTMLElement, other: HTMLElement): boolean {
    const level = Bubble.getBubbleSpec(element).level ?? 0;
    const otherLevel = Bubble.getBubbleSpec(other).level ?? 0;
    if (level !== otherLevel) {
        return level > otherLevel;
    }
    return (
        (other.compareDocumentPosition(element) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
        0
    );
}

// Whether a press can land on the canvas element at all. These are the two things comicaljs's
// own hit search filters on: an invisible element is not there, and one that takes no pointer
// events cannot be clicked.
function canBePressed(element: HTMLElement): boolean {
    const styles = window.getComputedStyle(element);
    return styles.display !== "none" && styles.pointerEvents !== "none";
}

// comicaljs ranks the bubbles that a point hits by level alone. The bubbles of a family (a
// parent bubble and its children) share one level, so where two of them overlap it reports
// whichever comes first in its list, usually the parent, though the one later in the DOM paints
// in front. Given comicaljs's hit, this returns the family member that the press is on.
//
// A member's outline reaches past its text box, and every text box paints over comicaljs's
// drawing, so where a child's outline lies over its parent's text box, the parent's words show.
// So a member whose text box holds the point wins over one whose outline alone holds it, and
// between two of the same kind, the one in front wins. Like comicaljs's search, this leaves out
// rotated members, which getRotatedCanvasElementHit deals with, and members that cannot be
// pressed.
function getFrontFamilyMemberHit(hit: Bubble, x: number, y: number): Bubble {
    // isHitByPoint is typed to take a paper.js Point, but paper.js reads any object that has
    // x and y as a point, and Bloom has no paper.js of its own to make one with.
    const point = { x, y } as Parameters<Bubble["isHitByPoint"]>[0];
    let front = hit;
    let frontIsOnTextBox = hit.isContentHitByPoint(point);
    for (const relative of Comical.findRelatives(hit)) {
        if (
            relative.content.classList.contains(kRotatedClass) ||
            !canBePressed(relative.content)
        ) {
            continue;
        }
        const isOnTextBox = relative.isContentHitByPoint(point);
        if (!isOnTextBox && !relative.isHitByPoint(point)) {
            continue;
        }
        const beatsFront =
            (isOnTextBox && !frontIsOnTextBox) ||
            (isOnTextBox === frontIsOnTextBox &&
                isInFrontOf(relative.content, front.content));
        if (beatsFront) {
            front = relative;
            frontIsOnTextBox = isOnTextBox;
        }
    }
    return front;
}

export class CanvasElementPointerInteractions {
    private host: ICanvasElementPointerInteractionsHost;
    private guideProvider: CanvasGuideProvider;
    private snapProvider: CanvasSnapProvider;

    private bubbleToDrag: Bubble | undefined;
    private bubbleDragGrabOffset: { x: number; y: number } = { x: 0, y: 0 };

    private activeElementAtMouseDown: HTMLElement | undefined;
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

    // Which canvas element the user clicked on, given a point in the coordinates of the
    // bloom-canvas.
    //
    // comicaljs tests each element against its un-rotated offset box, so it reports a miss
    // for a point that is really inside an element the user has rotated, and a hit for a point
    // in the part of the box the element has rotated away from. We therefore test the rotated
    // elements here and leave the rest to comicaljs, then take whichever hit is on top.
    private getCanvasElementHit(
        bloomCanvas: HTMLElement,
        x: number,
        y: number,
    ): Bubble | undefined {
        const comicalHit = Comical.getBubbleHit(
            bloomCanvas,
            x,
            y,
            true, // only consider canvas elements with pointer events allowed.
            `.${kRotatedClass}`,
        );
        const unrotatedHit =
            comicalHit && getFrontFamilyMemberHit(comicalHit, x, y);
        const rotatedHit = this.getRotatedCanvasElementHit(bloomCanvas, x, y);
        if (!rotatedHit) {
            return unrotatedHit;
        }
        if (!unrotatedHit) {
            return rotatedHit;
        }
        return isInFrontOf(rotatedHit.content, unrotatedHit.content)
            ? rotatedHit
            : unrotatedHit;
    }

    private getRotatedCanvasElementHit(
        bloomCanvas: HTMLElement,
        x: number,
        y: number,
    ): Bubble | undefined {
        let hit: HTMLElement | undefined;
        Array.from(bloomCanvas.getElementsByClassName(kRotatedClass)).forEach(
            (element) => {
                if (
                    !(element instanceof HTMLElement) ||
                    !element.classList.contains(kCanvasElementClass)
                ) {
                    return;
                }
                if (
                    !canBePressed(element) ||
                    !isPointInsideRotatedCanvasElement(element, x, y)
                ) {
                    return;
                }
                if (!hit || isInFrontOf(element, hit)) {
                    hit = element;
                }
            },
        );
        return hit ? new Bubble(hit) : undefined;
    }

    // Where inside the canvas element the user took hold of it. The move code subtracts this
    // from the pointer position to get the element's new position, so it must be measured
    // against the element's own box.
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
            return convertPointFromViewportToElementFrame(
                pointRelativeToViewport,
                canvasElement,
            );
        }
        const bloomCanvas = canvasElement.parentElement?.closest(
            kBloomCanvasSelector,
        ) as HTMLElement;
        const pointInCanvas = convertPointFromViewportToElementFrame(
            pointRelativeToViewport,
            bloomCanvas,
        );
        const borderAndPadding = getLeftAndTopBorderWidths(canvasElement).add(
            getLeftAndTopPaddings(canvasElement),
        );
        return new Point(
            pointInCanvas.getUnscaledX() -
                canvasElement.offsetLeft -
                borderAndPadding.getUnscaledX(),
            pointInCanvas.getUnscaledY() -
                canvasElement.offsetTop -
                borderAndPadding.getUnscaledY(),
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

    // MUST be defined this way, rather than as a member function, so that it can
    // be passed directly to addEventListener and still get the correct 'this'.
    public onMouseDown = (event: MouseEvent) => {
        this.activeElementAtMouseDown = this.host.getActiveElement();
        const bloomCanvas = event.currentTarget as HTMLElement;
        // Let standard clicks on the bloom editable or other UI elements only be processed by that element
        if (this.isMouseEventAlreadyHandled(event)) {
            return;
        }
        // A press on a row or column boundary of a table resizes that row or column,
        // which has to win over dragging the canvas element the table sits in. The
        // table cannot claim the press for itself: we listen in the capture phase, and
        // the Comical canvas covers the table anyway, so the press never reaches it.
        // So we hand it over, and the table's own document-level handlers take the drag
        // from here.
        // Resizing a row or column is restructuring the table, so it is one of the
        // things withheld from a book whose tables are frozen (see installHostHooks
        // in tableEditing.ts). Not handing the press over leaves it to the ordinary
        // canvas element handling below, which is what a press anywhere else in a
        // frozen table does.
        // Only the main button starts a resize: a right-click near a boundary is
        // asking for a menu, and taking the press away from it would show none.
        if (
            event.button === 0 &&
            tablesMayBeRestructured() &&
            dragToResize.beginResizeAtPoint(event)
        ) {
            event.preventDefault();
            event.stopPropagation();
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

        const bubble = this.getCanvasElementHit(
            bloomCanvas,
            coordinates.getUnscaledX(),
            coordinates.getUnscaledY(),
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
            // don't do any other mouse activity.
            return;
        }

        const startDraggingBubble = (bubbleToStart: Bubble) => {
            // Note: at this point we do NOT want to focus it. Only if we decide in mouse up that we want to text-edit it.
            this.host.setActiveElement(bubbleToStart.content);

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
            if (
                window.getComputedStyle(bubble.content).pointerEvents === "none"
            ) {
                return;
            }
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

            // A plain press on the text of a table cell is a click into that text. For other text
            // canvas elements the first press selects the element and may start dragging it, and
            // only a second press edits; a table is moved by its own chrome, and a cell whose first
            // click is swallowed reads as a cell that cannot be typed in. So select the table,
            // count it as being text-edited, and leave the press to the browser, which puts the
            // caret where it landed.
            const pressedText = (event.target as HTMLElement).closest?.(
                ".bloom-cell .bloom-editable",
            );
            if (
                event.button === 0 &&
                !event.ctrlKey &&
                pressedText &&
                bubble.content.contains(pressedText)
            ) {
                if (bubble.content !== this.host.getActiveElement())
                    this.host.setActiveElement(bubble.content);
                this.host.setCanvasElementWeAreTextEditing(bubble.content);
                bubble.content.classList.add("bloom-focusedCanvasElement");
                return;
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
        // there drags the handle, so the handle keeps its own cursor.
        const edge =
            tablesMayBeRestructured() && !this.isMouseEventAlreadyHandled(event)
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
