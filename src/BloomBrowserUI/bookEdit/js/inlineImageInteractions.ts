// This file handles what the user does to inline (Word-style) images while editing: the
// right-click menu commands that add and remove them, the toolbar under a selected image,
// selecting an image, dragging it to another dock, and resizing it. inlineImages.ts handles
// the markup, the custom properties that hold the size and position, keeping every language's
// copy the same, and undo.
//
// Two things explain much of the code here:
//
// 1. Every drag or resize ends with the same three steps, because of how inline images are
//    stored. It copies the new size and position onto the other languages' copies, commits the
//    undo entry, and checks overflow again, since an image that just got bigger can push the
//    text past the bottom of the block. While the pointer is moving, only the wrapper in this
//    editable changes, which keeps each move fast. The copying happens once, at the end. See
//    commitInlineImageChange.
//
// 2. All the listeners are on the document, and none are on the wrappers. Wrapper elements
//    are replaced all the time: a sync puts new copies into the other editables, and an undo or
//    redo rebuilds them from saved markup. A handler attached to one wrapper element would stop
//    working without any error, so every handler here starts from the event's target.
//
// The calculations (which dock a position calls for, how far down the image has been dragged,
// how wide a resize has made it) are in exported functions with no side effects, and the
// tests are aimed at those. jsdom does no layout, so the drags themselves cannot be unit
// tested.
//
// The commands reach the user through the text block's right-click menu, which belongs to
// bookEdit/textContextMenu/TextContextMenu.tsx (BL-16649) and also holds paragraph commands
// such as "No Indent". That menu calls getInlineImageMenuItemsForClick to find out what to
// offer for the click it is handling. So this module has no contextmenu listener of its own.
// Two handlers for the same event on the same elements would conflict, and that menu stops
// the event from propagating once it decides to open.
import * as React from "react";
import { default as InsertImageIcon } from "@mui/icons-material/AddPhotoAlternateOutlined";
import { default as DeleteIcon } from "@mui/icons-material/DeleteOutline";
import { getFeatureStatusAsync } from "../../react_components/featureStatus";
import OverflowChecker from "../OverflowChecker/OverflowChecker";
import BloomField from "../bloomField/BloomField";
import { EditableDivUtils } from "./editableDivUtils";
import { getToolboxBundleExports } from "./workspaceFrames";
import { isInCanvasElementOutsideTableCell } from "../toolbox/canvas/canvasElementConstants";
import { buildCanvasElementControlRegistryContext } from "../toolbox/canvas/buildCanvasElementControlRegistryContext";
import { imageAvailabilityRules } from "../toolbox/canvas/canvasControlAvailabilityRules";
import { getMenuSections } from "../toolbox/canvas/canvasControlResolution";
import {
    ICanvasElementControlConfiguration,
    IControlContext,
    IControlMenuRow,
    IControlRuntime,
} from "../toolbox/canvas/canvasControlTypes";
import {
    convertControlMenuRows,
    IMenuItemWithSubmenu,
    joinMenuSectionsWithSingleDividers,
} from "./canvasElementManager/canvasControlMenuRendering";
import {
    CanvasElementContextControls,
    IControlsForNonCanvasObject,
} from "./canvasElementManager/CanvasElementContextControls";
import {
    getTopClearOfEnclosingTablesChrome,
    kEstimatedToolbarHeight,
    kToolbarBoxWidth,
    kToolbarGap,
    toolbarGoesAbove,
} from "./toolbarPlacement";
import { renderRoot } from "../../utils/reactRender";
import {
    clearImageContentTransform,
    FlipAxis,
    flipImageContent,
} from "./imageContentTransform";
import { clampCropPosition, cropOneSide, getCroppedSides } from "./imageCrop";
import {
    clearInlineImageCrop,
    getInlineImageCrop,
    IInlineImageCrop,
    inlineImageCropFromBox,
    inlineImageCropToBox,
    inlineImageIsCropped,
    mirrorInlineImageCrop,
    setInlineImageCrop,
} from "./inlineImageCrop";
import {
    commitPendingInlineImageUndo,
    getEditables,
    getFirstVisibleEditable,
    getInlineImageOffsetBasedOn,
    getInlineImagesInEditable,
    getTranslationGroupsWithInlineImages,
    InlineImageDock,
    insertInlineImage,
    kInlineImageBottomClass,
    handleInlineImageChanged,
    kInlineImageDockClasses,
    kInlineImageLeftClass,
    kInlineImageMiddleClass,
    kInlineImageOffsetVar,
    kInlineImageRightClass,
    kInlineImagesRestoredEvent,
    kInlineImageSelectedClass,
    kInlineImageWidthVar,
    prepareInlineImageUndo,
    recordInlineImageOffsetBasedOn,
    refreshInlineImageAspectRatio,
    removeInlineImage,
    setInlineImageDock,
    syncInlineImagesFromEditable,
} from "./inlineImages";
import { kInlineImageClass } from "./inlineImageConstants";

// Classes for the four resize handles and the frame they are positioned in. Both are bloom-ui,
// so Cleanup() removes them before the page is saved, and syncInlineImagesFromEditable leaves
// them out of the copies it puts into the other languages' editables.
export const kInlineImageHandleFrameClass = "bloom-ui-inlineImage-handle-frame";
export const kInlineImageHandleClass = "bloom-ui-inlineImage-handle";

// Set on the body while a drag or resize is in progress, so that moving the pointer does not
// also select text. The body is outside the bloom-page, so the class is never saved.
export const kInlineImageDraggingClass = "bloom-inlineImage-dragging";

// The corners as compass directions, matching the CSS for each corner in
// inlineImageEditing.less.
const kInlineImageHandleCorners = ["nw", "ne", "sw", "se"] as const;
export type InlineImageHandleCorner =
    (typeof kInlineImageHandleCorners)[number];
const kInlineImageCornerAttribute = "data-inline-image-corner";

// The four crop handles, one in the middle of each side of the picture, and the handle in the
// middle of the picture that moves the picture inside its crop. They work as the side handles
// and the move-crop handle of a picture on a canvas do. All of them are inside the handle frame.
export const kInlineImageSideHandleClass = "bloom-ui-inlineImage-side-handle";
export const kInlineImageMoveCropHandleClass =
    "bloom-ui-inlineImage-move-crop-handle";
const kInlineImageCropSides = ["n", "e", "s", "w"] as const;
export type InlineImageCropSide = (typeof kInlineImageCropSides)[number];
const kInlineImageSideAttribute = "data-inline-image-side";
// On a side handle whose side of the picture is cropped, as on a canvas. It changes the
// handle's look.
export const kCurrentlyCroppedClass = "bloom-currently-cropped";
// On the handle frame while the picture is cropped. Only then is the move-crop handle shown,
// because an uncropped picture has nowhere to move to.
export const kInlineImageFrameCroppedClass = "bloom-ui-inlineImage-cropped";

// A crop must leave at least this much of the picture showing, as a percentage of its height
// (for the top and bottom handles) or width (for the left and right ones). The width limits
// below also apply to a crop from the left or right.
const kMinInlineImageCropKeptPercent = 10;

// Limits on an image's width, as percentages of the editable's width. A narrower image is too
// small to be worth wrapping around. The widest an image can be is the width of the text, so
// that dragging a corner stops at the edge of the text, as it stops at the bottom of the block
// (see continueResize) (BL-17078).
export const kMinInlineImageWidthPercent = 10;
export const kMaxInlineImageWidthPercent = 100;

// The pointer often moves a pixel or two during a click. A movement smaller than this is
// treated as a click, so nothing changes and no undo point is recorded.
const kDragThresholdViewportPx = 3;

