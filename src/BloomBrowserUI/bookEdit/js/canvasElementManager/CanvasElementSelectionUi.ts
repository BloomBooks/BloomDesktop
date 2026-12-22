import { Bubble } from "comicaljs";
import { Point } from "../point";
import {
    getImageFromCanvasElement,
    isPlaceHolderImage,
    kImageContainerClass,
} from "../bloomImages";
import { getOwnCanvasElementContent } from "../../toolbox/canvas/canvasElementDomUtils";
import { renderCanvasElementContextControls } from "./CanvasElementContextControls";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import {
    kBackgroundImageClass,
    kBloomButtonClass,
    kBloomCanvasSelector,
} from "../../toolbox/canvas/canvasElementConstants";
import { CanvasElementHandleDragInteractions } from "./CanvasElementHandleDragInteractions";
import { shownPictureIsBiggerThanElement } from "../imageCrop";
import { getImageContentTransform } from "../imageContentTransform";
import {
    canRotateCanvasElement,
    getCanvasElementRotation,
    getHandleCursorForRotation,
} from "./canvasElementRotation";
import {
    kEstimatedToolbarHeight,
    kToolbarBoxWidth,
    kToolbarGap,
    toolbarGoesAbove,
} from "../toolbarPlacement";

// The rotate icon in the rotate knob: a circling arrow. We build the SVG here rather than
// rendering a React icon component, because the control frame is plain DOM that this file
// creates and removes by hand. (The path is copied from @mui/icons-material/Refresh.)
const kRotateIconPath =
    "M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 " +
    "6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 " +
    "3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z";

function makeRotateHandleIcon(
    elementInTheRightDocument: HTMLElement,
): SVGElement {
    const doc = elementInTheRightDocument.ownerDocument;
    const kSvgNamespace = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(kSvgNamespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    const path = doc.createElementNS(kSvgNamespace, "path");
    path.setAttribute("d", kRotateIconPath);
    svg.appendChild(path);
    return svg;
}

export interface ICanvasElementSelectionUiCallbacks {
    getActiveElement: () => HTMLElement | undefined;
    setActiveElement: (element: HTMLElement | undefined) => void;
    adjustContainerAspectRatio: (
        canvasElement: HTMLElement,
        useSizeOfNewImage?: boolean,
    ) => void;
    startResizeDrag: (
        event: MouseEvent,
        corner: "ne" | "nw" | "se" | "sw",
    ) => void;
    startSideControlDrag: (event: MouseEvent, side: string) => void;
    startMoveCrop: (event: MouseEvent) => void;
    startRotateDrag: (event: MouseEvent) => void;
}

let pendingRemoveControlFrameTimeout: number | undefined;

// Remove the canvas element control frame if it exists (when no canvas element is active)
// Also remove the menu if it's still open.  See BL-13852.
export function removeControlFrame(
    activeElement: HTMLElement | undefined,
): void {
    if (pendingRemoveControlFrameTimeout !== undefined) {
        window.clearTimeout(pendingRemoveControlFrameTimeout);
        pendingRemoveControlFrameTimeout = undefined;
    }

    const controlFrame = document.getElementById(
        "canvas-element-control-frame",
    );
    if (controlFrame) {
        if (activeElement) {
            // we're going to remove the container of the canvas element context controls,
            // but it seems best to let React clean up after itself.
            // For example, there may be a context menu popup to remove, too.
            renderCanvasElementContextControls(activeElement, false);
        }
        // Reschedule so that the rerender can finish before removing the control frame.
        pendingRemoveControlFrameTimeout = window.setTimeout(() => {
            controlFrame.remove();
            document
                .getElementById("canvas-element-context-controls")
                ?.remove();
            pendingRemoveControlFrameTimeout = undefined;
        }, 0);
    }
}

export function checkActiveElementIsVisible(
    activeElement: HTMLElement | undefined,
    setActiveElement: (element: HTMLElement | undefined) => void,
): void {
    if (!activeElement) {
        return;
    }
    if (window.getComputedStyle(activeElement).display === "none") {
        setActiveElement(undefined);
    }
}

// Set up the control frame for the active canvas element. This includes creating it if it
// doesn't exist, and positioning it correctly.
export function setupControlFrame(
    callbacks: ICanvasElementSelectionUiCallbacks,
): void {
    if (pendingRemoveControlFrameTimeout !== undefined) {
        window.clearTimeout(pendingRemoveControlFrameTimeout);
        pendingRemoveControlFrameTimeout = undefined;
    }

    // If the active element isn't visible, it isn't really active.  See BL-14439.
    checkActiveElementIsVisible(
        callbacks.getActiveElement(),
        callbacks.setActiveElement,
    );
    const eltToPutControlsOn = callbacks.getActiveElement();
    let controlFrame = document.getElementById("canvas-element-control-frame");
    if (!eltToPutControlsOn) {
        removeControlFrame(undefined);
        return;
    }

    if (!controlFrame) {
        controlFrame = eltToPutControlsOn.ownerDocument.createElement("div");
        controlFrame.setAttribute("id", "canvas-element-control-frame");
        controlFrame.classList.add("bloom-ui"); // makes sure it gets cleaned up.
        eltToPutControlsOn.parentElement?.appendChild(controlFrame);
        const corners = ["ne", "nw", "se", "sw"];
        corners.forEach((corner) => {
            const control =
                eltToPutControlsOn.ownerDocument.createElement("div");
            control.classList.add("bloom-ui-canvas-element-resize-handle");
            control.classList.add(
                "bloom-ui-canvas-element-resize-handle-" + corner,
            );
            controlFrame?.appendChild(control);
            control.addEventListener("mousedown", (event) => {
                callbacks.startResizeDrag(
                    event,
                    corner as "ne" | "nw" | "se" | "sw",
                );
            });
        });
        // "sides means not just left and right, but all four sides of the control frame"
        const sides = ["n", "s", "e", "w"];
        sides.forEach((side) => {
            const sideControl =
                eltToPutControlsOn.ownerDocument.createElement("div");
            sideControl.classList.add("bloom-ui-canvas-element-side-handle");
            sideControl.classList.add(
                "bloom-ui-canvas-element-side-handle-" + side,
            );
            controlFrame?.appendChild(sideControl);
            sideControl.addEventListener("mousedown", (event) => {
                if (event.buttons !== 1 || !callbacks.getActiveElement()) {
                    return;
                }
                const target = event.currentTarget as HTMLElement;
                if (target.closest(`.bloom-image-control-frame-no-image`)) {
                    return; // don't crop empty image container
                }
                callbacks.startSideControlDrag(event, side);
            });
        });
        const sideHandle =
            eltToPutControlsOn.ownerDocument.createElement("div");
        sideHandle.classList.add("bloom-ui-canvas-element-move-crop-handle");
        controlFrame?.appendChild(sideHandle);
        sideHandle.addEventListener("mousedown", (event) => {
            if (event.buttons !== 1 || !callbacks.getActiveElement()) {
                return;
            }
            callbacks.startMoveCrop(event);
        });
        // The rotate handle is the "lollipop": a stem rising from the top edge of the frame
        // with a knob on the end, which the user drags around the element to rotate it. We put
        // it outside the frame because every centre-of-a-side position inside the frame is
        // already a crop handle. On an element right at the top of its bloom-canvas the
        // lollipop is clipped, as the corner resize handles already are there.
        const rotateHandle =
            eltToPutControlsOn.ownerDocument.createElement("div");
        rotateHandle.classList.add("bloom-ui-canvas-element-rotate-handle");
        rotateHandle.appendChild(makeRotateHandleIcon(eltToPutControlsOn));
        controlFrame?.appendChild(rotateHandle);
        rotateHandle.addEventListener("mousedown", (event) => {
            if (event.buttons !== 1 || !callbacks.getActiveElement()) {
                return;
            }
            callbacks.startRotateDrag(event);
        });
        const toolboxRoot =
            eltToPutControlsOn.ownerDocument.createElement("div");
        toolboxRoot.setAttribute("id", "canvas-element-context-controls");
        // We don't have to worry about removing this before saving because it is above the level
        // of the bloom-page.
        document.body.appendChild(toolboxRoot);
    }
    const hasImage = !!getOwnCanvasElementContent(
        eltToPutControlsOn,
        kImageContainerClass,
    );
    const hasSvg = !!getOwnCanvasElementContent(
        eltToPutControlsOn,
        "bloom-svg",
    );
    const hasText =
        eltToPutControlsOn.getElementsByClassName(
            "bloom-editable bloom-visibility-code-on",
        ).length > 0;
    const controlFrameClassStates = [
        { className: "has-image", enabled: hasImage },
        {
            className: "is-button",
            enabled: eltToPutControlsOn.classList.contains(kBloomButtonClass),
        },
        { className: "has-svg", enabled: hasSvg },
        { className: "has-text", enabled: hasText },
        // Every cell of a table holds a text box, so a table counts as has-text, which would give
        // it a text box's handles: side handles but no corners. A table needs the corner handles,
        // because its rows share out the height the way its columns share out the width, and only
        // a corner changes both at once; the side handles would run the text-box resize, so it
        // has none. This class is what makes editMode.less show the one and hide the other (see
        // the has-text block there).
        { className: "holds-table", enabled: holdsATable(eltToPutControlsOn) },
        {
            className: "can-rotate",
            enabled: canRotateCanvasElement(eltToPutControlsOn),
        },
    ];
    controlFrameClassStates.forEach((state) => {
        controlFrame.classList.toggle(state.className, !!state.enabled);
    });
    // to reduce flicker we don't show this when switching to a different canvas element until we determine
    // that it is wanted.
    controlFrame.classList.remove(
        "bloom-ui-canvas-element-show-move-crop-handle",
    );
    // If the canvas element is not the right shape for a contained image, fix it now.
    // This also aligns the canvas element controls with the image (possibly after waiting
    // for the image dimensions)
    callbacks.adjustContainerAspectRatio(eltToPutControlsOn);
    renderCanvasElementContextControls(eltToPutControlsOn, false);
}

export async function getHandleTitlesAsync(
    controlFrame: HTMLElement,
    className: string,
    l10nId: string,
    force: boolean = false,
    attribute: string = "title",
): Promise<void> {
    const handles = Array.from(
        controlFrame.getElementsByClassName(className),
    ) as HTMLElement[];
    // We could cache these somewhere, especially the crop/change shape pair, but I think
    // it would be premature optimization. We only have four title, and
    // only the crop/change shape one has to be retrieved each time the frame moves.
    if (!handles[0]?.getAttribute(attribute) || force) {
        const title = await theOneLocalizationManager.asyncGetText(
            "EditTab.Toolbox.ComicTool.Handle." + l10nId,
            "",
            "",
        );
        handles.forEach((handle) => {
            handle.setAttribute(attribute, title);
        });
    }
}

/**
 * Give each resize handle and each crop handle the cursor for the direction it really moves
 * on screen; see getHandleCursorForRotation. Each cursor goes in a --handle-cursor-<handle>
 * property on the frame, which the handle's own stylesheet rule reads, so the cursor is not
 * an inline style on the handle that code dealing with whatever is under the mouse could
 * overwrite.
 */
function setHandleCursorsForRotation(
    controlFrame: HTMLElement,
    rotation: number,
): void {
    (["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const).forEach(
        (handle) => {
            controlFrame.style.setProperty(
                "--handle-cursor-" + handle,
                getHandleCursorForRotation(handle, rotation),
            );
        },
    );
}

// Align the control frame with the active canvas element.
// updateHandleTitles false skips the handle tooltips, which cost a request to Bloom each time;
// callers that only move or rescale the frame (a zoom change) cannot change them.
export function alignControlFrameWithActiveElement(
    activeElement: HTMLElement | undefined,
    updateHandleTitles: boolean = true,
): void {
    const controlFrame = document.getElementById(
        "canvas-element-control-frame",
    );
    if (!controlFrame || !activeElement) {
        return;
    }

    if (controlFrame.parentElement !== activeElement.parentElement) {
        activeElement.parentElement?.appendChild(controlFrame);
    }
    controlFrame.classList.toggle(
        "bloom-noAutoHeight",
        activeElement.classList.contains("bloom-noAutoHeight"),
    );
    // The frame must lie over the element, so it rotates with it. Both rotate about their
    // centres (the CSS default), and we give the frame the same size and position as the
    // element below, so copying the transform is enough to keep them together.
    controlFrame.style.transform = activeElement.style.transform;
    // The frame rotates everything inside it, including the tooltip of each handle, which the
    // CSS then rotates back so that the text stays level.
    const rotation = getCanvasElementRotation(activeElement);
    controlFrame.style.setProperty(
        "--canvas-element-rotation",
        rotation + "deg",
    );
    setHandleCursorsForRotation(controlFrame, rotation);
    // The lollipop hangs from the element's top edge. Once the element is rotated far enough,
    // that edge points down the screen, and the lollipop lands behind the panel of controls
    // that sits below the element. So for those angles we hang it from the element's bottom
    // edge instead. We leave it alone during a drag: the lollipop is under the pointer, and
    // moving it to the other end of the element part way through a rotation would take it out
    // from under the pointer.
    //
    // The switch waits for 135 degrees, not 90. At 90 degrees the
    // handle points straight out to the side, where the panel does not reach it, so a switch
    // there only moved the handle across the element for no gain, at the angle a user stops at
    // most often (BL-16741). The rotation snap stops at every 45 degrees, so 135 is the first
    // stop where the handle is on its way under the panel.
    //
    // Rotating to 180 degrees still moves the handle on the mouse-up of the drag that got there,
    // because endRotateDrag calls stopMoving before it aligns the frame. That is the angle where
    // the panel really does cover the handle, so the move is what the user needs, but it does
    // take the handle out from under the pointer at the end of the drag.
    if (!controlFrame.classList.contains("moving")) {
        controlFrame.classList.toggle(
            "rotate-handle-on-bottom-edge",
            rotation > 135 && rotation < 225,
        );
    }
    // The user can change a text box's bubble style while it is selected, which can turn
    // rotation on or off, so this has to be kept up to date here as well as when the frame
    // is first set up.
    controlFrame.classList.toggle(
        "can-rotate",
        canRotateCanvasElement(activeElement),
    );
    // We want some special CSS rules for control frames on background images (e.g., no resize handles).
    // But we give the class a different name so the control frame won't accidentally be affected
    // by any CSS intended for the background image itself. That is, if the active element (the actual canvas
    // element) has kBackgroundImageClass, which triggers its own CSS rules, we want the control frame
    // to have this different class to trigger control frame background-specific CSS rules.
    controlFrame.classList.toggle(
        kBackgroundImageClass + "-control-frame",
        activeElement.classList.contains(kBackgroundImageClass),
    );

    // mark empty image control frames with a special class
    let imageIsPlaceHolder = false;
    const img = getImageFromCanvasElement(activeElement);
    if (img && isPlaceHolderImage(img.getAttribute("src"))) {
        imageIsPlaceHolder = true;
    }
    controlFrame.classList.toggle(
        "bloom-image-control-frame-no-image",
        imageIsPlaceHolder,
    );

    const hasText = controlFrame.classList.contains("has-text");
    if (updateHandleTitles) {
        // We don't need to await these, they are just async so the handle titles can be updated
        // once the localization manager retrieves them.
        void getHandleTitlesAsync(
            controlFrame,
            "bloom-ui-canvas-element-resize-handle",
            "Resize",
        );
        void getHandleTitlesAsync(
            controlFrame,
            "bloom-ui-canvas-element-side-handle",
            hasText ? "ChangeShape" : "Crop",
            // We don't need to change it while we're moving the frame, only if we're switching
            // between text and image. And there's another state we want
            // when cropping a background image and snapped.
            !controlFrame.classList.contains("moving"),
            "data-title",
        );
        void getHandleTitlesAsync(
            controlFrame,
            "bloom-ui-canvas-element-move-crop-handle",
            "Shift",
        );
        void getHandleTitlesAsync(
            controlFrame,
            "bloom-ui-canvas-element-rotate-handle",
            "Rotate",
        );
    }
    // Text boxes get a little extra padding, making the control frame bigger than
    // the canvas element itself. The extra needed corresponds roughly to the (.less) @sideHandleRadius,
    // but one pixel less seems to be enough to prevent the side handles actually overlapping text,
    // though maybe I've just been lucky and this should really be 4.
    // Seems like it should be easy to do this in the .less file, but the control frame is not
    // a child of the canvas element (for z-order reasons), so it's not easy for CSS to move it left
    // when the style is already absolutely controlling style.left. It's easier to just tweak
    // it here.
    const extraPadding = hasText ? 3 : 0;
    // using pxToNumber here because the position and size of the canvas element are often fractional.
    // OTOH, clientWidth etc are whole numbers. If we allow that rounding in to affect where to
    // place the control frame, we can end up with a 1 pixel gap between the canvas element and
    // the control frame, which looks bad.  The offsetWidth (and offsetLeft) are used as fallbacks
    // in case the style values are not set.
    if (activeElement.style.width?.endsWith("%")) {
        controlFrame.style.width = hasText
            ? `calc(${activeElement.style.width} + ${2 * extraPadding}px)`
            : activeElement.style.width;
    } else {
        controlFrame.style.width =
            pxToNumber(activeElement.style.width, activeElement.offsetWidth) +
            2 * extraPadding +
            "px";
    }
    controlFrame.style.height = activeElement.style.height;
    if (activeElement.style.left?.endsWith("%")) {
        controlFrame.style.left = hasText
            ? `calc(${activeElement.style.left} - ${extraPadding}px)`
            : activeElement.style.left;
    } else {
        controlFrame.style.left =
            pxToNumber(activeElement.style.left, activeElement.offsetLeft) -
            extraPadding +
            "px";
    }
    controlFrame.style.top = activeElement.style.top;
    adjustMoveCropHandleVisibility(activeElement);
    adjustContextControlPosition(controlFrame, activeElement);
}

// Whether the element is a bubble whose tail points below it. Its toolbar then goes above it, so
// as not to cover the tail.
function tailPointsBelow(activeElement: HTMLElement): boolean {
    const tails = Bubble.getBubbleSpec(activeElement).tails;
    return (
        tails.length > 0 &&
        tails[0].tipY > activeElement.clientHeight + activeElement.offsetTop
    );
}

/**
 * Places the toolbar of the active canvas element again, and nothing else. For when the control
 * frame is still where it belongs, but the toolbar is not: the page has moved within the document
 * or the window has scrolled (see selectionToolbars.ts), or the bubble's tail has changed.
 */
export function repositionContextControl(
    activeElement: HTMLElement | undefined,
): void {
    const controlFrame = document.getElementById(
        "canvas-element-control-frame",
    );
    if (!controlFrame || !activeElement) return;
    adjustContextControlPosition(controlFrame, activeElement);
}

export function adjustMoveCropHandleVisibility(
    activeElement: HTMLElement | undefined,
    removeCropAttrsIfNotNeeded = false,
): void {
    const controlFrame = document.getElementById(
        "canvas-element-control-frame",
    );
    if (!controlFrame || !activeElement) return;

    const img = getImageFromCanvasElement(activeElement);
    let wantMoveCropHandle = false;
    if (img) {
        // Compare the laid-out sizes rather than the on-screen rectangles. For a rotated
        // canvas element getBoundingClientRect reports the box around the rotated element,
        // which is bigger than the element itself and would make a picture that is not
        // cropped look as if it were. The image and the element are both children of the
        // same rotation, so their own widths and heights can be compared directly. (For an
        // image the control frame is the same size as the element; the few extra pixels the
        // frame gets are for text elements, which have no image.) A picture rotated 90 degrees
        // inside its element shows its box with the two dimensions swapped, so that is the
        // size to compare.
        const quarterRotations = getImageContentTransform(img).quarterRotations;
        wantMoveCropHandle = shownPictureIsBiggerThanElement(
            activeElement.clientWidth,
            activeElement.clientHeight,
            img.offsetWidth,
            img.offsetHeight,
            quarterRotations,
        );
        // A picture rotated 90 degrees needs its width, left and top even when it is not
        // cropped, because its box lies across the element; see setRotatedBackgroundLayout.
        if (
            !wantMoveCropHandle &&
            removeCropAttrsIfNotNeeded &&
            quarterRotations % 2 === 0
        ) {
            img.style.width = "";
            img.style.top = "";
            img.style.left = "";
        }
    }

    controlFrame.classList.toggle(
        "bloom-ui-canvas-element-show-move-crop-handle",
        wantMoveCropHandle,
    );
    CanvasElementHandleDragInteractions.updateCurrentlyCropped(activeElement);
}

/** Whether this canvas element's content is a table. */
function holdsATable(element: HTMLElement): boolean {
    return element.getElementsByClassName("bloom-table").length > 0;
}

// How far below its own bottom edge a table reaches with the controls bloom-table draws there:
// the table pill and the "Add row at the bottom edge" button sit in a band 8px below the cells,
// and both are 20px tall. The canvas element's toolbar goes below the whole band, or it lands on
// top of those two and a press meant for either of them hits Duplicate or Delete instead.
const kTableChromeBandHeight = 28;

/**
 * How much room the active canvas element's own contents claim below it, which the canvas
 * element's toolbar has to clear. Only a table claims any. The tables around an element in a
 * table's cell claim room too: see getTopClearOfEnclosingTablesChrome.
 */
function getTableChromeBandHeight(
    activeElement: HTMLElement | undefined,
): number {
    return activeElement && holdsATable(activeElement)
        ? kTableChromeBandHeight
        : 0;
}

/**
 * The top of the control frame on screen, or of its rotate handle if that is showing and
 * reaches higher. Measuring the handle itself copes with the frame's rotation and scale.
 */
function getTopOfFrameAndHandles(
    controlFrame: HTMLElement,
    controlFrameRect: DOMRect,
): number {
    const rotateHandle = controlFrame.getElementsByClassName(
        "bloom-ui-canvas-element-rotate-handle",
    )[0];
    const handleRect = rotateHandle?.getBoundingClientRect();
    // A handle that is not displayed has an empty rectangle at 0,0.
    if (!handleRect || handleRect.width === 0) {
        return controlFrameRect.top;
    }
    return Math.min(controlFrameRect.top, handleRect.top);
}

/** Where the top of the toolbar goes, in viewport pixels, when it is below the frame. */
function getToolbarTopBelowFrame(
    controlFrameRect: DOMRect,
    activeElement: HTMLElement | undefined,
): number {
    let top = controlFrameRect.bottom + kToolbarGap;
    // exception: if the control frame extends beyond the bottom of the image-container,
    // we want to use the image-container's bottom as our reference point.
    // This can happen with a background image set to bloom-imageObjectFitCover.
    const bloomCanvasRect = activeElement
        ?.closest(kBloomCanvasSelector)
        ?.getBoundingClientRect();
    if (bloomCanvasRect && controlFrameRect.bottom > bloomCanvasRect.bottom) {
        top = bloomCanvasRect.bottom + kToolbarGap;
    }
    // A table puts its own controls in the same band, so the toolbar has to start below them.
    return top + getTableChromeBandHeight(activeElement);
}

/**
 * Where a toolbar that would start at `top` has to start instead, so that it does not overlap
 * the controls that each table around the active element draws in the band below its bottom edge
 * (a picture in a bottom-row cell, for example). The toolbar is drawn above those controls, so a
 * toolbar in that band would hide the table's "Table menu" and "Add row" buttons. A toolbar that
 * would overlap that band goes below it, as the toolbar of the table itself does. Tables are checked from the
 * innermost out, so that a table nested in a bottom-row cell of another table clears both bands.
 */
function getTopClearOfEnclosingTablesChrome(
    top: number,
    activeElement: HTMLElement | undefined,
    toolbarHeight: number,
): number {
    let table =
        activeElement?.parentElement?.closest<HTMLElement>(".bloom-table");
    while (table) {
        const tableBottom = table.getBoundingClientRect().bottom;
        const bandBottom = tableBottom + kTableChromeBandHeight;
        if (top < bandBottom && top + toolbarHeight > tableBottom) {
            top = bandBottom + kToolbarGap;
        }
        table = table.parentElement?.closest<HTMLElement>(".bloom-table");
    }
    return top;
}

/**
 * Where the top of the toolbar goes, in viewport pixels, when it is below both the frame and
 * the tip of the bubble's lowest tail.
 */
function getToolbarTopBelowTails(
    topBelowFrame: number,
    activeElement: HTMLElement,
): number {
    // The tips are in unscaled pixels from the top of the canvas.
    const canvasTop = activeElement
        .closest(kBloomCanvasSelector)!
        .getBoundingClientRect().top;
    const scale = Point.getScalingFactor();
    const topsBelowTips = Bubble.getBubbleSpec(activeElement).tails.map(
        (tail) => canvasTop + tail.tipY * scale + kToolbarGap,
    );
    return Math.max(topBelowFrame, ...topsBelowTips);
}

/**
 * Places the toolbar of the active canvas element below its control frame, or above it when it is
 * a bubble whose tail points below it, unless the toolbar fits in the window only on the other
 * side (see toolbarGoesAbove). Below such a bubble, the toolbar goes below the tail too.
 */
export function adjustContextControlPosition(
    controlFrame: HTMLElement | null,
    activeElement: HTMLElement | undefined,
): void {
    placeContextControl(controlFrame, activeElement, true);
}

// See adjustContextControlPosition. Placing the toolbar above needs its height; when it has not
// been drawn yet it measures nothing, so it is hidden and measured once more after it is drawn.
// mayRetryToMeasure is false on that second try, which shows the toolbar where the estimate put
// it rather than trying again, so a toolbar that never measures cannot keep a timer running.
function placeContextControl(
    controlFrame: HTMLElement | null,
    activeElement: HTMLElement | undefined,
    mayRetryToMeasure: boolean,
): void {
    const contextControl = document.getElementById(
        "canvas-element-context-controls",
    );
    if (!contextControl) return;
    if (!controlFrame) {
        contextControl.remove();
        return;
    }
    const scalingContainer = document.getElementById("page-scaling-container");
    // The context controls look as if they're on the page, so they should have the same scaling.
    // But they aren't actually in the scaling container, so we have to give them their
    // own scaling transform.
    contextControl.style.transform = scalingContainer?.style.transform ?? "";
    const controlFrameRect = controlFrame.getBoundingClientRect();
    const contextControlRect = contextControl.getBoundingClientRect();
    const scale = Point.getScalingFactor();

    // This just needs to be wider than the context controls ever are. They get centered in a box this wide.
    const contextControlsWidth = kToolbarBoxWidth;
    // Subtracting half the width of the context control frame and adding half the width of the control Frame
    // centers it. The width of the context controls is scaled by its own transform (which we set
    // to match the one that applies to the control frame) so we need to scale the left offset the same.)
    // The width of the control frame rect is already scaled by the transform.
    const left =
        controlFrameRect.left +
        window.scrollX +
        controlFrameRect.width / 2 -
        (contextControlsWidth / 2) * scale;
    // The toolbar never goes over the rotate handle, which can stick out above the frame.
    const topOfFrameAndHandles = getTopOfFrameAndHandles(
        controlFrame,
        controlFrameRect,
    );
    const toolbarIsMeasured = contextControlRect.height > 0;
    const toolbarHeight = toolbarIsMeasured
        ? contextControlRect.height
        : kEstimatedToolbarHeight * scale;
    const topBelowFrame = getToolbarTopBelowFrame(
        controlFrameRect,
        activeElement,
    );
    const prefersAbove = !!activeElement && tailPointsBelow(activeElement);
    const topBelowFrameAndTails = prefersAbove
        ? getToolbarTopBelowTails(topBelowFrame, activeElement)
        : topBelowFrame;
    const topIfBelow = getTopClearOfEnclosingTablesChrome(
        topBelowFrameAndTails,
        activeElement,
        toolbarHeight,
    );
    const topAboveFrame = topOfFrameAndHandles - kToolbarGap - toolbarHeight;
    // A table's toolbar stays below, the one place known to clear the table's own controls (see
    // getTableChromeBandHeight). During a move the toolbar is hidden, so stopMoving decides.
    const mustStayBelow =
        !prefersAbove &&
        (contextControl.classList.contains("moving") ||
            (!!activeElement && holdsATable(activeElement)));
    const goesAbove =
        !mustStayBelow &&
        toolbarGoesAbove(
            prefersAbove,
            topIfBelow,
            topAboveFrame,
            toolbarHeight,
            document.documentElement.clientHeight,
        );
    let top: number;
    contextControl.style.visibility = "visible";
    if (goesAbove) {
        top = topAboveFrame + window.scrollY;
        if (!toolbarIsMeasured && mayRetryToMeasure) {
            // We get a zero height when it is initially hidden. Place it in about the right
            // place so we can measure it and try again once it is (invisibly) rendered.
            contextControl.style.visibility = "hidden";
            setTimeout(() => {
                placeContextControl(controlFrame, activeElement, false);
            }, 0);
        }
    } else {
        top = topIfBelow + window.scrollY;
    }
    if (
        controlFrameRect.top === 0 &&
        controlFrameRect.left === 0 &&
        controlFrameRect.width === 0 &&
        controlFrameRect.height === 0
    ) {
        // If the control frame is not visible, let CSS control the placement of the context control.
        contextControl.style.left = "";
        contextControl.style.top = "";
    } else {
        contextControl.style.left = left + "px";
        contextControl.style.top = top + "px";
    }
    // This is constant, so it could be in the CSS. But then it could not share a constant
    // with the computation of left above, so it would be harder to keep things consistent.
    contextControl.style.width = contextControlsWidth + "px";
}

export function restoreFocus(
    thingToFocusAfterSettingColor: HTMLElement | undefined,
): void {
    if (thingToFocusAfterSettingColor) {
        thingToFocusAfterSettingColor.focus();
        // I don't fully understand why we need this, but without it, the input
        // doesn't end up focused. Apparently we just need to overcome whatever
        // is stealing the focus before the next cycle.
        setTimeout(() => {
            thingToFocusAfterSettingColor.focus();
        }, 0);
    }
}

function pxToNumber(value: string, fallback: number = 0): number {
    if (!value) {
        return fallback;
    }
    if (value.endsWith("px")) {
        return parseFloat(value);
    }
    const num = parseFloat(value);
    return Number.isNaN(num) ? fallback : num;
}