/** Just the parts of a DOMRect this module needs, so that callers can supply plain numbers. */
export interface IBox {
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * What the user's pointer is over, as far as inline images are concerned:
 * - "existing": an inline image, which can be changed, given metadata, or removed.
 * - "add": a text block that can take inline images. There is no limit on how many.
 * - "none": anywhere else. No inline image commands are offered there.
 *
 * A text block can take inline images if it is a bloom-editable that is a direct child of a
 * translation group and is not inside a canvas element, unless it is in a table cell. Canvas
 * elements have their own context menu, which already handles their images. getInlineImageActionTarget also leaves out a few
 * other kinds of field; see there. The commands for an existing image are offered when the
 * click is on that image.
 */
export type InlineImageActionTarget =
    | { kind: "none" }
    | { kind: "add"; translationGroup: HTMLElement; editable: HTMLElement }
    | {
          kind: "existing";
          translationGroup: HTMLElement;
          editable: HTMLElement;
          wrapper: HTMLElement;
      };

/**
 * Whether Bloom stores this field's content somewhere else and writes it back into the page,
 * as opposed to keeping it on the page where the user typed it. An inline image cannot go in
 * such a field.
 *
 * A data-book field is stored once in the data div, as InnerXml, and written into every
 * element that has the same key (BookData's GatherDataItemsFromXElement and SetNodeXml). Front
 * and back matter pages are not even kept as they are shown: BringXmatterHtmlUpToDate deletes
 * and re-inserts them, so only the data div survives. When a picture was put in the cover
 * title, the book's stored title ended up holding the wrapper's markup. That title names the
 * book in the collection, in the title bar, and in AllTitles. The file also held four copies of
 * the wrapper for the one picture, with a bloom-contentNational2 class added to it. A field
 * with data-textonly="true" is worse: BookData sets its InnerText, which throws the picture
 * away.
 *
 * The way to put a picture on a cover in Bloom is a canvas element, which is stored on the
 * page, so Insert Image is not offered in these fields. The checks for a canvas element and for
 * an editable that is not a direct child of its group do not exclude these fields, so this
 * check is needed as well.
 */
function isFieldBloomWritesItself(editable: HTMLElement): boolean {
    if (editable.hasAttribute("data-book")) return true;
    const page = editable.closest(".bloom-page");
    return !!page?.hasAttribute("data-xmatter-page");
}

/** See InlineImageActionTarget. Takes the element the user pointed at. */
export function getInlineImageActionTarget(
    element: HTMLElement | undefined | null,
): InlineImageActionTarget {
    if (!element) return { kind: "none" };
    const editable = element.closest(".bloom-editable") as HTMLElement | null;
    if (!editable) return { kind: "none" };
    // The editables of a group are its direct children. Any other bloom-editable is something
    // else, such as the copy in a source bubble, and inline image commands do not apply to it.
    const translationGroup = editable.parentElement;
    if (!translationGroup?.classList.contains("bloom-translationGroup"))
        return { kind: "none" };
    if (isInCanvasElementOutsideTableCell(editable)) return { kind: "none" };
    if (isFieldBloomWritesItself(editable)) return { kind: "none" };
    // An image description is a translation group of its own, inside the bloom-canvas but not
    // inside any canvas element, so none of the checks above exclude it. It is what a reader
    // hears in place of the picture, so a picture in it makes no sense. It is also not shown in
    // the book, so a picture put there could not be seen or removed.
    if (translationGroup.classList.contains("bloom-imageDescription"))
        return { kind: "none" };
    const wrapper = element.closest(
        "." + kInlineImageClass,
    ) as HTMLElement | null;
    if (wrapper)
        return { kind: "existing", translationGroup, editable, wrapper };
    // A block can hold any number of inline images, so "add" is offered whether or not the
    // group already has some. Each insert adds a new image with its own
    // data-bloom-inline-image-id.
    return { kind: "add", translationGroup, editable };
}

/**
 * Which dock a position calls for. The position is the center of the image (or where it would
 * be), which is different from where the cursor is; see the grab offsets in
 * IInlineImageDragState for why. The block's width is divided into thirds: the left third
 * means the left dock, the middle third the middle band, and the right third the right dock.
 *
 * A position below the block is the bottom dock, wherever it is horizontally. In the middle
 * third, an image whose top is within one line below where the bottom dock puts it (after the
 * text, any other image that hangs below the text, and the images already in the bottom dock) is
 * the bottom dock too (see IInlineImageContentEnd). Every other
 * position inside the block belongs to the left, middle or right dock, all the way down.
 * continueDrag limits the offset so that the image stops with its bottom edge on the bottom of
 * the block.
 *
 * The line below the end of the content is there so that the bottom dock can be reached without
 * dragging below the block. When the block's bottom is at or below the bottom of the window,
 * there is no screen below the block to drag to.
 *
 * Three rules come from testing in the running Bloom:
 *  - The middle band applies all the way down, as the side docks do. The bottom dock puts the
 *    image straight after the text, which in a block with room to spare is well above the
 *    bottom of the block. If the bottom dock took over as soon as the bottom of the image
 *    reached the bottom of the block, an image dragged down to the bottom of the block would
 *    jump back up to the end of the text, and it could not be left with its bottom edge on the
 *    bottom of the block at all.
 *  - In the left and right thirds, the side docks apply all the way down. If the bottom dock
 *    took over the lower corners, an image could not be placed in a lower corner at all.
 *  - The bottom dock does not start at a fixed fraction of the block's height. When it started
 *    in the bottom fifth, that fifth was five lines of text in a block on an A6 page whose text
 *    overflowed. Every middle band position in it became the bottom dock, so the user could put
 *    the picture at the bottom or five lines higher and nowhere between. (John: "it seems like
 *    I should be able to put it vertically anywhere I want".)
 */
export function computeInlineImageDock(
    imageCenterViewportPx: { x: number; y: number },
    editableContentBoxViewportPx: IBox,
    contentEnd?: IInlineImageContentEnd,
): InlineImageDock {
    // A box with no width cannot be divided into thirds, so treat the position as the middle.
    const fraction =
        editableContentBoxViewportPx.width > 0
            ? (imageCenterViewportPx.x - editableContentBoxViewportPx.left) /
              editableContentBoxViewportPx.width
            : 0.5;
    const contentBottomViewportPx =
        editableContentBoxViewportPx.top + editableContentBoxViewportPx.height;
    if (imageCenterViewportPx.y >= contentBottomViewportPx)
        return kInlineImageBottomClass;
    if (fraction < 1 / 3) return kInlineImageLeftClass;
    if (fraction > 2 / 3) return kInlineImageRightClass;
    if (
        contentEnd &&
        contentEnd.imageTopViewportPx >= contentEnd.bottomDockTopViewportPx &&
        contentEnd.imageTopViewportPx <=
            contentEnd.bottomDockTopViewportPx + contentEnd.lineHeightViewportPx
    )
        return kInlineImageBottomClass;
    return kInlineImageMiddleClass;
}

/**
 * What computeInlineImageDock needs to know to put an image that is dragged just below the end
 * of the block's content into the bottom dock. All three are in viewport pixels.
 */
export interface IInlineImageContentEnd {
    // Where the top of the image would be, from the pointer and the grab offsets.
    imageTopViewportPx: number;
    // Where the top of the image is when it is in the bottom dock. tryBottomDock reads this by
    // putting the image there.
    bottomDockTopViewportPx: number;
    // The height of one line of the block's text.
    lineHeightViewportPx: number;
}

/**
 * The box that holds all of a text block's content, in viewport pixels. A drag measures
 * positions against this box. It can be bigger than the block's rectangle: a block too small
 * for its text scrolls, so its rectangle shows only part of the content, and the user can put
 * an image in the part of the text below what is showing.
 *
 * Everything the drag reads from the pointer is in viewport pixels, and the block's scroll
 * measurements are in layout pixels. The two differ whenever the page is zoomed, so the caller
 * passes the page's scale (see getViewportPxPerLayoutPx).
 *
 * For a block whose text fits, this returns the block's own rectangle, which has the block's
 * exact height. Its scrollHeight is rounded to whole pixels, so a block 300.5px tall would reach
 * down to 301px, and an image dragged to the bottom would hang below the block. jsdom lays
 * nothing out, so there both heights are zero and the rectangle is returned unchanged.
 */
export function computeBlockContentBox(
    visibleBoxViewportPx: IBox,
    scrollHeightLayoutPx: number,
    clientHeightLayoutPx: number,
    scrollTopLayoutPx: number,
    viewportPxPerLayoutPx: number,
): IBox {
    if (!(scrollHeightLayoutPx > clientHeightLayoutPx))
        return visibleBoxViewportPx;
    return {
        left: visibleBoxViewportPx.left,
        width: visibleBoxViewportPx.width,
        top:
            visibleBoxViewportPx.top -
            scrollTopLayoutPx * viewportPxPerLayoutPx,
        height: scrollHeightLayoutPx * viewportPxPerLayoutPx,
    };
}

/**
 * How far the block has to scroll, in layout pixels, to bring a dragged picture back into the
 * part of the block that is showing. A positive value scrolls the text up, showing more of what
 * follows. A negative value scrolls it down. Zero means the picture is already showing.
 *
 * A block too small for its text scrolls, and clampInlineImageOffset only keeps the picture
 * inside the block's content. So dragging downward can move the picture into text that is not
 * on the screen, and the user loses sight of what they are moving. (John: "when scrolling is
 * needed, the scrolling doesn't follow the drag of the image. So if you drag the image off the
 * top or the bottom, you can't see it anymore".) Scrolling by exactly the amount that sticks
 * out keeps up with the drag without getting ahead of it.
 *
 * When the picture is taller than the part of the block that is showing, it cannot be shown
 * whole, so this brings its bottom edge into view.
 */
export function computeInlineImageDragScrollLayoutPx(
    imageBoxViewportPx: IBox,
    visibleBoxViewportPx: IBox,
    viewportPxPerLayoutPx: number,
): number {
    // Nothing is laid out (jsdom), so nothing can be off the screen.
    if (!(viewportPxPerLayoutPx > 0)) return 0;
    const belowViewportPx =
        imageBoxViewportPx.top +
        imageBoxViewportPx.height -
        (visibleBoxViewportPx.top + visibleBoxViewportPx.height);
    if (belowViewportPx > 0) return belowViewportPx / viewportPxPerLayoutPx;
    const aboveViewportPx = visibleBoxViewportPx.top - imageBoxViewportPx.top;
    if (aboveViewportPx > 0) return -aboveViewportPx / viewportPxPerLayoutPx;
    return 0;
}

// How much overflow shouldRevertInlineImageMove takes for rounding in the layout.
const kOverflowRoundingAllowanceLayoutPx = 1;

/**
 * Whether a move has to be undone because it left the text with no room: the block fitted its
 * text before the drag began, to within kOverflowRoundingAllowanceLayoutPx, and the move made it
 * overflow by more than that.
 *
 * A block that already overflowed by more than that when the drag began never has its moves undone, and that is
 * the reason this is a separate function. Moving an image anywhere changes how much room the
 * text needs, because an image higher up pushes more text below it. So in a block whose text
 * does not fit, undoing every move that added overflow would undo most moves, including every
 * move back up, and the image could not be moved at all. (In testing, an image with a large
 * offset in an A6 block could not be moved, because every upward drag was undone.) Such a
 * block already shows Bloom's overflow warning, so the user knows about it. In that case
 * clampInlineImageOffset is what keeps the image somewhere the user can reach, by keeping the
 * whole wrapper inside the block's content.
 *
 * The allowance covers rounding in the layout, which would otherwise look like overflow caused
 * by the move. It applies at the start of the drag too: a move or resize that used the allowance
 * leaves a pixel of overflow, and the next gesture must not take that for a block that already
 * overflowed, or it would have no limit at all.
 */
export function shouldRevertInlineImageMove(
    startOverflowLayoutPx: number,
    currentOverflowLayoutPx: number,
): boolean {
    if (startOverflowLayoutPx > kOverflowRoundingAllowanceLayoutPx)
        return false;
    return currentOverflowLayoutPx > kOverflowRoundingAllowanceLayoutPx;
}

/**
 * The value to write to --inline-image-offset. It is rounded to whole pixels. It is never
 * negative, because the image cannot sit above the top of its block. It is no larger than
 * maxLayoutPx, which is how far down the image can start and still fit inside the block. A
 * maximum of zero or less is a valid value: it means the image already fills the block, so it
 * stays at the top. Pass undefined when there is no box to measure against (nothing is laid
 * out), and then only the lower limit applies.
 */
export function clampInlineImageOffset(
    offsetLayoutPx: number,
    maxLayoutPx?: number,
): number {
    const rounded = Math.round(offsetLayoutPx);
    // Negatives and NaN both land here.
    if (!(rounded > 0)) return 0;
    if (maxLayoutPx !== undefined)
        // Rounded down, because a maximum rounded up would let the image hang up to half a pixel
        // below the block, and Bloom marks a block as overflowing by any amount.
        return Math.min(rounded, Math.max(0, Math.floor(maxLayoutPx)));
    return rounded;
}

/**
 * Scales an offset measured in a block of one height to a block of another height, so that a
 * picture two thirds of the way down its text stays two thirds of the way down. The result is
 * in whole pixels and never negative. The offset is unchanged when either height is zero or
 * missing (nothing is laid out, or the block size the offset was measured against was never
 * recorded).
 *
 * Scaling alone does not always keep the text inside the block. The text beside a float
 * rewraps when the block changes width, so a scaled offset can still leave the block with more
 * text than it can show. adjustInlineImageOffsetsIfBlockSizeChanged reduces the offset
 * afterwards when that happens and a smaller offset lets the block fit its text, as a drag
 * would.
 */
export function computeInlineImageOffsetForNewBlockHeight(
    offsetLayoutPx: number,
    oldBlockHeightLayoutPx: number,
    newBlockHeightLayoutPx: number,
): number {
    if (!(oldBlockHeightLayoutPx > 0) || !(newBlockHeightLayoutPx > 0))
        return clampInlineImageOffset(offsetLayoutPx);
    return clampInlineImageOffset(
        (offsetLayoutPx * newBlockHeightLayoutPx) / oldBlockHeightLayoutPx,
    );
}

/** Keeps a width within the range that leaves both the image and the text usable. */
export function clampInlineImageWidthPercent(percent: number): number {
    return Math.min(
        kMaxInlineImageWidthPercent,
        Math.max(kMinInlineImageWidthPercent, percent),
    );
}

/**
 * The width, as a percentage of the editable, that dragging a corner handle has reached. Only
 * the horizontal movement counts, because the wrapper's aspect ratio sets the height.
 * horizontalSign says which direction makes the image bigger for the corner being dragged (see
 * getInlineImageHandleHorizontalSign). Assumes a positive editableWidthViewportPx; startResize
 * does not begin a resize without one.
 */
export function computeInlineImageWidthPercent(
    startWidthViewportPx: number,
    deltaXViewportPx: number,
    horizontalSign: number,
    editableWidthViewportPx: number,
): number {
    const widthViewportPx =
        startWidthViewportPx + horizontalSign * deltaXViewportPx;
    const percent = (widthViewportPx / editableWidthViewportPx) * 100;
    // One decimal place is finer than a pixel in any block Bloom lays out. Rounding keeps the
    // style attribute short, and that attribute is saved and copied to every language's copy.
    return clampInlineImageWidthPercent(Math.round(percent * 10) / 10);
}

/**
 * Which direction makes the image bigger when this corner is dragged. Dragging a right-hand
 * corner to the right, or a left-hand corner to the left, makes it bigger, whichever dock the
 * image is in.
 */
export function getInlineImageHandleHorizontalSign(
    corner: InlineImageHandleCorner,
): number {
    return corner === "ne" || corner === "se" ? 1 : -1;
}

/**
 * Whether a resize keeps the bottom of the picture where it is, so that the picture grows and
 * shrinks at the top. A top corner keeps the bottom and a bottom corner keeps the top, as the
 * corner opposite the one dragged stays put in most editors. A picture resting on the bottom of
 * its block keeps its bottom from every corner: kept at its top, it could only grow down, past the
 * bottom of the block, which a resize does not allow, so no corner could make it bigger
 * (BL-17374).
 */
export function inlineImageResizeKeepsBottom(
    corner: InlineImageHandleCorner,
    restsOnBottomOfBlock: boolean,
): boolean {
    return restsOnBottomOfBlock || corner === "nw" || corner === "ne";
}

// A gap this small between a picture and the bottom of its block, in layout pixels, is rounding,
// so the picture rests on the bottom. A drag down to the bottom rounds its offset down
// (clampInlineImageOffset), and so does a resize that keeps the bottom
// (computeInlineImageOffsetNoLowerThanAsked), so either can leave a gap of up to a layout pixel,
// which at a zoom above 100% is more than a pixel on the screen.
const kRestingOnBottomOfBlockLayoutPx = 1;

// How far from its wanted top, in viewport pixels, a picture can be and still count as there
// (restoreImagePositions).
const kSamePlaceViewportPx = 1;

// A hundredth of a pixel is floating point noise in a measurement, not a distance.
const kMeasurementNoisePx = 0.01;

/**
 * The offset, in whole layout pixels, that moves a picture deltaViewportPx down (or up, when
 * negative) from where it is, when its offset is now offsetLayoutPx. Unlike the rounding that a
 * drag uses (clampInlineImageOffset), this rounds so that the picture never ends up lower than
 * asked: a picture whose bottom a resize keeps on the bottom of its block would otherwise hang
 * part of a pixel below the block, and a resize does not let a picture hang further below its
 * block than it did (resizedPictureHangsFurtherBelowBlock). The offset is never negative, so a
 * picture that has grown up to the top of its block stays there and goes on growing down.
 */
export function computeInlineImageOffsetNoLowerThanAsked(
    offsetLayoutPx: number,
    deltaViewportPx: number,
    viewportPxPerLayoutPx: number,
): number {
    return Math.max(
        0,
        Math.floor(
            offsetLayoutPx +
                deltaViewportPx / viewportPxPerLayoutPx +
                kMeasurementNoisePx,
        ),
    );
}

// The side of the crop each handle changes, and the side opposite it.
const kCropSideOf: Record<
    InlineImageCropSide,
    { side: keyof IInlineImageCrop; opposite: keyof IInlineImageCrop }
> = {
    n: { side: "top", opposite: "bottom" },
    e: { side: "right", opposite: "left" },
    s: { side: "bottom", opposite: "top" },
    w: { side: "left", opposite: "right" },
};

/**
 * The crop, and the width as a percentage of the editable, that dragging one side handle has
 * reached. inwardViewportPx is how far the pointer has moved toward the middle of the picture
 * from where the drag began; a negative value uncrops. shownSizeViewportPx is the size, across
 * the handle's side, of the part of the picture that showed when the drag began: its height for
 * the top and bottom handles, its width for the others.
 *
 * As on a canvas, the picture does not change size: only the part that shows does. So cropping
 * from the left or right makes the image narrower on the page, and its width is worked out here.
 * cropOneSide, which a canvas picture's side handles use, does the cropping, in percentages of
 * the picture. A crop cannot go past the edge of the picture, or leave less than
 * kMinInlineImageCropKeptPercent of it, and the width stays within the limits a corner resize
 * keeps to.
 */
export function computeInlineImageSideCrop(
    startCrop: IInlineImageCrop,
    handle: InlineImageCropSide,
    inwardViewportPx: number,
    shownSizeViewportPx: number,
    startWidthPercent: number,
): { crop: IInlineImageCrop; widthPercent: number } {
    const { side, opposite } = kCropSideOf[handle];
    const keptAtStart = 100 - startCrop[side] - startCrop[opposite];
    const inward = (inwardViewportPx * keptAtStart) / shownSizeViewportPx;
    const horizontal = handle === "e" || handle === "w";
    // How wide the image is on the page, as a percentage of the editable, for each percent of
    // the picture's width that shows.
    const widthPerKept = startWidthPercent / keptAtStart;
    const { elementWidth, elementHeight, box } =
        inlineImageCropToBox(startCrop);
    const result = cropOneSide(
        handle,
        // cropOneSide measures right and down; the top and left handles move inward that way.
        handle === "n" || handle === "w" ? inward : -inward,
        elementWidth,
        elementHeight,
        box,
        horizontal
            ? Math.max(
                  kMinInlineImageCropKeptPercent,
                  kMinInlineImageWidthPercent / widthPerKept,
              )
            : kMinInlineImageCropKeptPercent,
        horizontal ? kMaxInlineImageWidthPercent / widthPerKept : undefined,
    );
    const kept = horizontal ? result.width : result.height;
    // Adding zero turns -0 into 0, which would otherwise be written as "-0".
    const cut = Math.round((100 - startCrop[opposite] - kept) * 100) / 100 + 0;
    const widthPercent = horizontal
        ? Math.round(widthPerKept * (100 - startCrop[opposite] - cut) * 10) / 10
        : startWidthPercent;
    return { crop: { ...startCrop, [side]: cut }, widthPercent };
}

/**
 * The crop after the move-crop handle has moved the picture by (deltaX, deltaY) inside the part
 * that shows. The part that shows keeps its size, so the image does not change on the page. The
 * picture stops at its edges, as on a canvas: clampCropPosition is the rule a canvas picture
 * uses.
 */
export function computeInlineImageMovedCrop(
    startCrop: IInlineImageCrop,
    deltaXViewportPx: number,
    deltaYViewportPx: number,
    shownWidthViewportPx: number,
    shownHeightViewportPx: number,
): IInlineImageCrop {
    const { box } = inlineImageCropToBox(
        startCrop,
        (shownWidthViewportPx * 100) / (100 - startCrop.left - startCrop.right),
        (shownHeightViewportPx * 100) /
            (100 - startCrop.top - startCrop.bottom),
    );
    const position = clampCropPosition(
        shownWidthViewportPx,
        shownHeightViewportPx,
        box.left + deltaXViewportPx,
        box.top + deltaYViewportPx,
        box.width,
        box.height,
        // Rotate Right is not offered for an inline image.
        0,
    );
    return inlineImageCropFromBox(shownWidthViewportPx, shownHeightViewportPx, {
        ...box,
        ...position,
    });
}

/**
 * Which sides of the picture are cropped, for marking the side handles. It asks getCroppedSides,
 * the same function the canvas uses.
 */
export function getInlineImageCroppedSides(crop: IInlineImageCrop): {
    n: boolean;
    e: boolean;
    s: boolean;
    w: boolean;
} {
    const { elementWidth, elementHeight, box } = inlineImageCropToBox(crop);
    return getCroppedSides(
        elementWidth,
        elementHeight,
        box.left,
        box.top,
        box.width,
        box.height,
        0,
        // These are percentages of the picture, and a stored crop is rounded to a hundredth
        // of a percent, so a side that is cut at all is cut by at least 0.01. A slop well
        // below that still ignores floating-point error in the arithmetic.
        0.001,
    );
}

/** The dock an existing wrapper is in. */
export function getInlineImageDock(wrapper: HTMLElement): InlineImageDock {
    const found = kInlineImageDockClasses.find((dockClass) =>
        wrapper.classList.contains(dockClass),
    ) as InlineImageDock | undefined;
    // The fallback is the dock a new inline image gets (see makeInlineImageWrapper). Only
    // hand-edited HTML could give a wrapper no dock class at all.
    return found ?? kInlineImageRightClass;
}

/**
 * Selects this inline image. The wrapper gets kInlineImageSelectedClass, which gives it the
 * move cursor, and the resize handles and the toolbar appear on it. Only one inline image can be selected
 * at a time, so this deselects any other first.
 */
export function selectInlineImage(wrapper: HTMLElement): void {
    deselectAllInlineImages(wrapper.ownerDocument);
    wrapper.classList.add(kInlineImageSelectedClass);
    addHandles(wrapper);
    showInlineImageContextControls(wrapper);
}

/**
 * Deselects every inline image in the document, removing the handles and the toolbar. Removing
 * kInlineImageSelectedClass matters for more than appearance, because the wrapper it is on is
 * saved with the book; see cleanupInlineImageInteractions.
 */
export function deselectAllInlineImages(doc: Document): void {
    Array.from(doc.querySelectorAll("." + kInlineImageSelectedClass)).forEach(
        (wrapper) => wrapper.classList.remove(kInlineImageSelectedClass),
    );
    Array.from(
        doc.querySelectorAll("." + kInlineImageHandleFrameClass),
    ).forEach((frame) => frame.remove());
    removeInlineImageContextControls(doc);
}

// How many times fitInlineImageOffsetsToBlock may reduce an offset. Each pass reduces it by
// exactly the amount the block now overflows by, which is often enough. But moving a picture up
// rewraps the text beside it, so the overflow after a pass can be anything, even more than
// before it. The extra passes are for that.
const kMaxOffsetFitPasses = 4;

/**
 * Works out every inline image's offset again for the size its block is now, and records that
 * size as the one the offsets are now measured against. Call it when the page is set up, after
 * each language's copy has been made to match.
 *
 * The offset is a distance in pixels (see kInlineImageOffsetBasedOnAttr). A drag writes it, and
 * so does this function. A drag undoes any move that would leave the block with more text than
 * it can show. Without this function, nothing would change the offset when the block itself
 * changes size.
 * Showing the book at a shorter page size would then cause the problem the drag prevents: the
 * picture stays the same distance below the start of the text, and the lines after it are
 * pushed off the end of the block. Bloom does not warn about it either, because it does not
 * count a block it has allowed to scroll as overflowing. With the picture near the bottom of
 * the text on an A5 Portrait page, changing the book to A5 Landscape pushed eleven lines off
 * the end.
 *
 * Moving the pictures up cannot always fix that. A block that has shrunk a lot may not hold its
 * text even with every offset at zero, or even with no picture at all. Then the pictures keep
 * their scaled offsets (see fitInlineImageOffsetsToBlock), and the rest is for the user to fix.
 *
 * Only the editable the reader sees is laid out. The others are display:none and measure zero.
 * So this measures that one, and syncInlineImagesFromEditable copies the result to the rest.
 */
export function adjustInlineImageOffsetsIfBlockSizeChanged(
    container: HTMLElement,
): void {
    getTranslationGroupsWithInlineImages(container).forEach((group) => {
        const editable = getFirstVisibleEditable(group);
        if (!editable || !(editable.clientHeight > 0)) return;
        const wrappers = getInlineImagesInEditable(editable);
        const measuredAgainst = wrappers.map((wrapper) =>
            getInlineImageOffsetBasedOn(wrapper),
        );
        // An image with no recorded block size was saved before Bloom recorded one. There is
        // nothing to scale its offset from, so it keeps the offset it has, and the block's
        // current size is recorded for it below.
        //
        // A change of width counts as a change, as a change of height does. Only the height is
        // used to scale the offset, because the offset is a vertical distance. But a narrower
        // block wraps the same text into more lines, so the text below the picture can now run
        // off the end. The block's size is recorded again below in every case, so a width
        // change not acted on here would be recorded as the size the offset was measured
        // against, and would never be noticed.
        const changed = wrappers.some(
            (wrapper, i) =>
                measuredAgainst[i] !== undefined &&
                (measuredAgainst[i]!.heightLayoutPx !== editable.clientHeight ||
                    measuredAgainst[i]!.widthLayoutPx !== editable.clientWidth),
        );
        wrappers.forEach((wrapper, i) => {
            const before = measuredAgainst[i];
            if (!before) return;
            setInlineImageOffset(
                wrapper,
                computeInlineImageOffsetForNewBlockHeight(
                    getInlineImageOffsetLayoutPx(wrapper),
                    before.heightLayoutPx,
                    editable.clientHeight,
                ),
            );
        });
        if (changed) fitInlineImageOffsetsToBlock(editable, wrappers);
        wrappers.forEach((wrapper) =>
            recordInlineImageOffsetBasedOn(wrapper, editable),
        );
        if (changed) syncInlineImagesFromEditable(editable);
    });
}

// Reduces the offset of the lowest picture that has a positive offset, by the amount the block
// now overflows by. The offset is space above a picture, so the text after the lowest picture
// is what has gone off the end of the block. If the block still overflows with the offset at
// zero, it has more text than it can hold wherever the pictures are. That is for the user to
// fix, and a drag gives the same result when the largest offset it may use is zero.
//
// Moving a picture up changes which lines are full width and which are beside the picture, so
// a pass can leave more text off the end than there was before it. So this keeps the offsets
// that left the least overflow, which may be the ones it started with.
//
// If no pass gets the text to fit, this puts back the offsets it started with. Then the block
// has more text than it can hold wherever the picture is, and moving the picture up gains only
// part of a line while taking it away from where the person put it.
function fitInlineImageOffsetsToBlock(
    editable: HTMLElement,
    wrappers: HTMLElement[],
): void {
    const measureOverflow = () => measureBlockOverflowLayoutPx(editable);
    const readOffsets = () => wrappers.map(getInlineImageOffsetLayoutPx);
    const startingOffsets = readOffsets();
    let best = {
        overflowLayoutPx: measureOverflow(),
        offsets: startingOffsets,
    };
    for (let pass = 0; pass < kMaxOffsetFitPasses; pass++) {
        if (best.overflowLayoutPx <= 0) break;
        const overflowLayoutPx = measureOverflow();
        const wrapper = [...wrappers]
            .reverse()
            .find((each) => getInlineImageOffsetLayoutPx(each) > 0);
        if (!wrapper) break;
        setInlineImageOffset(
            wrapper,
            clampInlineImageOffset(
                getInlineImageOffsetLayoutPx(wrapper) - overflowLayoutPx,
            ),
        );
        const now = measureOverflow();
        if (now < best.overflowLayoutPx) {
            best = { overflowLayoutPx: now, offsets: readOffsets() };
        }
    }
    const offsets = best.overflowLayoutPx <= 0 ? best.offsets : startingOffsets;
    wrappers.forEach((wrapper, i) => setInlineImageOffset(wrapper, offsets[i]));
}

function setInlineImageOffset(
    wrapper: HTMLElement,
    offsetLayoutPx: number,
): void {
    wrapper.style.setProperty(kInlineImageOffsetVar, `${offsetLayoutPx}px`);
}

export function setupInlineImageInteractions(container: HTMLElement): void {
    // Setting up again ends any drag or resize, because its state may point at elements that
    // are no longer in the page.
    stopEdgeScrollTimer(dragState);
    releaseGesturePointer(getGestureState());
    dragState = undefined;
    resizeState = undefined;
    cropState = undefined;
    const doc = container.ownerDocument;
    if (documentsWithInlineImageListeners.has(doc)) return;
    documentsWithInlineImageListeners.add(doc);
    // These listen in the capture phase. CKEditor manages the editables, and these events have
    // to reach this code even if a handler closer to the target stops them.
    doc.addEventListener("pointerdown", onPointerDown, true);
    doc.addEventListener("mousedown", onMouseDown, true);
    doc.addEventListener("focusin", onFocusIn);
    doc.addEventListener("keydown", onSelectAllKeyDown, true);
    // inlineImages.ts sends this event when an undo or redo replaces the wrappers, and afterwards the
    // selection has to be updated. It bubbles, so one listener on the document covers the page.
    doc.addEventListener(kInlineImagesRestoredEvent, onInlineImagesRestored);
    // See aiImageEditingIsAvailable. It is fetched here because the menu is built
    // synchronously when the user right-clicks, long after this promise resolves.
    void getFeatureStatusAsync("AiImageEditing").then((status) => {
        aiImageEditingIsAvailable = status?.visible ?? false;
    });
}

// Ctrl+A in a text block that holds an inline image. Left to the browser, Ctrl+A in a block
// whose first child is a picture (contenteditable=false) with its image showing leaves a
// collapsed selection at the end of the text, so Ctrl+A then Delete deletes nothing. (With the
// placeholder, whose img is hidden, the browser selects the text.) So this selects the block's
// text itself, from the start of its first child that is not a picture to the end of its last
// one. The pictures docked at the start and at the bottom stay out of the selection, so Ctrl+A
// then Delete clears the text and keeps them, as it does when the browser selects the text.
// It does not stop the event, so the other key handlers still see it.
function onSelectAllKeyDown(event: KeyboardEvent): void {
    if (
        !event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        !(event.key === "a" || event.key === "A" || event.keyCode === 65)
    )
        return;
    const editable = (event.target as Element).closest?.(
        ".bloom-editable",
    ) as HTMLElement | null;
    if (!editable) return;
    const text = Array.from(editable.children).filter(
        (child) => !child.classList.contains(kInlineImageClass),
    );
    if (text.length === editable.children.length || text.length === 0) return;
    event.preventDefault();
    const range = editable.ownerDocument.createRange();
    range.setStartBefore(text[0]);
    range.setEndAfter(text[text.length - 1]);
    const selection = editable.ownerDocument.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
}

/**
 * Ends any drag or resize and deselects the inline images, before the page is saved (Cleanup
 * in bloomEditing.ts calls this). The handles are bloom-ui and would be removed anyway, but
 * kInlineImageSelectedClass is on the wrapper itself, which is saved, so it has to be removed
 * here.
 */
export function cleanupInlineImageInteractions(): void {
    stopEdgeScrollTimer(dragState);
    releaseGesturePointer(getGestureState());
    dragState = undefined;
    resizeState = undefined;
    cropState = undefined;
    document.body.classList.remove(kInlineImageDraggingClass);
    deselectAllInlineImages(document);
}

// --- the commands ------------------------------------------------------------

// An existing inline image gets the standard image menu. It comes from the same "image" section
// of canvasControlRegistry that the canvas element menu uses, filtered by the same availability
// rules, so an image offers the same commands with the same wording wherever the user finds
// one. This configuration lists only the differences, which are the commands that cannot apply
// to an image inside a text block. "Expand image to fill space" needs no entry, because its
// usual rule already limits it to background images.
const inlineImageControlConfiguration: ICanvasElementControlConfiguration = {
    // An inline image is not a canvas element, but the commands do act on an image, and the
    // code that builds the menu does not look at the type.
    type: "image",
    menuSections: ["image", "imageArrangement"],
    // The same toolbar that an image on a canvas gets (imageCanvasElementControls), so that a
    // picture offers the same buttons wherever the user finds one. "expandToFillSpace" does not
    // need to be excluded, because its own rule already limits it to background images.
    toolbar: [
        "missingMetadata",
        "chooseImage",
        "pasteImage",
        "expandToFillSpace",
        "spacer",
        "delete",
    ],
    toolPanel: [],
    availabilityRules: {
        ...imageAvailabilityRules,
        // These two make the image the page's background image or the source of the book's
        // thumbnail. An image inside a text block cannot be either.
        becomeBackground: "exclude",
        imageFieldType: "exclude",
        // Duplicate copies a canvas element, and this is not one. To add another picture to the
        // block, the user chooses Insert Image from the text's right-click menu.
        duplicate: "exclude",
        // A quarter turn swaps the picture's width and height, and the way an inline image's
        // size and wrapping are calculated does not allow for that. Flip and Reset Image are
        // offered, and withInlineImageTransforms makes them act on this image's own picture.
        rotateRight: "exclude",
    },
};

// Whether the experimental "Edit with AI" feature is on. The availability rules need to know
// this synchronously when the user right-clicks, but the status comes from the C# side, so it
// is fetched when the page is set up and kept here.
let aiImageEditingIsAvailable = false;

/** What a menu item calls to close the menu it is on. See IControlRuntime.closeMenu. */
export type CloseMenuFunction = (launchingDialog?: boolean) => void;

/**
 * The commands to offer for what the user right-clicked, in the form TextContextMenu renders.
 * For an existing image this is the standard image menu (see inlineImageControlConfiguration
 * above) plus Delete. For a text block that can take inline images it is Insert Image. The
 * commands call closeMenu to close the menu they were chosen from. The default does nothing,
 * for tests that only look at the items.
 */
export function buildInlineImageMenuItems(
    target: InlineImageActionTarget,
    closeMenu: CloseMenuFunction = () => {},
): IMenuItemWithSubmenu[] {
    if (target.kind === "add") {
        return [
            {
                l10nId: "EditTab.InlineImage.InsertImage",
                english: "Insert Image",
                icon: React.createElement(InsertImageIcon, null),
                onClick: () => {
                    closeMenu();
                    addInlineImage(target.translationGroup);
                },
            },
        ];
    }
    if (target.kind === "existing") {
        const runtime: IControlRuntime = { closeMenu };
        const ctx: IControlContext = {
            ...buildCanvasElementControlRegistryContext(target.wrapper),
            aiImageEditingAvailable: aiImageEditingIsAvailable,
            // That looks for a crop on the img, where a canvas picture keeps it.
            isCropped: inlineImageIsCropped(target.wrapper),
        };
        const imageSections = getMenuSections(
            inlineImageControlConfiguration,
            ctx,
            runtime,
        ).map((section) =>
            convertControlMenuRows(
                withInlineImageSync(
                    section
                        .map(
                            (item) =>
                                item.menuRow &&
                                withInlineImageTransforms(
                                    item.menuRow,
                                    item.control.id,
                                    target.wrapper,
                                ),
                        )
                        .filter((row): row is IControlMenuRow => !!row),
                    target,
                ),
                ctx,
                runtime,
            ),
        );
        return joinMenuSectionsWithSingleDividers([
            ...imageSections,
            [
                // The same words and icon as Delete on the canvas element menu, with a
                // different action. Deleting an inline image means removing this image's copy
                // from every language's editable, and the canvas element manager that the
                // registry's delete command calls knows nothing about that.
                {
                    l10nId: "Common.Delete",
                    english: "Delete",
                    icon: React.createElement(DeleteIcon, null),
                    onClick: () => {
                        closeMenu();
                        removeInlineImageCommand(target.wrapper);
                    },
                },
            ],
        ]);
    }
    return [];
}

// The registry's Flip and Reset Image act on the canvas element manager's active element, and
// an inline image is never that. This makes them act on the wrapper's own picture instead,
// using the same functions the canvas element manager calls. Like the other commands, they then
// go through withInlineImageSync, which copies the change to the other languages and records
// the undo entry. Every other row is returned unchanged.
function withInlineImageTransforms(
    row: IControlMenuRow,
    controlId: string,
    wrapper: HTMLElement,
): IControlMenuRow {
    // The img is looked up when the command runs, because choosing a new picture may replace
    // it.
    const picture = () => wrapper.querySelector("img") as HTMLImageElement;
    switch (controlId) {
        case "flipImage":
            return {
                ...row,
                subMenuItems: row.subMenuItems!.map((subRow) => ({
                    ...subRow,
                    onSelect: () => {
                        flipImageContent(picture(), flipAxisOf(subRow));
                        // The crop describes the picture as it is seen, so a mirror swaps
                        // two of its sides; see inlineImageCrop.ts.
                        mirrorInlineImageCrop(wrapper, flipAxisOf(subRow));
                        updateInlineImageCropHandles(wrapper);
                    },
                })),
            };
        case "resetImage":
            // As on a canvas, Reset Image takes away the crop as well as the flip.
            return {
                ...row,
                onSelect: () => {
                    clearImageContentTransform(picture());
                    clearInlineImageCrop(wrapper);
                    refreshInlineImageAspectRatio(wrapper);
                    updateInlineImageCropHandles(wrapper);
                },
            };
        default:
            return row;
    }
}

// Which way one of the Flip submenu's rows mirrors the picture.
function flipAxisOf(row: IControlMenuRow): FlipAxis {
    switch (row.l10nId) {
        case "EditTab.Image.FlipHorizontal":
            return "horizontal";
        case "EditTab.Image.FlipVertical":
            return "vertical";
        default:
            throw new Error(
                `Unexpected row in the Flip submenu: ${row.l10nId}`,
            );
    }
}

// The registry's commands were written for images in canvas elements, so they change only the
// img they are given, which for an inline image is one language's copy. Ending every command
// with syncInlineImagesFromEditable copies the change onto the other languages' copies, the
// undo entry is committed, and then overflow is checked again, as at the end of a drag. Commands that change the picture
// itself go through changeImageInfo, which already copies it (see handleInlineImageChanged),
// so for them this repeats a copy of markup that has not changed, which does no harm. Commands
// that change the img where it is, such as the transparency submenu, rely on this alone.
function withInlineImageSync(
    rows: IControlMenuRow[],
    target: InlineImageActionTarget & { kind: "existing" },
): IControlMenuRow[] {
    return rows.map((row) => ({
        ...row,
        subMenuItems: row.subMenuItems
            ? withInlineImageSync(row.subMenuItems, target)
            : undefined,
        onSelect: async (rowCtx, rowRuntime) => {
            // The registry's commands know nothing about inline image undo, so the undo entry
            // has to be recorded here. Otherwise ctrl+z after making an image transparent would
            // take back whatever came before, such as putting the picture there. The undo is
            // prepared before the command and committed after it, because the command may be
            // asynchronous and may end up changing nothing. The commit comes after the sync,
            // because the entry checks, before it undoes, that every language's copy is as the
            // commit recorded it.
            prepareInlineImageUndo(target.wrapper, row.l10nId);
            await row.onSelect(rowCtx, rowRuntime);
            syncInlineImagesFromEditable(target.editable);
            if (commitPendingInlineImageUndo(target.wrapper))
                restartTypingHistories(target.translationGroup);
            refreshOverflow(target.translationGroup);
        },
    }));
}

// Adds an inline image to the block, selected and holding a placeholder. It does not open the
// image chooser. The user often wants to move the image into place before picking a picture,
// and a dialog that opened by itself would get in the way of that. The picture is chosen
// later, with "Change image" on the image's menu. insertInlineImage records its own undo entry
// and puts a copy in every editable of the group, so nothing has to be copied here.
// A paste (inlineImagePaste.ts) already has its picture, and passes `setUpPicture` to put it in;
// see insertInlineImage.
export function addInlineImage(
    translationGroup: HTMLElement,
    setUpPicture?: (img: HTMLElement) => void,
): void {
    const wrapper = insertInlineImage(translationGroup, setUpPicture);
    updateProtectedPictureCounts(translationGroup);
    restartTypingHistories(translationGroup);
    selectInlineImage(wrapper);
    refreshOverflow(translationGroup);
}

// removeInlineImage records its own undo entry and removes this image's copy, found by its
// data-bloom-inline-image-id, from every language's editable. Other inline images stay where
// they are. Removing an image above another frees the space it took up, which would make the
// lower image jump upward, so this function moves the lower images back to where they were.
// (John: moving one image must not move the others.) That happens in the callback
// removeInlineImage runs before it records the entry, so one Undo takes back both.
function removeInlineImageCommand(wrapper: HTMLElement): void {
    const translationGroup = wrapper.closest(
        ".bloom-translationGroup",
    ) as HTMLElement;
    const editable = wrapper.closest(".bloom-editable") as HTMLElement;
    const survivors = getFloatingWrappersIn(editable).filter(
        (other) => other !== wrapper,
    );
    const keptTops = new Map(
        survivors.map((other) => [other, getImageBox(other).top]),
    );
    removeInlineImage(wrapper, () =>
        keepSurvivorsInPlace(editable, survivors, keptTops),
    );
    updateProtectedPictureCounts(translationGroup);
    restartTypingHistories(translationGroup);
    // The toolbar is a div on the body (see kInlineImageContextControlsId), so removing the
    // picture does not remove it. Without this it would stay on screen under a picture that is
    // gone, offering commands for it.
    deselectAllInlineImages(editable.ownerDocument);
    refreshOverflow(translationGroup);
}

// BloomField undoes a Ctrl+A then Delete that removes a picture, by comparing how many pictures each
// block has with how many it should have. Inserting and deleting a picture, and undoing or redoing
// either, change that number on purpose, so each of them records the new number here. Otherwise a
// picture inserted after the page was set up would not be protected, and the next keystroke after
// a deliberate delete would put the picture back.
function updateProtectedPictureCounts(translationGroup: HTMLElement): void {
    getEditables(translationGroup).forEach((editable) =>
        BloomField.UpdateProtectedElementCount(editable),
    );
}

// Selecting a picture adds its resize handles inside the editable and marks its wrapper with
// kInlineImageSelectedClass. CKEditor's undo snapshots are the editable's HTML, so to CKEditor a
// change of selection looked like an edit: an undo of typing first spent a step taking the
// handles away, and only the next one reached the typing. This takes both out of every
// snapshot of an editable that holds an inline image. Other bloom-ui stays, such as the format
// button, which CKEditor's undo would otherwise remove from the page.
//
// It listens after the editable's own getSnapshot listener (priority 10), which fills in the
// HTML. Every such snapshot goes through the same parse and serialize, selected or not, so two
// snapshots of the same content compare as equal.
//
// When CKEditor's Undo or Redo of typing puts back one of these snapshots, the editable's
// pictures are replaced by copies that are not selected. If the selected picture was one of
// them, the toolbar would stay on screen with commands for a picture that is gone, so then the
// picture is deselected. This listens to the editor's loadSnapshot, after the editable's own
// listener (priority 10) has put the snapshot in. CKEditor fires afterUndo and afterRedo on its
// undo and redo commands, not on the editor, and the Undo button calls the undo manager
// directly, without the command; every one of those restores goes through loadSnapshot.
export function keepInlineImageSelectionOutOfCkeditorSnapshots(editor: {
    on(
        eventName: string,
        listener: (evt: { data?: unknown }) => void,
        scope?: unknown,
        listenerData?: unknown,
        priority?: number,
    ): void;
}): void {
    editor.on(
        "getSnapshot",
        (evt) => {
            if (typeof evt.data !== "string") return;
            if (!evt.data.includes(kInlineImageClass)) return;
            evt.data = removeInlineImageSelectionFromHtml(evt.data);
        },
        undefined,
        undefined,
        20,
    );
    const deselectIfSelectionWasReplaced = () => {
        if (!document.querySelector("." + kInlineImageSelectedClass))
            deselectAllInlineImages(document);
    };
    editor.on(
        "loadSnapshot",
        deselectIfSelectionWasReplaced,
        undefined,
        undefined,
        20,
    );
}

/** The editable's HTML without the selected picture's handles and selection class. */
export function removeInlineImageSelectionFromHtml(html: string): string {
    const template = document.createElement("template");
    template.innerHTML = html;
    template.content
        .querySelectorAll("." + kInlineImageHandleFrameClass)
        .forEach((frame) => frame.remove());
    template.content
        .querySelectorAll("." + kInlineImageSelectedClass)
        .forEach((wrapper) =>
            wrapper.classList.remove(kInlineImageSelectedClass),
        );
    return template.innerHTML;
}

// The parts of CKEditor's undo manager that restartTypingHistories uses.
interface ICkeditorUndoManager {
    // The snapshot of the editable that CKEditor last recorded; undefined until it records one.
    currentImage?: object;
    // Forgets every snapshot.
    reset: () => void;
    // Records `image` as a snapshot. `onContentOnly` makes it ignore a difference in the
    // selection alone, and an `autoFireChange` of false stops it firing "change".
    save: (
        onContentOnly: boolean,
        image: object,
        autoFireChange: boolean,
    ) => boolean;
    // Works out again whether there is anything to undo or redo.
    refreshState: () => void;
    // Counts the input events of the keys being pressed. On keyup, CKEditor treats any count
    // above zero as typing.
    editingHandler: { keyEventsStack: { resetInputs: () => void } };
}

// A CKEditor snapshot of the editable's content only (the second argument to CKEditor's undo
// Image). A full snapshot also records the selection as bookmarks, and doing that for editables
// that do not have the focus moved the selection and scrolled the page after every drag, so the
// next drag started from the wrong place.
function makeContentOnlySnapshot(editor: unknown): object {
    // Our CKEditor typings leave out the undo plugin.
    const undoPlugin = (
        CKEDITOR.plugins as unknown as {
            undo: {
                Image: new (editor: unknown, contentOnly: boolean) => object;
            };
        }
    ).undo;
    return new undoPlugin.Image(editor, true);
}

// CKEditor keeps its own undo history for each editable, as snapshots of its HTML. A picture
// change is not CKEditor's, but it changes every editable in the group, and an older snapshot
// would put the old picture back in one editable alone. So after a picture change, and after an
// undo or redo of one, each editable's history starts again from its current content. Ctrl+Z in
// that block then cannot take back typing done before the picture change. That comes back when
// typing moves onto the one undo stack (stage 3 of docs/retire-ckeditor/PLAN.md). A menu
// command, drag or resize that ends up changing nothing leaves the history alone.
//
// The new first snapshot fires no "change". If it did, trackCkeditorChanges
// (undo/ckeditorChanges.ts) would count the picture change as typing, which discards what the
// undo stack could redo, so Ctrl+Y after Ctrl+Z on a picture change would do nothing.
//
// CKEditor's count of typing in progress goes back to zero too. On every keyup, even of a bare
// modifier key, CKEditor records typing whenever that count is above zero, and an input event
// that came without a keydown (a spelling suggestion, a paste from the menu, a drop) leaves a
// count that no keyup clears.
//
// An editor that has not recorded a snapshot yet has no history to reset.
//
// The reader tools keep a history of the same kind for the block that last had the focus, and use
// it in place of CKEditor's while one of their markup tools is selected, so it starts again too.
function restartTypingHistories(translationGroup: HTMLElement): void {
    getToolboxBundleExports()?.restartReaderToolsHistoryIn(translationGroup);
    getEditables(translationGroup).forEach((editable) => {
        const editor = (
            editable as HTMLElement & {
                bloomCkEditor?: { undoManager?: ICkeditorUndoManager };
            }
        ).bloomCkEditor;
        const undoManager = editor?.undoManager;
        if (!undoManager?.currentImage) return;
        undoManager.reset();
        undoManager.save(true, makeContentOnlySnapshot(editor), false);
        undoManager.refreshState();
        undoManager.editingHandler.keyEventsStack.resetInputs();
    });
}

// Moves the images left in the editable after a delete back to where they were before it
// (keptTops), and copies their corrected offsets to the other languages.
function keepSurvivorsInPlace(
    editable: HTMLElement,
    survivors: HTMLElement[],
    keptTops: Map<HTMLElement, number>,
): void {
    if (editable.getBoundingClientRect().height > 0) {
        const viewportPxPerLayoutPx = getViewportPxPerLayoutPx(editable);
        // One pass in document order is enough: a float's position depends only on the floats
        // before it in the DOM, and those are already back in place.
        survivors.forEach((other) => {
            if (!other.isConnected) return;
            const wanted = keptTops.get(other);
            if (wanted === undefined) return;
            const current = getImageBox(other).top;
            if (Math.abs(wanted - current) <= 1) return;
            nudgeInlineImageOffset(
                other,
                wanted - current,
                viewportPxPerLayoutPx,
            );
        });
        // The offsets above were corrected in this editable, so copy them to the other
        // languages.
        syncInlineImagesFromEditable(editable);
    }
}

// --- the toolbar -------------------------------------------------------------

// The toolbar under the selected picture is the same component a canvas element uses
// (CanvasElementContextControls), given this module's control configuration and menu, so the
// buttons, their icons and their wording are the same as for an image anywhere else in Bloom.
//
// It is rendered into its own div on the body. The body is outside the bloom-page, so the div
// is never saved, and the cleanup before saving never sees it. The canvas element's toolbar has
// its own div in the same place. They have different ids because different code shows and
// removes each one, and if one removed the other's, the bug would be hard to see.
export const kInlineImageContextControlsId = "inline-image-context-controls";

// Set on the toolbar while a drag or resize is in progress, so it does not follow the picture
// around. The canvas element's toolbar uses the same class name, and the same rule in
// editMode.less applies to both.
const kMovingClass = "moving";

/**
 * Shows the toolbar under this picture, or moves it there if it is already showing. This is
 * called whenever an inline image is selected, which is when the user expects the buttons:
 * right after Insert Image, and when the picture is clicked.
 */
export function showInlineImageContextControls(wrapper: HTMLElement): void {
    const doc = wrapper.ownerDocument;
    let root = doc.getElementById(kInlineImageContextControlsId);
    if (!root) {
        root = doc.createElement("div");
        root.setAttribute("id", kInlineImageContextControlsId);
        doc.body.appendChild(root);
    }
    renderInlineImageContextControls(wrapper, false);
}

// Renders the toolbar with its menu open or closed. The "..." button opens its menu this way:
// the component asks its parent to render it again with the menu in the state it wants.
function renderInlineImageContextControls(
    wrapper: HTMLElement,
    menuOpen: boolean,
): void {
    const root = wrapper.ownerDocument.getElementById(
        kInlineImageContextControlsId,
    );
    if (!root) return;
    renderRoot(
        React.createElement(CanvasElementContextControls, {
            canvasElement: wrapper,
            menuOpen,
            setMenuOpen: (open: boolean) =>
                renderInlineImageContextControls(wrapper, open),
            controlsForNonCanvasObject: buildInlineImageControls(wrapper),
        }),
        root,
    );
    positionInlineImageContextControls(wrapper);
}

// What CanvasElementContextControls needs in order to work on an inline image instead of a
// canvas element: which controls to offer, the same menu that right-clicking the picture
// gives, how to delete the picture, and the copying to the other languages that every command
// has to end with.
function buildInlineImageControls(
    wrapper: HTMLElement,
): IControlsForNonCanvasObject {
    const target = getInlineImageActionTarget(wrapper);
    return {
        configuration: inlineImageControlConfiguration,
        menuItems: buildInlineImageMenuItems(target, () =>
            renderInlineImageContextControls(wrapper, false),
        ),
        contextAdditions: {
            aiImageEditingAvailable: aiImageEditingIsAvailable,
            isCropped: inlineImageIsCropped(wrapper),
            deleteThisObject: () => removeInlineImageCommand(wrapper),
        },
        afterToolbarCommand: () => {
            if (target.kind !== "existing") return;
            syncInlineImagesFromEditable(target.editable);
            refreshOverflow(target.translationGroup);
            // A command can change the picture's shape, so the toolbar has to be moved back
            // under it. A command can also delete the picture, and then there is nothing to
            // move it under.
            if (wrapper.isConnected)
                positionInlineImageContextControls(wrapper);
        },
    };
}

/**
 * Centers the toolbar under the picture, or above it when below would put it past the bottom of
 * the window and above would not. The toolbar is not inside the scaled page, so it is given the
 * page's transform. Without that it would be drawn at 100% over a page drawn at some other zoom.
 */
export function positionInlineImageContextControls(wrapper: HTMLElement): void {
    const doc = wrapper.ownerDocument;
    const root = doc.getElementById(kInlineImageContextControlsId);
    if (!root) return;
    const scalingContainer = doc.getElementById("page-scaling-container");
    root.style.transform = scalingContainer?.style.transform ?? "";
    // Everything is measured before the toolbar is moved, so the measuring shares one layout.
    const image = getImageBox(wrapper);
    const measuredHeight = root.getBoundingClientRect().height;
    const viewportHeight = doc.documentElement.clientHeight;
    const editable = wrapper.closest(".bloom-editable") as HTMLElement | null;
    const viewportPxPerLayoutPx = editable
        ? getViewportPxPerLayoutPx(editable)
        : 1;
    // React may not have drawn the toolbar yet, the first time.
    const toolbarHeight =
        measuredHeight > 0
            ? measuredHeight
            : kEstimatedToolbarHeight * viewportPxPerLayoutPx;
    const topIfBelow = getTopClearOfEnclosingTablesChrome(
        image.top + image.height + kToolbarGap,
        wrapper,
        toolbarHeight,
    );
    const topIfAbove = image.top - kToolbarGap - toolbarHeight;
    const top = toolbarGoesAbove(
        false,
        topIfBelow,
        topIfAbove,
        toolbarHeight,
        viewportHeight,
    )
        ? topIfAbove
        : topIfBelow;
    root.style.left =
        image.left +
        doc.defaultView!.scrollX +
        image.width / 2 -
        (kToolbarBoxWidth / 2) * viewportPxPerLayoutPx +
        "px";
    root.style.top = top + doc.defaultView!.scrollY + "px";
    root.style.width = kToolbarBoxWidth + "px";
}

/**
 * Places the toolbar of the selected inline image, if there is one, beside its picture again,
 * after the page has moved within the document or the window has scrolled. See
 * selectionToolbars.ts.
 */
export function repositionSelectedInlineImageContextControls(
    doc: Document,
): void {
    const wrapper = doc.querySelector<HTMLElement>(
        "." + kInlineImageSelectedClass,
    );
    if (wrapper) positionInlineImageContextControls(wrapper);
}

/** Removes the toolbar. deselectAllInlineImages calls this. */
export function removeInlineImageContextControls(doc: Document): void {
    doc.getElementById(kInlineImageContextControlsId)?.remove();
}

// Hides the toolbar while a drag or resize is in progress, and shows it again afterward under
// wherever the picture ended up. A toolbar that moved along with a drag would get in the way.
function setInlineImageContextControlsMoving(
    doc: Document,
    moving: boolean,
): void {
    doc.getElementById(kInlineImageContextControlsId)?.classList.toggle(
        kMovingClass,
        moving,
    );
}

// --- the right-click menu, and the selection when inlineImages.ts replaces wrappers ---

/**
 * The inline image commands for the text block's right-click menu: the commands for what was
 * clicked, or an empty array if there are none. TextContextMenu calls this for every
 * right-click it handles, and an empty array tells it there are no inline image commands.
 *
 * When the click is on an existing image, this also selects it, on purpose. Selecting it shows
 * the user what the commands will act on. That is why the name ends in "ForClick": call it once
 * for each right-click, and not each time the menu renders.
 */
export function getInlineImageMenuItemsForClick(
    clickedElement: HTMLElement | undefined | null,
    closeMenu: CloseMenuFunction = () => {},
): IMenuItemWithSubmenu[] {
    const target = getInlineImageActionTarget(clickedElement);
    if (target.kind === "existing") selectInlineImage(target.wrapper);
    // A right-click anywhere else is not about a picture, and a picture left selected would
    // suggest the commands on the menu apply to it.
    else if (clickedElement)
        deselectAllInlineImages(clickedElement.ownerDocument);
    return buildInlineImageMenuItems(target, closeMenu);
}

// Undo and redo replace every wrapper in the group with a new element built from saved markup,
// which has no bloom-ui children. inlineImages.ts puts kInlineImageSelectedClass back on the
// restored wrapper in the editable that had it, and that wrapper needs its handles and toolbar
// set up again. The handles cannot have survived. The toolbar is a div on the body that was
// built for the element undo has just replaced, and still refers to it. If it were left alone
// it would offer Choose image, Copy image and Delete for an element that is no longer in the
// document, and it would stay where the old picture used to be.
//
// When no wrapper comes back selected, the toolbar has to be removed. That is what happens
// when an insert is undone: undo has removed the picture the toolbar belonged to.
function onInlineImagesRestored(event: Event): void {
    const translationGroup = event.target as HTMLElement | null;
    if (!translationGroup) return;
    updateProtectedPictureCounts(translationGroup);
    restartTypingHistories(translationGroup);
    const selected = translationGroup.querySelector(
        "." + kInlineImageClass + "." + kInlineImageSelectedClass,
    ) as HTMLElement | null;
    if (selected) selectInlineImage(selected);
    else deselectAllInlineImages(translationGroup.ownerDocument);
}

/**
 * A new picture has been put in an inline image: copies it to the other languages' editables
 * (handleInlineImageChanged), then selects the image again, because choosing the picture in the
 * image chooser can leave the focus back in the text, which deselects the image. A change of
 * picture keeps the same wrapper element, so this is the one the user chose a picture for.
 */
export function inlineImagePictureChanged(img: HTMLElement): void {
    handleInlineImageChanged(img);
    restartTypingHistories(
        img.closest(".bloom-translationGroup") as HTMLElement,
    );
    const wrapper = img.closest("." + kInlineImageClass) as HTMLElement | null;
    if (wrapper) selectInlineImage(wrapper);
}

// --- selection and gestures --------------------------------------------------

interface IInlineImageDragState {
    wrapper: HTMLElement;
    editable: HTMLElement;
    // Measured once, when the drag starts. Switching to the bottom dock lays out the block
    // again, and the drag would be unusable if the dock boundaries moved during it. This is
    // the box that holds the block's content (computeBlockContentBox), which can be bigger than
    // the block's rectangle, so that the image can still be dragged into the part of an
    // overflowing block's text that is scrolled out of sight.
    editableContentBoxViewportPx: IBox;
    // Viewport pixels per layout pixel; see getViewportPxPerLayoutPx.
    viewportPxPerLayoutPx: number;
    // Where the image's center was in relation to the pointer when the drag began. The dock is
    // chosen from where the image is, and not from where the cursor is. Otherwise grabbing a
    // wide image near one edge would change its dock before it had moved at all.
    grabOffsetXViewportPx: number;
    grabOffsetYViewportPx: number;
    startXViewportPx: number;
    startYViewportPx: number;
    startOffsetLayoutPx: number;
    dock: InlineImageDock;
    started: boolean;
    // The top of every other floating image in the block when the drag began, measured from the
    // top of the block's content (see getImageTopsInContent). Moving one image must not move the
    // others, so after every move of the drag they are put back at these positions.
    neighborImageTopsInContent: Map<HTMLElement, number>;
    // How far the block overflowed before the drag began. At the end of each move,
    // shouldRevertInlineImageMove checks whether the move added overflow to the whole block,
    // because the dragged image can fit while pushing another image out. Floats cannot
    // overlap, so a full-width band dragged to another image's level pushes that image down.
    startOverflowLayoutPx: number;
    // The last position of the pointer, so that the timer started by startEdgeScrollTimer can
    // apply the user's move again when there is no new pointer event.
    lastPointViewportPx: { x: number; y: number };
    edgeScrollTimerId: number | undefined;
    // The pointer this gesture captured; see captureGesturePointer.
    pointerId: number;
}

interface IInlineImageResizeState {
    wrapper: HTMLElement;
    editable: HTMLElement;
    startXViewportPx: number;
    startWidthViewportPx: number;
    editableWidthViewportPx: number;
    horizontalSign: number;
    // How much the block overflowed when the resize began. See continueResize.
    startOverflowLayoutPx: number;
    // How far the picture reached below the bottom of its block when the resize began, or zero.
    // See resizedPictureHangsFurtherBelowBlock.
    startHangBelowBlockViewportPx: number;
    // The largest width, as a percentage of the editable, that this resize has found to fit (at
    // first the width the picture started at), and the smallest it has found not to fit
    // (Infinity until one fails). The picture is always left at fittingPercent after a move that
    // went too far. See continueResize.
    fittingPercent: number;
    tooBigPercent: number;
    started: boolean;
    // The pointer this gesture captured; see captureGesturePointer.
    pointerId: number;
    // Where every floating image, the resized one included, was when the resize began. A picture
    // that grows taller pushes down every float after it in the DOM, so each move puts them
    // back here. Measured from the top of the block's content; see getImageTopsInContent.
    imageTopsInContent: Map<HTMLElement, number>;
    // Set when the resize keeps the picture's bottom where it is (see getKeptBottom).
    keptBottom: IInlineImageKeptBottom | undefined;
    viewportPxPerLayoutPx: number;
}

// Where a resize that keeps the picture's bottom keeps it, and the range of tops it orders the
// picture by (computeInlineImageKeptBottomOrderTopRange).
interface IInlineImageKeptBottom {
    // Where the bottom of the wrapper is kept, measured like imageTopsInContent. It is a
    // wrapper's exact bottom, the edge that resizedPictureHangsFurtherBelowBlock measures; the
    // image box of a cropped picture is rounded to whole pixels (getImageBox).
    wrapperBottomInContent: number;
    orderTopRange: { min: number; max: number };
}

// A drag of one of the crop handles, or of the move-crop handle.
interface IInlineImageCropState {
    wrapper: HTMLElement;
    editable: HTMLElement;
    handle: InlineImageCropSide | "move";
    startXViewportPx: number;
    startYViewportPx: number;
    // Everything below is as it was when the drag began. Each move works out the crop again
    // from these, so rounding does not build up over a long drag.
    startCrop: IInlineImageCrop;
    startWidthPercent: number;
    startOffsetLayoutPx: number;
    // The part of the picture that showed.
    shownWidthViewportPx: number;
    shownHeightViewportPx: number;
    // Viewport pixels per layout pixel; see getViewportPxPerLayoutPx.
    viewportPxPerLayoutPx: number;
    started: boolean;
    // The pointer this gesture captured; see captureGesturePointer.
    pointerId: number;
}

let dragState: IInlineImageDragState | undefined;
let resizeState: IInlineImageResizeState | undefined;
let cropState: IInlineImageCropState | undefined;
let documentWithPointerListeners: Document | undefined;
const documentsWithInlineImageListeners = new WeakSet<Document>();

function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return; // TextContextMenu handles the right button
    const target = event.target as HTMLElement | null;
    if (!target) return;
    // A press outside the page, such as in the image's menu or toolbar or in the other
    // editing controls around the page, must not deselect the image. Otherwise choosing a
    // command would deselect the image the command is for.
    if (!target.closest(".bloom-page")) return;
    const cropHandle = target.closest(
        `.${kInlineImageSideHandleClass}, .${kInlineImageMoveCropHandleClass}`,
    ) as HTMLElement | null;
    if (cropHandle) {
        startCrop(event, cropHandle);
        return;
    }
    const handle = target.closest(
        "." + kInlineImageHandleClass,
    ) as HTMLElement | null;
    if (handle) {
        startResize(event, handle);
        return;
    }
    const wrapper = target.closest(
        "." + kInlineImageClass,
    ) as HTMLElement | null;
    if (!wrapper) {
        deselectAllInlineImages(target.ownerDocument);
        return;
    }
    const editable = wrapper.closest(".bloom-editable") as HTMLElement | null;
    if (!editable) return;
    selectInlineImage(wrapper);
    startDrag(event, wrapper, editable);
}

// Clicking the image selects it. The click must not also put the caret in the text or start
// selecting text, which is what the browser does with a press inside a contenteditable.
// Cancelling pointerdown does not reliably stop that, so this cancels mousedown as well.
function onMouseDown(event: MouseEvent): void {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("." + kInlineImageClass)) event.preventDefault();
}

// When the caret goes back into the text, the image is deselected. Focus moving into the
// image's menu, which is outside the page, does not deselect it.
function onFocusIn(event: FocusEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest(".bloom-page")) return;
    if (target.closest("." + kInlineImageClass)) return;
    // Focus moving into the editable that holds the selected image does not deselect it: that
    // is not the caret going back into the text. A press on the text itself deselects in
    // onPointerDown. (A click on the image does not move focus at all, because onMouseDown
    // cancels the mousedown; checked in WebView2 over CDP.)
    const selected = target.ownerDocument.querySelector(
        "." + kInlineImageSelectedClass,
    );
    if (selected && target.contains(selected)) return;
    deselectAllInlineImages(target.ownerDocument);
}

/**
 * Sends every event from this pointer to the wrapper until the button is released, wherever
 * the pointer goes in the meantime.
 *
 * A drag or resize has to end even when the button is released somewhere this module's
 * listeners cannot see. addPointerListeners puts them on the page's document, so a pointerup
 * delivered to another document (the toolbox iframe), to other parts of Bloom's window, or
 * outside the window never reaches onPointerEnd. Then the drag never ends. The timer started
 * by startEdgeScrollTimer keeps moving the picture to a pointer position that is no longer
 * updated, the body keeps kInlineImageDraggingClass so text cannot be selected, the toolbar
 * stays hidden, and the change is never copied to the other languages or given an undo point.
 * Capturing the pointer makes the browser deliver that pointerup here wherever it happens.
 *
 * No other drag in Bloom crosses from one document to another, which is why nothing else
 * captures the pointer.
 */
function captureGesturePointer(wrapper: HTMLElement, pointerId: number): void {
    wrapper.setPointerCapture(pointerId);
}

/**
 * Captures the pointer again if a move of the wrapper in the DOM released it. Taking an element out
 * of the document releases its pointer capture, even when it goes straight back in. A drag moves
 * the wrapper whenever it changes dock or the order of the floats, and tryBottomDock moves it on
 * every move in the middle third. A resize moves it when it changes the order of the floats
 * (applyResizeWidth).
 */
function keepGesturePointerCaptured(state: {
    wrapper: HTMLElement;
    pointerId: number;
}): void {
    if (!state.wrapper.hasPointerCapture(state.pointerId))
        captureGesturePointer(state.wrapper, state.pointerId);
}

/**
 * Releases the pointer capture. Every path that ends a drag or resize calls this, including
 * the two that discard the state without a pointerup (setting up the page again, and the
 * cleanup before saving). A wrapper that kept the capture would go on receiving all of the
 * pointer's events.
 */
function releaseGesturePointer(
    state: { wrapper: HTMLElement; pointerId: number } | undefined,
): void {
    if (!state) return;
    if (state.wrapper.hasPointerCapture(state.pointerId))
        state.wrapper.releasePointerCapture(state.pointerId);
}

function startDrag(
    event: PointerEvent,
    wrapper: HTMLElement,
    editable: HTMLElement,
): void {
    const imageBox = getImageBox(wrapper);
    const viewportPxPerLayoutPx = getViewportPxPerLayoutPx(editable);
    dragState = {
        wrapper,
        editable,
        editableContentBoxViewportPx: computeBlockContentBox(
            getBox(editable),
            editable.scrollHeight,
            editable.clientHeight,
            editable.scrollTop,
            viewportPxPerLayoutPx,
        ),
        viewportPxPerLayoutPx,
        grabOffsetXViewportPx:
            imageBox.left + imageBox.width / 2 - event.clientX,
        grabOffsetYViewportPx:
            imageBox.top + imageBox.height / 2 - event.clientY,
        startXViewportPx: event.clientX,
        startYViewportPx: event.clientY,
        startOffsetLayoutPx: getInlineImageOffsetLayoutPx(wrapper),
        dock: getInlineImageDock(wrapper),
        started: false,
        neighborImageTopsInContent: getImageTopsInContent(editable, wrapper),
        startOverflowLayoutPx: measureBlockOverflowLayoutPx(editable),
        lastPointViewportPx: { x: event.clientX, y: event.clientY },
        edgeScrollTimerId: undefined,
        pointerId: event.pointerId,
    };
    addPointerListeners(editable.ownerDocument);
    captureGesturePointer(wrapper, event.pointerId);
    startEdgeScrollTimer(dragState);
}

// How often the block scrolls further while the picture is held against one of its edges.
const kEdgeScrollIntervalMs = 50;

// Applies the user's current move again at intervals, so that holding the pointer still
// against an edge keeps moving the picture through the text. No pointer events arrive while
// the pointer is still, and a drag that acted only on movement would stop as soon as the user
// held the mouse still, which is what they do at an edge.
//
// It applies the whole move again. Scrolling only when the picture has left the screen does
// not work: the picture leaves the screen only because the offset moved it there, and the
// offset changes only when the move is applied, so neither would ever happen. A picture dragged
// to the top edge then stayed a line and a half below the start of the text, and nothing could
// move it. Applying the move again does no harm when nothing has to change: the offset is
// calculated from where the picture should end up, so the same pointer position gives the
// position the picture is already in.
function startEdgeScrollTimer(state: IInlineImageDragState): void {
    const view = state.editable.ownerDocument.defaultView;
    if (!view) return;
    state.edgeScrollTimerId = view.setInterval(() => {
        if (dragState !== state || !state.started) return;
        continueDrag(state, state.lastPointViewportPx);
    }, kEdgeScrollIntervalMs);
}

/**
 * Stops the interval that startEdgeScrollTimer started for a drag that is over. Every place
 * that discards dragState has to call this. The interval holds its own reference to the state,
 * and would otherwise go on applying the move from a pointer position that is no longer
 * updated, to elements that a page reload may have replaced.
 */
function stopEdgeScrollTimer(state: IInlineImageDragState | undefined): void {
    if (state?.edgeScrollTimerId === undefined) return;
    state.editable.ownerDocument.defaultView?.clearInterval(
        state.edgeScrollTimerId,
    );
    state.edgeScrollTimerId = undefined;
}

// jsdom reports every box as empty. In that case a drag uses the simple calculation from the
// pointer's movement that the drag tests check, and skips the measurements that need a real
// layout.
function isLayoutEmpty(state: IInlineImageDragState): boolean {
    return !(state.editableContentBoxViewportPx.height > 0);
}

/**
 * Applies a move of the pointer to the image being dragged.
 */
function continueDrag(
    state: IInlineImageDragState,
    pointViewportPx: { x: number; y: number },
): void {
    state.lastPointViewportPx = pointViewportPx;
    if (
        !beginGestureIfMoved(
            state,
            Math.abs(pointViewportPx.x - state.startXViewportPx),
            Math.abs(pointViewportPx.y - state.startYViewportPx),
        )
    )
        return;
    const imageCenterViewportPx = {
        x: pointViewportPx.x + state.grabOffsetXViewportPx,
        y: pointViewportPx.y + state.grabOffsetYViewportPx,
    };
    const dock = computeInlineImageDock(
        imageCenterViewportPx,
        state.editableContentBoxViewportPx,
    );
    if (isLayoutEmpty(state)) {
        applyMove(state, pointViewportPx, imageCenterViewportPx, dock);
        keepGesturePointerCaptured(state);
        return;
    }
    if (
        dock !== kInlineImageMiddleClass ||
        !tryBottomDock(state, pointViewportPx, imageCenterViewportPx)
    )
        applyMove(state, pointViewportPx, imageCenterViewportPx, dock);
    keepGesturePointerCaptured(state);
    scrollBlockToKeepDraggedImageInView(state);
}

/**
 * In the middle third, puts the dragged image in the bottom dock when its top would be within a
 * line below where the bottom dock puts it (see computeInlineImageDock). This tries the bottom
 * dock and reads where the image landed, so that it needs to know nothing about the dock's CSS:
 * that it clears the floats, its top margin, and that the image goes after the other images
 * already there. If the image is not caught, or the bottom dock does not fit, everything is put
 * back as it was and this returns false.
 */
function tryBottomDock(
    state: IInlineImageDragState,
    pointViewportPx: { x: number; y: number },
    imageCenterViewportPx: { x: number; y: number },
): boolean {
    const before = recordArrangement(state);
    if (
        !applyMove(
            state,
            pointViewportPx,
            imageCenterViewportPx,
            kInlineImageBottomClass,
        )
    )
        return false;
    const imageBox = getImageBox(state.wrapper);
    if (
        computeInlineImageDock(
            imageCenterViewportPx,
            state.editableContentBoxViewportPx,
            {
                imageTopViewportPx:
                    imageCenterViewportPx.y - imageBox.height / 2,
                bottomDockTopViewportPx: imageBox.top,
                lineHeightViewportPx: measureLineHeightViewportPx(state),
            },
        ) === kInlineImageBottomClass
    )
        return true;
    restoreArrangement(state, before);
    return false;
}

/**
 * Where the dragged image and the floating images are, so that a move can be undone.
 * reorderInFloatingCluster can move any of the floating wrappers in the DOM, so their order is
 * recorded. The next sibling records where the wrapper is when it is in the bottom dock, after
 * the text.
 */
interface IInlineImageArrangement {
    dock: InlineImageDock;
    offsetLayoutPx: number;
    nextSibling: Element | null;
    floatOrder: HTMLElement[];
}

function recordArrangement(
    state: IInlineImageDragState,
): IInlineImageArrangement {
    return {
        dock: state.dock,
        offsetLayoutPx: getInlineImageOffsetLayoutPx(state.wrapper),
        nextSibling: state.wrapper.nextElementSibling,
        floatOrder: getFloatingWrappersIn(state.editable),
    };
}

function restoreArrangement(
    state: IInlineImageDragState,
    arrangement: IInlineImageArrangement,
): void {
    state.editable.insertBefore(state.wrapper, arrangement.nextSibling);
    setInlineImageDock(state.wrapper, arrangement.dock);
    if (arrangement.floatOrder.length > 0)
        putFloatsInOrder(state.editable, arrangement.floatOrder);
    state.wrapper.style.setProperty(
        kInlineImageOffsetVar,
        `${arrangement.offsetLayoutPx}px`,
    );
    state.dock = arrangement.dock;
    restoreNeighborImagePositions(state);
}

/**
 * Moves the dragged image to the dock and position that a move of the pointer calls for. If that
 * makes the block overflow, the move is undone and this returns false.
 */
function applyMove(
    state: IInlineImageDragState,
    pointViewportPx: { x: number; y: number },
    imageCenterViewportPx: { x: number; y: number },
    dock: InlineImageDock,
): boolean {
    const degenerate = isLayoutEmpty(state);
    // Remember how things were at the start of this move, when everything fitted inside the
    // block. Each move either ends with everything fitting or is undone back to this, so every
    // move starts from an arrangement that fits.
    const before = recordArrangement(state);
    const blockBottomViewportPx =
        state.editableContentBoxViewportPx.top +
        state.editableContentBoxViewportPx.height;
    if (dock !== before.dock) {
        // setInlineImageDock also moves the wrapper between the start and the end of the
        // editable, which is the only difference in the DOM between the bottom dock and the
        // others.
        setInlineImageDock(state.wrapper, dock);
        state.dock = dock;
    }
    if (dock === kInlineImageBottomClass) {
        // The bottom dock is in normal flow at the end of the block, so it uses no offset. The
        // value stays in the style attribute, ready for when the image is dragged back up.
    } else {
        // Where the top of the image should end up, from the pointer and the grab offsets.
        const targetTopViewportPx =
            imageCenterViewportPx.y - getImageBox(state.wrapper).height / 2;
        // The DOM order of the floating wrappers is the images' order from top to bottom,
        // because each float starts below the earlier ones it has to clear. So dragging an
        // image above another one has to change their order. That frees the space above an
        // image whose offset padding would otherwise fill its side of the block from the top,
        // and it lets several images share one side.
        if (!degenerate) reorderInFloatingCluster(state, targetTopViewportPx);
        // Changing the dock or the order changes where the other images start, so put them
        // back where they were when the drag began before measuring anything for this wrapper.
        if (!degenerate) restoreNeighborImagePositions(state);
        // The maximum keeps the whole wrapper, offset padding and image, inside the block. An
        // offset that pushes the image past the bottom makes the block scroll. The offset is
        // measured from where the float would start without it, below any earlier float it
        // clears, so the room left is measured from the bottom of the wrapper as it is drawn
        // now. The distance from there to the block's bottom is how much more the current
        // offset may grow. The offset is padding inside the wrapper, so it does not move the
        // wrapper's top, and the limit holds for the new offset as exactly as for the current
        // one.
        let maxLayoutPx: number | undefined;
        const currentOffsetLayoutPx = getInlineImageOffsetLayoutPx(
            state.wrapper,
        );
        if (!degenerate) {
            const wrapperBottomViewportPx =
                state.wrapper.getBoundingClientRect().bottom;
            maxLayoutPx =
                currentOffsetLayoutPx +
                (blockBottomViewportPx - wrapperBottomViewportPx) /
                    state.viewportPxPerLayoutPx;
        }
        // In a real layout the offset is calculated from where the image's top should be and
        // where it is now, which stays correct when the order changes or the text rewraps.
        // When nothing is laid out, this adds a distance in viewport pixels to an offset in
        // layout pixels without dividing by the scale. That is correct only because nothing is
        // scaled in jsdom, where one viewport pixel is one layout pixel.
        const offsetLayoutPx = clampInlineImageOffset(
            degenerate
                ? state.startOffsetLayoutPx +
                      (pointViewportPx.y - state.startYViewportPx)
                : currentOffsetLayoutPx +
                      (targetTopViewportPx - getImageBox(state.wrapper).top) /
                          state.viewportPxPerLayoutPx,
            maxLayoutPx,
        );
        state.wrapper.style.setProperty(
            kInlineImageOffsetVar,
            `${offsetLayoutPx}px`,
        );
    }
    if (degenerate) return true;
    // Whatever this move did, the other images stay exactly where the user put them. This is
    // done after every move, as well as at the end (John).
    restoreNeighborImagePositions(state);
    // With the other images back in place, check whether the whole block still fits its
    // text. This checks the whole block, because a move can leave the dragged image fitting
    // while pushing another image out. If the move added overflow, it went somewhere with no
    // room: a full side, the bottom dock of a full block, or a band at the level of another
    // image. Then the whole move is undone (the dock, the position among the floating
    // wrappers, and the offset), going back to the arrangement at the start of the move, which
    // fitted. Nothing may hang below the block, where it makes the text scroll and cannot even
    // be clicked.
    if (
        shouldRevertInlineImageMove(
            state.startOverflowLayoutPx,
            measureBlockOverflowLayoutPx(state.editable),
        )
    ) {
        restoreArrangement(state, before);
        return false;
    }
    return true;
}

// How tall a line of the block's text is on the screen, for computeInlineImageDock.
function measureLineHeightViewportPx(state: IInlineImageDragState): number {
    const textChildren = Array.from(state.editable.children).filter(
        (child) =>
            !child.classList.contains(kInlineImageClass) &&
            // The bloom-ui elements, such as the format button, are not content.
            !child.classList.contains("bloom-ui"),
    );
    const style = getComputedStyle(
        textChildren[textChildren.length - 1] ?? state.editable,
    );
    // A line-height of "normal" has no number. Browsers draw it at about 1.2 times the font size.
    const lineHeightLayoutPx =
        parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
    return lineHeightLayoutPx * state.viewportPxPerLayoutPx;
}

// Scrolls the block so that the picture being dragged stays on the screen, and moves the
// positions the drag remembered by however far the block scrolled.
function scrollBlockToKeepDraggedImageInView(
    state: IInlineImageDragState,
): void {
    const wantedLayoutPx = computeInlineImageDragScrollLayoutPx(
        getImageBox(state.wrapper),
        getBox(state.editable),
        state.viewportPxPerLayoutPx,
    );
    if (wantedLayoutPx === 0) return;
    const beforeLayoutPx = state.editable.scrollTop;
    state.editable.scrollTop = beforeLayoutPx + wantedLayoutPx;
    const movedLayoutPx = state.editable.scrollTop - beforeLayoutPx;
    if (movedLayoutPx === 0) return; // the text is already at that end
    // The drag measured on the screen where the block's content begins and ends. The content
    // has just scrolled, so that box has to move by the same amount. Otherwise the dock would
    // be chosen against the block's old position. The other images' tops are measured within
    // the content, and so is the offset, so scrolling does not change them. The next
    // move increases it to bring the picture back to the pointer, which is how holding the
    // picture at the edge keeps moving it down the text.
    const movedViewportPx = movedLayoutPx * state.viewportPxPerLayoutPx;
    state.editableContentBoxViewportPx = {
        ...state.editableContentBoxViewportPx,
        top: state.editableContentBoxViewportPx.top - movedViewportPx,
    };
}

// The inline images of this editable that are not in the bottom dock, in DOM order. That is
// also their order from top to bottom, since each one starts below the earlier floats it has
// to clear.
function getFloatingWrappersIn(editable: HTMLElement): HTMLElement[] {
    return Array.from(
        editable.querySelectorAll(
            `:scope > .${kInlineImageClass}:not(.${kInlineImageBottomClass})`,
        ),
    ) as HTMLElement[];
}

// Changes an image's offset so that the image moves deltaViewportPx from where it is now, but
// not above where it would start with no offset. The distance is measured on the screen, so it
// is divided by the page's scale to get the layout pixels the offset is written in.
function nudgeInlineImageOffset(
    wrapper: HTMLElement,
    deltaViewportPx: number,
    viewportPxPerLayoutPx: number,
): void {
    wrapper.style.setProperty(
        kInlineImageOffsetVar,
        `${clampInlineImageOffset(getInlineImageOffsetLayoutPx(wrapper) + deltaViewportPx / viewportPxPerLayoutPx)}px`,
    );
}

// How much bigger a distance in viewport pixels is than the same distance in layout pixels,
// which is the page's zoom. Offsets are written in layout pixels, because the custom property
// is used inside the scaled page, while a drag measures in viewport pixels. So every distance
// taken from the pointer is divided by this before it is used as an offset. A drag reads the
// scale once, at pointerdown, and keeps it. It is 1 when the editable is not in the page's
// scaling container, as in jsdom.
function getViewportPxPerLayoutPx(editable: HTMLElement): number {
    return EditableDivUtils.getPageScale(editable);
}

// Puts the floating wrappers in the DOM in the order that lets each image be where it should:
// the other images where they were when the drag began, and the dragged one at its target
// height. This only moves them in the DOM. The other images are then put back in place by
// restoreNeighborImagePositions, which runs on every move of the drag.
function reorderInFloatingCluster(
    state: IInlineImageDragState,
    targetTopViewportPx: number,
): void {
    const wantedTops = new Map(state.neighborImageTopsInContent);
    wantedTops.set(
        state.wrapper,
        targetTopViewportPx - getContentTopViewportPx(state.editable),
    );
    orderFloatsSoEachCanReachItsTop(state.editable, wantedTops);
}

/** One floating image, as computeInlineImageFloatOrder needs it. All values in viewport px. */
export interface IInlineImageFloatPlacement {
    dock: InlineImageDock;
    // Where the top of the image should be.
    wantedTopViewportPx: number;
    // The image's height: how far below its top the next float that has to clear it may start.
    heightViewportPx: number;
}

/**
 * The order (as indexes into floats) that the floating wrappers have to be in, in the DOM, so
 * that each image can be at its wanted top, or, when another image is in the way, as close
 * below it as it can get. Exported for tests.
 *
 * The CSS (inlineImages.less) puts the offset in each wrapper's top padding, so the wrapper
 * itself starts higher than its image. Two rules of CSS floats limit where a wrapper can start:
 * it starts below every earlier float that it clears (a left one clears left floats, a right
 * one right floats, and a middle one all of them), and it starts no higher than any float
 * before it in the DOM, on either side. The first rule is what stacks images down one side. The
 * second is why the order matters. When a dragged image pushes the image below it on the same
 * side down, that image's wrapper has to start lower. Any image after it in the DOM, even one on
 * the other side, then cannot start above it, and gets pushed down too, although nothing
 * touched it.
 *
 * So this works out, in order from the top, where each wrapper can start: below the images it
 * clears, but no higher than its image should be. Ordered by that, every wrapper starts no
 * higher than the ones before it, so the second rule never pushes anything, and only an image
 * that is really in the way of another moves it.
 */
export function computeInlineImageFloatOrder(
    floats: IInlineImageFloatPlacement[],
): number[] {
    const byWantedTop = floats
        .map((_, index) => index)
        .sort(
            (a, b) =>
                floats[a].wantedTopViewportPx - floats[b].wantedTopViewportPx,
        );
    const reachableTop: number[] = [];
    const placed: number[] = [];
    byWantedTop.forEach((index) => {
        const float = floats[index];
        let top = float.wantedTopViewportPx;
        placed.forEach((other) => {
            if (inlineImageFloatsClearEachOther(float.dock, floats[other].dock))
                top = Math.max(
                    top,
                    reachableTop[other] + floats[other].heightViewportPx,
                );
        });
        reachableTop[index] = top;
        placed.push(index);
    });
    // The sort is stable, so images that can reach the same top stay in wanted-top order.
    return byWantedTop.sort((a, b) => reachableTop[a] - reachableTop[b]);
}

// Whether floats in these two docks stack, one below the other: a left one clears left floats, a
// right one right floats, and a middle one all of them.
function inlineImageFloatsClearEachOther(
    a: InlineImageDock,
    b: InlineImageDock,
): boolean {
    return (
        a === kInlineImageMiddleClass ||
        b === kInlineImageMiddleClass ||
        a === b
    );
}

/**
 * The range of tops that computeInlineImageFloatOrder may order a picture by while a resize keeps
 * its bottom, so that its top rises as it grows and falls as it shrinks. The resize orders the
 * picture by its top now, kept within this range. Exported for tests.
 *
 * Ordered by its top now, the picture can go before a picture on the other side that stands in
 * its way: a float starts no higher than any float before it in the DOM, so a picture resting on
 * the bottom of its block could otherwise grow up only as far as the top of a later picture on the
 * other side. But the floats that it stacks with keep their order around it, because passing one
 * of those would swap the two pictures. So the range runs from the top of the nearest such float
 * that began above it to the top of the nearest that began below it. Ties keep the DOM order,
 * which the sort in computeInlineImageFloatOrder leaves alone.
 */
export function computeInlineImageKeptBottomOrderTopRange(
    startTopViewportPx: number,
    dock: InlineImageDock,
    others: { dock: InlineImageDock; topViewportPx: number }[],
): { min: number; max: number } {
    let min = Number.NEGATIVE_INFINITY;
    let max = Number.POSITIVE_INFINITY;
    others.forEach((other) => {
        if (!inlineImageFloatsClearEachOther(dock, other.dock)) return;
        if (other.topViewportPx <= startTopViewportPx)
            min = Math.max(min, other.topViewportPx);
        else max = Math.min(max, other.topViewportPx);
    });
    return { min, max };
}

// Puts the floating wrappers of the editable in the order computeInlineImageFloatOrder gives
// for the wanted image tops, measured from the top of the block's content (see
// getImageTopsInContent). A wrapper missing from wantedTops wants to stay where its image is now.
function orderFloatsSoEachCanReachItsTop(
    editable: HTMLElement,
    wantedTops: Map<HTMLElement, number>,
): void {
    const floats = getFloatingWrappersIn(editable);
    if (floats.length < 2) return;
    const contentTopViewportPx = getContentTopViewportPx(editable);
    const order = computeInlineImageFloatOrder(
        floats.map((wrapper) => {
            const imageBox = getImageBox(wrapper);
            return {
                dock: getInlineImageDock(wrapper),
                wantedTopViewportPx:
                    wantedTops.get(wrapper) ??
                    imageBox.top - contentTopViewportPx,
                heightViewportPx: imageBox.height,
            };
        }),
    );
    if (order.every((index, i) => index === i)) return;
    putFloatsInOrder(
        editable,
        order.map((index) => floats[index]),
    );
}

// Puts the floating wrappers of the editable in the DOM in the order given. The floating wrappers
// are together at the start of the editable, so whatever follows the last of them is where the
// reordered run ends.
function putFloatsInOrder(
    editable: HTMLElement,
    orderedFloats: HTMLElement[],
): void {
    const floatsNow = getFloatingWrappersIn(editable);
    const anchor = floatsNow[floatsNow.length - 1].nextElementSibling;
    orderedFloats.forEach((w) => editable.insertBefore(w, anchor));
}

function startResize(event: PointerEvent, handle: HTMLElement): void {
    const wrapper = handle.closest(
        "." + kInlineImageClass,
    ) as HTMLElement | null;
    const editable = wrapper?.closest(".bloom-editable") as HTMLElement | null;
    if (!wrapper || !editable) return;
    // This has to be in viewport pixels, like the image width and the pointer movement it is
    // compared with. clientWidth is in layout pixels, which differ from viewport pixels
    // whenever the page is zoomed, and mixing the two made every resize wrong by the zoom.
    const viewportPxPerLayoutPx = getViewportPxPerLayoutPx(editable);
    const editableWidthViewportPx =
        editable.clientWidth * viewportPxPerLayoutPx;
    // With no width to take a percentage of, a resize would write a meaningless number.
    if (editableWidthViewportPx <= 0) return;
    const corner = (handle.getAttribute(kInlineImageCornerAttribute) ??
        "se") as InlineImageHandleCorner;
    const startOverflowLayoutPx = measureBlockOverflowLayoutPx(editable);
    const imageTopsInContent = getImageTopsInContent(editable, undefined);
    resizeState = {
        wrapper,
        editable,
        startXViewportPx: event.clientX,
        startWidthViewportPx: getImageBox(wrapper).width,
        editableWidthViewportPx,
        horizontalSign: getInlineImageHandleHorizontalSign(corner),
        startOverflowLayoutPx,
        // A block that already overflowed scrolls, and the resize sets no limit on how far the
        // picture reaches below it, as shouldRevertInlineImageMove sets none on its overflow.
        startHangBelowBlockViewportPx:
            startOverflowLayoutPx > kOverflowRoundingAllowanceLayoutPx
                ? Number.POSITIVE_INFINITY
                : measureHangBelowBlockViewportPx(wrapper, editable),
        fittingPercent: getInlineImageWidthPercent(
            wrapper,
            getImageBox(wrapper).width,
            editableWidthViewportPx,
        ),
        tooBigPercent: Number.POSITIVE_INFINITY,
        started: false,
        pointerId: event.pointerId,
        imageTopsInContent,
        keptBottom: getKeptBottom(
            wrapper,
            editable,
            corner,
            imageTopsInContent,
            viewportPxPerLayoutPx,
        ),
        viewportPxPerLayoutPx,
    };
    // Grabbing a handle is not the start of a text selection.
    event.preventDefault();
    addPointerListeners(editable.ownerDocument);
    captureGesturePointer(wrapper, event.pointerId);
}

// Where a resize from this corner keeps the picture's bottom, or undefined when it keeps the top
// (inlineImageResizeKeepsBottom), and always for a picture in the dock after the text, whose top
// is set by the text above it.
//
// A picture resting on the bottom of its block is kept on the block's bottom, not on where its
// own bottom is. Each resize rounds the picture's offset so that it is never lower than asked
// (computeInlineImageOffsetNoLowerThanAsked), which can leave part of a layout pixel below it.
// Kept where it was, the next resize would add its own part, and after a few the picture would no
// longer count as resting on the bottom. A picture that hangs below the block, as one saved by an
// older Bloom can, is kept where it is.
function getKeptBottom(
    wrapper: HTMLElement,
    editable: HTMLElement,
    corner: InlineImageHandleCorner,
    imageTopsInContent: Map<HTMLElement, number>,
    viewportPxPerLayoutPx: number,
): IInlineImageKeptBottom | undefined {
    const startTop = imageTopsInContent.get(wrapper);
    if (startTop === undefined) return undefined;
    const wrapperBottomViewportPx = wrapper.getBoundingClientRect().bottom;
    const blockBottomViewportPx = editable.getBoundingClientRect().bottom;
    const restsOnBottomOfBlock =
        (blockBottomViewportPx - wrapperBottomViewportPx) /
            viewportPxPerLayoutPx <=
        kRestingOnBottomOfBlockLayoutPx;
    if (!inlineImageResizeKeepsBottom(corner, restsOnBottomOfBlock))
        return undefined;
    const keptBottomViewportPx = restsOnBottomOfBlock
        ? Math.max(wrapperBottomViewportPx, blockBottomViewportPx)
        : wrapperBottomViewportPx;
    return {
        wrapperBottomInContent:
            keptBottomViewportPx - getContentTopViewportPx(editable),
        orderTopRange: computeInlineImageKeptBottomOrderTopRange(
            startTop,
            getInlineImageDock(wrapper),
            Array.from(imageTopsInContent)
                .filter(([other]) => other !== wrapper)
                .map(([other, topViewportPx]) => ({
                    dock: getInlineImageDock(other),
                    topViewportPx,
                })),
        ),
    };
}

function continueResize(
    state: IInlineImageResizeState,
    event: PointerEvent,
): void {
    if (
        !beginGestureIfMoved(
            state,
            Math.abs(event.clientX - state.startXViewportPx),
            0,
        )
    )
        return;
    const percent = computeInlineImageWidthPercent(
        state.startWidthViewportPx,
        event.clientX - state.startXViewportPx,
        state.horizontalSign,
        state.editableWidthViewportPx,
    );
    // A resize follows the rule a drag follows (shouldRevertInlineImageMove): in a block that
    // fitted its text when the resize began (within the rounding allowance), a width that makes
    // it overflow is not kept. That
    // stops the picture at the bottom of the block, which on a wide, short (landscape) block
    // comes long before the width limit (BL-17078), and before it pushes the text that follows
    // it out of the block. The picture stops at the largest width that still fits, found by
    // halving the gap between the largest width known to fit and the smallest known not to, so
    // that a fast movement of the pointer does not leave it short. Only the width changes during
    // a resize, so what a width did once holds for the rest of the gesture: a pointer held past
    // where the picture stopped costs no layout at all.
    let applied = state.fittingPercent;
    const tryWidth = (candidate: number): boolean => {
        applyResizeWidth(state, candidate);
        applied = candidate;
        const fits =
            !shouldRevertInlineImageMove(
                state.startOverflowLayoutPx,
                measureBlockOverflowLayoutPx(state.editable),
            ) && !resizedPictureHangsFurtherBelowBlock(state);
        if (fits) state.fittingPercent = candidate;
        else state.tooBigPercent = candidate;
        return fits;
    };
    if (percent < state.tooBigPercent && tryWidth(percent)) return;
    for (let step = 0; step < kMaxResizeFitSteps; step++) {
        const middle =
            Math.round(
                ((state.fittingPercent + state.tooBigPercent) / 2) * 10,
            ) / 10;
        if (middle === state.fittingPercent || middle === state.tooBigPercent)
            break;
        tryWidth(middle);
    }
    if (applied !== state.fittingPercent)
        applyResizeWidth(state, state.fittingPercent);
}

// Whether the picture being resized reaches further below the bottom of its block than it did when
// the resize began. The rounding allowance in shouldRevertInlineImageMove would let the picture
// hang up to a pixel below the block, and Bloom marks a block that overflows by any amount, so a
// picture that grows down to the bottom is stopped by the block's exact edge, as a dragged one
// is. A picture that already hung below the block (as one saved by an older Bloom can) may still
// be made narrower, which brings it up, but not wider.
function resizedPictureHangsFurtherBelowBlock(
    state: IInlineImageResizeState,
): boolean {
    return (
        measureHangBelowBlockViewportPx(state.wrapper, state.editable) >
        state.startHangBelowBlockViewportPx
    );
}

// How far a wrapper reaches below the bottom of its block on the screen, or zero when it is
// inside.
function measureHangBelowBlockViewportPx(
    wrapper: HTMLElement,
    editable: HTMLElement,
): number {
    return Math.max(
        0,
        wrapper.getBoundingClientRect().bottom -
            editable.getBoundingClientRect().bottom,
    );
}

// How many times continueResize may halve the gap while looking for the largest width that
// fits. Each step measures the layout once. Eight steps narrow a gap of 90% (the whole range
// of widths) to well under 1%.
const kMaxResizeFitSteps = 8;

// Gives the resized image a width and puts every picture back where it was when the resize
// began. The resized picture goes back to its top, or, when the resize keeps its bottom
// (keptBottom), to where its new height puts its top with the bottom kept.
function applyResizeWidth(
    state: IInlineImageResizeState,
    percent: number,
): void {
    setInlineImageWidthPercent(state.wrapper, percent);
    const keptBottom = state.keptBottom && {
        wrapper: state.wrapper,
        wrapperBottomInContent: state.keptBottom.wrapperBottomInContent,
    };
    if (state.keptBottom) {
        const range = state.keptBottom.orderTopRange;
        const risingTopInContent =
            state.keptBottom.wrapperBottomInContent -
            getImageBox(state.wrapper).height;
        placeResizedFloats(
            state,
            new Map(state.imageTopsInContent).set(
                state.wrapper,
                Math.min(range.max, Math.max(range.min, risingTopInContent)),
            ),
            keptBottom,
        );
        // Ordered by its rising top, the picture can go before a picture on the other side,
        // which lets it rise past that picture's top when the two fit side by side. When they
        // do not, the browser pushes the other picture down to make room, though nothing was
        // done to it. So then the floats go back to the order they had when the resize began.
        if (!anotherPictureMoved(state)) return;
    }
    placeResizedFloats(state, state.imageTopsInContent, keptBottom);
}

// Puts the floats in the order of orderTops (see orderFloatsSoEachCanReachItsTop), then every
// picture back where it was when the resize began, the resized one at keptBottom if it has one.
function placeResizedFloats(
    state: IInlineImageResizeState,
    orderTops: Map<HTMLElement, number>,
    keptBottom:
        | { wrapper: HTMLElement; wrapperBottomInContent: number }
        | undefined,
): void {
    // A taller picture can push the one below it on the same side down; see
    // computeInlineImageFloatOrder for why that must not move the pictures on the other side.
    // Reordering can move the resized wrapper in the DOM too, which changes where its offset is
    // measured from, so it is put back where it started like the others.
    orderFloatsSoEachCanReachItsTop(state.editable, orderTops);
    restoreImagePositions(
        state.editable,
        state.imageTopsInContent,
        state.viewportPxPerLayoutPx,
        keptBottom,
    );
}

// Whether a picture other than the one being resized is further from where it was when the
// resize began than restoreImagePositions leaves a picture (kSamePlaceViewportPx).
function anotherPictureMoved(state: IInlineImageResizeState): boolean {
    const contentTopViewportPx = getContentTopViewportPx(state.editable);
    return Array.from(state.imageTopsInContent).some(
        ([wrapper, topInContent]) =>
            wrapper !== state.wrapper &&
            Math.abs(
                getImageBox(wrapper).top - contentTopViewportPx - topInContent,
            ) > kSamePlaceViewportPx,
    );
}

// Sets the image's width, as a percentage of the editable's width.
function setInlineImageWidthPercent(
    wrapper: HTMLElement,
    percent: number,
): void {
    wrapper.style.setProperty(kInlineImageWidthVar, `${percent}%`);
}

// The image's width as a percentage of the editable's width: the width it was given, or, for an
// image that has none, the width it is shown at.
function getInlineImageWidthPercent(
    wrapper: HTMLElement,
    shownWidthViewportPx: number,
    editableWidthViewportPx: number,
): number {
    const widthVar = parseFloat(
        wrapper.style.getPropertyValue(kInlineImageWidthVar),
    );
    return Number.isNaN(widthVar)
        ? (shownWidthViewportPx / editableWidthViewportPx) * 100
        : widthVar;
}

// How much text the block has that it cannot show, in layout pixels: how much its editables
// together would need to scroll. The editables of a block that shows more than one language
// share its height (basePage.less lets each shrink to a line), so when the picture's editable
// grows, the others shrink too, and the text pushed out can be another language's. Drag, resize
// and fitInlineImageOffsetsToBlock all keep the text inside the block by this measure.
function measureBlockOverflowLayoutPx(editable: HTMLElement): number {
    const group = editable.closest(".bloom-translationGroup");
    const editables = group
        ? (Array.from(
              group.querySelectorAll(".bloom-editable"),
          ) as HTMLElement[])
        : [editable];
    return editables.reduce(
        (total, each) => total + each.scrollHeight - each.clientHeight,
        0,
    );
}

// Where the top of the block's content is on the screen now, in viewport pixels: the top of the
// block, less however far its text has scrolled up.
function getContentTopViewportPx(editable: HTMLElement): number {
    return computeBlockContentBox(
        getBox(editable),
        editable.scrollHeight,
        editable.clientHeight,
        editable.scrollTop,
        getViewportPxPerLayoutPx(editable),
    ).top;
}

function startCrop(event: PointerEvent, handle: HTMLElement): void {
    const wrapper = handle.closest(
        "." + kInlineImageClass,
    ) as HTMLElement | null;
    const editable = wrapper?.closest(".bloom-editable") as HTMLElement | null;
    if (!wrapper || !editable) return;
    // Grabbing a handle is not the start of a text selection.
    event.preventDefault();
    // A placeholder, or a picture that has not loaded, has no shape to crop to. CSS hides the
    // handles on a placeholder; this is for a picture that is still loading.
    const img = getImageOf(wrapper) as HTMLImageElement | undefined;
    if (!img?.naturalWidth || !img.naturalHeight) return;
    const shown = getImageBox(wrapper);
    if (!(shown.width > 0) || !(shown.height > 0)) return;
    const viewportPxPerLayoutPx = getViewportPxPerLayoutPx(editable);
    cropState = {
        wrapper,
        editable,
        handle: (handle.getAttribute(kInlineImageSideAttribute) ?? "move") as
            | InlineImageCropSide
            | "move",
        startXViewportPx: event.clientX,
        startYViewportPx: event.clientY,
        startCrop: getInlineImageCrop(wrapper),
        startWidthPercent: getInlineImageWidthPercent(
            wrapper,
            shown.width,
            editable.clientWidth * viewportPxPerLayoutPx,
        ),
        startOffsetLayoutPx: getInlineImageOffsetLayoutPx(wrapper),
        shownWidthViewportPx: shown.width,
        shownHeightViewportPx: shown.height,
        viewportPxPerLayoutPx,
        started: false,
        pointerId: event.pointerId,
    };
    addPointerListeners(editable.ownerDocument);
    captureGesturePointer(wrapper, event.pointerId);
}

function continueCrop(state: IInlineImageCropState, event: PointerEvent): void {
    const deltaXViewportPx = event.clientX - state.startXViewportPx;
    const deltaYViewportPx = event.clientY - state.startYViewportPx;
    if (
        !beginGestureIfMoved(
            state,
            Math.abs(deltaXViewportPx),
            Math.abs(deltaYViewportPx),
        )
    )
        return;
    if (state.handle === "move") {
        setInlineImageCrop(
            state.wrapper,
            computeInlineImageMovedCrop(
                state.startCrop,
                deltaXViewportPx,
                deltaYViewportPx,
                state.shownWidthViewportPx,
                state.shownHeightViewportPx,
            ),
        );
    } else {
        const vertical = state.handle === "n" || state.handle === "s";
        const inwardViewportPx = {
            n: deltaYViewportPx,
            s: -deltaYViewportPx,
            w: deltaXViewportPx,
            e: -deltaXViewportPx,
        }[state.handle];
        const { crop, widthPercent } = computeInlineImageSideCrop(
            state.startCrop,
            state.handle,
            inwardViewportPx,
            vertical ? state.shownHeightViewportPx : state.shownWidthViewportPx,
            state.startWidthPercent,
        );
        setInlineImageCrop(state.wrapper, crop);
        if (!vertical) setInlineImageWidthPercent(state.wrapper, widthPercent);
        // On a canvas, cropping the top leaves the rest of the picture where it was. Here the
        // image's top is where its offset puts it, so the offset grows by as much as was cut
        // away. The bottom dock has no offset; there, and when the offset is already zero and
        // the top is uncropped, the picture moves instead.
        if (
            state.handle === "n" &&
            getInlineImageDock(state.wrapper) !== kInlineImageBottomClass
        ) {
            const pictureHeightViewportPx =
                (state.shownHeightViewportPx * 100) /
                (100 - state.startCrop.top - state.startCrop.bottom);
            setInlineImageOffset(
                state.wrapper,
                clampInlineImageOffset(
                    state.startOffsetLayoutPx +
                        ((crop.top - state.startCrop.top) / 100) *
                            (pictureHeightViewportPx /
                                state.viewportPxPerLayoutPx),
                ),
            );
        }
    }
    refreshInlineImageAspectRatio(state.wrapper);
    updateInlineImageCropHandles(state.wrapper);
}

// A press that has not moved far enough is still a click, so nothing changes and no undo entry
// is recorded until it has. The undo is prepared here, and onPointerEnd commits it
// through commitInlineImageChange, since even a real drag may end up changing nothing. Returns
// whether the caller should go on to apply this move.
function beginGestureIfMoved(
    state: { wrapper: HTMLElement; started: boolean },
    absDeltaX: number,
    absDeltaY: number,
): boolean {
    if (state.started) return true;
    if (
        absDeltaX < kDragThresholdViewportPx &&
        absDeltaY < kDragThresholdViewportPx
    )
        return false;
    state.started = true;
    prepareInlineImageUndo(state.wrapper);
    state.wrapper.ownerDocument.body.classList.add(kInlineImageDraggingClass);
    setInlineImageContextControlsMoving(state.wrapper.ownerDocument, true);
    return true;
}

// The listeners are on the document, so they see every pointer, and the browser still
// delivers a second pointer's events while the first one holds its capture. Without this
// check, a second finger on a touch screen, or a brush of a trackpad during a mouse drag,
// would move the picture to wherever that pointer is and end the drag there.
function isThisGesturesPointer(event: PointerEvent): boolean {
    const state = getGestureState();
    return !!state && state.pointerId === event.pointerId;
}

// The drag, resize or crop in progress, if there is one. Only one can be in progress at a time.
function getGestureState():
    | IInlineImageDragState
    | IInlineImageResizeState
    | IInlineImageCropState
    | undefined {
    return resizeState ?? cropState ?? dragState;
}

function onPointerMove(event: PointerEvent): void {
    if (!isThisGesturesPointer(event)) return;
    if (resizeState) {
        continueResize(resizeState, event);
        keepGesturePointerCaptured(resizeState);
    } else if (cropState) continueCrop(cropState, event);
    else if (dragState)
        continueDrag(dragState, { x: event.clientX, y: event.clientY });
}

// A drag and a resize end the same way, even when the browser cancels the pointer. Whatever
// was applied to the wrapper is on the screen, so it has to be copied to the other languages
// and be undoable.
function onPointerEnd(event: PointerEvent): void {
    if (!isThisGesturesPointer(event)) return;
    const drag = dragState;
    const state = getGestureState();
    resizeState = undefined;
    cropState = undefined;
    dragState = undefined;
    stopEdgeScrollTimer(drag);
    releaseGesturePointer(state);
    removePointerListeners();
    if (!state) return;
    state.wrapper.ownerDocument.body.classList.remove(
        kInlineImageDraggingClass,
    );
    setInlineImageContextControlsMoving(state.wrapper.ownerDocument, false);
    if (!state.started) return; // a click changes nothing and prepares no undo point
    if (drag && drag === state) {
        restoreNeighborImagePositions(drag);
        normalizeFloatingClusterOrder(
            drag.editable,
            drag.editableContentBoxViewportPx,
            drag.viewportPxPerLayoutPx,
        );
    }
    commitInlineImageChange(state.wrapper, state.editable);
    // The picture has moved, so move the toolbar under it.
    positionInlineImageContextControls(state.wrapper);
}

// Puts the floating wrappers in the DOM in the same order as the images appear from top to
// bottom, keeping every image exactly where it is. Each float clears the floats before it in
// the DOM, so an order that differs from the order on the screen limits where the images can
// go, without the user being able to see why. Such an order can come from an older book or
// from inserting images. The user is rearranging things during a drag, so the end of a drag is
// the time to fix the order.
function normalizeFloatingClusterOrder(
    editable: HTMLElement,
    editableContentBoxViewportPx: IBox,
    viewportPxPerLayoutPx: number,
): void {
    if (!(editableContentBoxViewportPx.height > 0)) return; // no real layout to measure (jsdom)
    const floats = getFloatingWrappersIn(editable);
    if (floats.length < 2) return;
    const wantedTops = getImageTopsInContent(editable, undefined);
    const sorted = [...floats].sort(
        (a, b) => wantedTops.get(a)! - wantedTops.get(b)!,
    );
    if (sorted.every((w, i) => w === floats[i])) return;
    putFloatsInOrder(editable, sorted);
    // The new order changed which floats each one clears, so put them all back where they
    // were.
    restoreImagePositions(editable, wantedTops, viewportPxPerLayoutPx);
}

// Puts every image that is not being dragged back where it was when the drag began, as far as
// the new layout allows. An image cannot go above where it would start with no offset, so an
// image whose old place is now taken ends up as close below it as the floats allow. One pass in
// document order is enough, because a float's position depends only on the floats before it.
function restoreNeighborImagePositions(state: IInlineImageDragState): void {
    if (state.editableContentBoxViewportPx.height <= 0) return; // no real layout to measure (jsdom)
    restoreImagePositions(
        state.editable,
        state.neighborImageTopsInContent,
        state.viewportPxPerLayoutPx,
    );
}

// Where the top of each floating image in the editable other than exceptWrapper (all of them,
// when it is undefined) is now, so that restoreImagePositions can put them back after a gesture.
// Each is in viewport pixels, measured down from the top of the block's content rather than from
// the top of the screen. The page or the block can scroll during a gesture, which moves every
// image on the screen without changing where it is in the text.
function getImageTopsInContent(
    editable: HTMLElement,
    exceptWrapper: HTMLElement | undefined,
): Map<HTMLElement, number> {
    const contentTopViewportPx = getContentTopViewportPx(editable);
    return new Map(
        getFloatingWrappersIn(editable)
            .filter((other) => other !== exceptWrapper)
            .map((other) => [
                other,
                getImageBox(other).top - contentTopViewportPx,
            ]),
    );
}

// Puts every floating image that has a top recorded in wantedTops (see getImageTopsInContent) back
// at that top, as far as the layout allows. See restoreNeighborImagePositions.
//
// A picture within a pixel of its top is left where it is, and the others are rounded to the
// nearest whole pixel, as a drag rounds. keptBottom, when given, is a picture whose bottom a
// resize keeps where it began: its wrapper's bottom goes exactly back there, rounded so that it
// is never lower (see computeInlineImageOffsetNoLowerThanAsked), whatever wantedTops says.
function restoreImagePositions(
    editable: HTMLElement,
    wantedTops: Map<HTMLElement, number>,
    viewportPxPerLayoutPx: number,
    keptBottom?: { wrapper: HTMLElement; wrapperBottomInContent: number },
): void {
    const contentTopViewportPx = getContentTopViewportPx(editable);
    for (let pass = 0; pass < 2; pass++) {
        getFloatingWrappersIn(editable).forEach((wrapper) => {
            if (wrapper === keptBottom?.wrapper) {
                const offsetLayoutPx = getInlineImageOffsetLayoutPx(wrapper);
                const neededLayoutPx = computeInlineImageOffsetNoLowerThanAsked(
                    offsetLayoutPx,
                    keptBottom.wrapperBottomInContent -
                        (wrapper.getBoundingClientRect().bottom -
                            contentTopViewportPx),
                    viewportPxPerLayoutPx,
                );
                if (neededLayoutPx !== offsetLayoutPx)
                    setInlineImageOffset(wrapper, neededLayoutPx);
                return;
            }
            const wantedTop = wantedTops.get(wrapper);
            if (wantedTop === undefined) return;
            const currentTop = getImageBox(wrapper).top - contentTopViewportPx;
            if (Math.abs(wantedTop - currentTop) <= kSamePlaceViewportPx)
                return;
            nudgeInlineImageOffset(
                wrapper,
                wantedTop - currentTop,
                viewportPxPerLayoutPx,
            );
        });
    }
}

// Called at the end of every completed drag or resize of an inline image. The undo entry is
// committed after the sync, because it checks, before it undoes, that every language's copy is
// as the commit recorded it.
function commitInlineImageChange(
    wrapper: HTMLElement,
    editable: HTMLElement,
): void {
    // Record the block's size for every image in it, because a move changes the offsets of
    // the other images too, and all of them were measured against the block as it is now.
    getInlineImagesInEditable(editable).forEach((each) =>
        recordInlineImageOffsetBasedOn(each, editable),
    );
    syncInlineImagesFromEditable(editable);
    if (commitPendingInlineImageUndo(wrapper))
        restartTypingHistories(
            editable.closest(".bloom-translationGroup") as HTMLElement,
        );
    OverflowChecker.AdjustSizeOrMarkOverflowSoon(editable);
}

function addPointerListeners(doc: Document): void {
    removePointerListeners();
    documentWithPointerListeners = doc;
    // These are on the document, in the capture phase, so a drag or resize still gets its
    // moves and its end when the pointer goes off the image or off the page.
    doc.addEventListener("pointermove", onPointerMove, true);
    doc.addEventListener("pointerup", onPointerEnd, true);
    doc.addEventListener("pointercancel", onPointerEnd, true);
}

function removePointerListeners(): void {
    const doc = documentWithPointerListeners;
    if (!doc) return;
    documentWithPointerListeners = undefined;
    doc.removeEventListener("pointermove", onPointerMove, true);
    doc.removeEventListener("pointerup", onPointerEnd, true);
    doc.removeEventListener("pointercancel", onPointerEnd, true);
}

// --- internals ---------------------------------------------------------------

function addHandles(wrapper: HTMLElement): void {
    if (wrapper.querySelector(":scope > ." + kInlineImageHandleFrameClass))
        return;
    const doc = wrapper.ownerDocument;
    const frame = doc.createElement("div");
    frame.className = "bloom-ui " + kInlineImageHandleFrameClass;
    kInlineImageHandleCorners.forEach((corner) => {
        const handle = doc.createElement("div");
        handle.className = `bloom-ui ${kInlineImageHandleClass} ${kInlineImageHandleClass}-${corner}`;
        handle.setAttribute(kInlineImageCornerAttribute, corner);
        frame.appendChild(handle);
    });
    kInlineImageCropSides.forEach((side) => {
        const handle = doc.createElement("div");
        handle.className = `bloom-ui ${kInlineImageSideHandleClass} ${kInlineImageSideHandleClass}-${side}`;
        handle.setAttribute(kInlineImageSideAttribute, side);
        frame.appendChild(handle);
    });
    const moveCropHandle = doc.createElement("div");
    moveCropHandle.className = `bloom-ui ${kInlineImageMoveCropHandleClass}`;
    frame.appendChild(moveCropHandle);
    wrapper.appendChild(frame);
    updateInlineImageCropHandles(wrapper);
}

/**
 * Shows on the selected image's handles which sides are cropped, and shows the move-crop handle
 * only while the picture is cropped, as a canvas does. Call it after anything that changes the
 * crop. It does nothing for an image that has no handles.
 */
export function updateInlineImageCropHandles(wrapper: HTMLElement): void {
    const frame = wrapper.querySelector(
        ":scope > ." + kInlineImageHandleFrameClass,
    );
    if (!frame) return;
    const crop = getInlineImageCrop(wrapper);
    frame.classList.toggle(
        kInlineImageFrameCroppedClass,
        inlineImageIsCropped(wrapper),
    );
    const cropped = getInlineImageCroppedSides(crop);
    frame
        .querySelectorAll("." + kInlineImageSideHandleClass)
        .forEach((handle) => {
            const side = handle.getAttribute(
                kInlineImageSideAttribute,
            ) as InlineImageCropSide;
            handle.classList.toggle(kCurrentlyCroppedClass, cropped[side]);
        });
}

const getImageOf = (wrapper: HTMLElement): HTMLElement | undefined =>
    (wrapper.querySelector("img") as HTMLElement | null) ?? undefined;

// The image's box. It is smaller than the wrapper's box, because the vertical offset is
// transparent padding at the top of the wrapper, and in the middle band a full-width wrapper
// holds a narrower image.
//
// For a cropped picture it is the part that shows. The img's own rectangle would include the
// scale and translate that draw the whole picture (see the crop rules in inlineImages.less), so
// this takes the img's layout box instead, which those leave alone. The img is positioned inside
// the wrapper (inlineImageEditing.less), and the wrapper is not transformed, so the wrapper's
// rectangle and the img's offsets give it.
function getImageBox(wrapper: HTMLElement): IBox {
    const img = getImageOf(wrapper);
    if (!img) return getBox(wrapper);
    if (!inlineImageIsCropped(wrapper)) return getBox(img);
    const wrapperBox = getBox(wrapper);
    // The page's zoom: offsets are in layout pixels and the rectangle is in viewport pixels.
    const scale =
        wrapper.offsetWidth > 0 ? wrapperBox.width / wrapper.offsetWidth : 1;
    return {
        left: wrapperBox.left + img.offsetLeft * scale,
        top: wrapperBox.top + img.offsetTop * scale,
        width: img.offsetWidth * scale,
        height: img.offsetHeight * scale,
    };
}

function getBox(element: HTMLElement): IBox {
    const rect = element.getBoundingClientRect();
    return {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
}

function getInlineImageOffsetLayoutPx(wrapper: HTMLElement): number {
    const value = parseFloat(
        wrapper.style.getPropertyValue(kInlineImageOffsetVar),
    );
    return Number.isNaN(value) ? 0 : value;
}

// Adding or removing an image changes how much room the text has, in every language.
function refreshOverflow(translationGroup: HTMLElement): void {
    getEditables(translationGroup).forEach((editable) =>
        OverflowChecker.AdjustSizeOrMarkOverflowSoon(editable),
    );
}
