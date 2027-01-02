import { Bubble, Comical } from "comicaljs";
import { renderCanvasElementContextControls } from "./CanvasElementContextControls";
import {
    getBackgroundCanvasElementFromBloomCanvas,
    getImageFromCanvasElement,
    getImageFromContainer,
    HandleImageError,
    isPlaceHolderImage,
    SetupMetadataButton,
} from "../bloomImages";
import { wrapWithRequestPageContentDelay } from "../pageContentDelays";
import { getExactClientSize } from "../../../utils/elementUtils";
import type { IImageCropInfo } from "../ImageUndoManager";
import {
    kBackgroundConversionDelayId,
    kBackgroundImageClass,
    kBloomCanvasClass,
    kCanvasElementClass,
    kHasCanvasElementClass,
} from "../../toolbox/canvas/canvasElementConstants";
import { pxToNumber } from "../../toolbox/canvas/canvasElementCssUtils";
import {
    sizeBackgroundImageWasFittedTo,
    updateBloomCanvasSizeData,
} from "./CanvasElementResizeAdjustments";
import { getImageContentTransform } from "../imageContentTransform";
import {
    getBackgroundImageSizeWithBleed,
    kBackgroundImageBleedPx,
    kBackgroundImageFillTolerancePx,
} from "./backgroundImageBleed";

export interface BackgroundImageManagerState {
    bgImageLoadListeners: WeakMap<HTMLImageElement, (event: Event) => void>;
}

const pageContentDelayRequestId = "adjustBackgroundImageSize";

function clearImageLoadListener(
    state: BackgroundImageManagerState,
    img: HTMLImageElement,
) {
    const loadListener = state.bgImageLoadListeners.get(img);
    if (loadListener) {
        img.removeEventListener("load", loadListener);
        state.bgImageLoadListeners.delete(img);
    }
}

// This should not be needed, ideally there should be no old-style bg image,
// and if there is one, we should not touch it if there is a bg canvas element.
// But in BL-14788 this had become true by mistake, and could have happened in
// books where users did things with image overlays resulting in old and new image
// representations in the same image container. We no longer save this state,
// and no longer reproduce all of it in old books, because of changes in
// convertLegacyFixedPagesToImageOverlays in bloomEditing.ts, but this cleanup
// seems to deal with any case I can think up where old and new both exist.
// Once we are sure all old books are converted by the new code, this probably
// can be deleted.
// But I'm leaving the code for now, because last I heard, we want to use this (or some variation of it)
// at publish time to set the image containers back to the original, more simple state.
export function revertBackgroundCanvasElements(): void {
    for (const bgo of Array.from(
        document.getElementsByClassName(kBackgroundImageClass),
    )) {
        const bgImage = getImageFromCanvasElement(bgo as HTMLElement);
        const mainImage = getImageFromContainer(
            bgo.parentElement as HTMLElement,
        );
        if (bgImage && mainImage) {
            // Note that we must use get/setAttribute here rather than e.g. mainImage.src (a property
            // of HTMLImageElement) because the src property is a full URL, and we want to preserve
            // what is actually stored in the src attribute, the path relative to the book file.
            mainImage.setAttribute("src", bgImage.getAttribute("src") || "");
            // maintain the intellectual properties of the image (BL-14511)
            const copyright = bgImage.getAttribute("data-copyright");
            if (copyright) {
                mainImage.setAttribute("data-copyright", copyright);
            } else {
                mainImage.removeAttribute("data-copyright");
            }
            const creator = bgImage.getAttribute("data-creator");
            if (creator) {
                mainImage.setAttribute("data-creator", creator);
            } else {
                mainImage.removeAttribute("data-creator");
            }
            const license = bgImage.getAttribute("data-license");
            if (license) {
                mainImage.setAttribute("data-license", license);
            } else {
                mainImage.removeAttribute("data-license");
            }
            bgo.remove();
        }
    }
}

export function handleResizeAdjustments(
    state: BackgroundImageManagerState,
    bloomCanvases: HTMLElement[],
    adjustChildrenIfSizeChanged: (bloomCanvas: HTMLElement) => void,
    getActiveElement: () => HTMLElement | undefined,
    alignControlFrameWithActiveElement: () => void,
): void {
    const conversions: Promise<void>[] = [];
    bloomCanvases.forEach((bloomCanvas) => {
        const conversion = switchBackgroundToCanvasElementIfNeeded(
            state,
            bloomCanvas,
            getActiveElement,
            alignControlFrameWithActiveElement,
        );
        if (conversion) conversions.push(conversion);
        adjustChildrenIfSizeChanged(bloomCanvas);
    });
    if (conversions.length === 0) return;
    // Taking an old img out when its conversion ends can change the size of other bloom-canvases
    // on the page as well as its own: the buttons of a game share a row, and each is as wide as
    // its content needs. A picture fitted before that sits in a frame of another size, off centre
    // and cut off (BL-17640). So once every conversion on the page has ended, fit again whatever
    // they left misfitted, whether or not each conversion succeeded. This holds the conversion
    // delay, so a save waits for it.
    void wrapWithRequestPageContentDelay(
        () =>
            Promise.allSettled(conversions).then(() =>
                refitBackgroundImagesFittedToAnotherSize(
                    state,
                    bloomCanvases,
                    getActiveElement,
                    alignControlFrameWithActiveElement,
                ),
            ),
        kBackgroundConversionDelayId,
    );
}

// If a bloom-canvas has a non-placeholder background image, we switch the
// background image to an image canvas element. This allows it to be manipuluated more easily.
// More importantly, it prevents the difficult-to-account-for movement of the
// background image when the container is resized. Once it is a canvas element,
// we can apply our algorithm to adjust all the canvas elements together when the container
// is resized. A further benefit is that it is somewhat backwards compatible:
// older code will not mess with canvas element positioning like it would tend to
// if we put position and size attributes on the background image directly.
function switchBackgroundToCanvasElementIfNeeded(
    state: BackgroundImageManagerState,
    bloomCanvas: HTMLElement,
    getActiveElement: () => HTMLElement | undefined,
    alignControlFrameWithActiveElement: () => void,
): Promise<void> | undefined {
    const bgCanvasElement =
        getBackgroundCanvasElementFromBloomCanvas(bloomCanvas);
    if (bgCanvasElement) {
        // I think this is redundant, but it got added by mistake at one point,
        // and will hide the placeholder if it's there, so make sure it's not.
        bgCanvasElement.classList.remove(kHasCanvasElementClass);
        repairInterruptedBackgroundConversion(bloomCanvas, bgCanvasElement);
        return; // already have one.
    }
    return switchBackgroundToCanvasElement(
        state,
        bloomCanvas,
        getActiveElement,
        alignControlFrameWithActiveElement,
    );
}

// Repair a page that was saved part-way through switchBackgroundToCanvasElement.
//
// The conversion below keeps the old-style img in place and the new background canvas
// element hidden until its size adjustment settles. Early 6.5 builds of "Update Book" could
// save a page in exactly that state (BL-16870), leaving both: a visible picture nobody could
// select, and a hidden element the selection frame belonged to, so the picture could be
// neither cropped nor deleted. Nothing else in Bloom saves a background canvas element with
// visibility:hidden, so that is a safe signature to recognise. Finish what the interrupted
// conversion would have done: show the element and remove the stray old-style picture.
// (A direct-child img that is the placeholder is the normal, obsolete state of a converted
// bloom-canvas and is left alone.) Returns true if anything was repaired.
export function repairInterruptedBackgroundConversion(
    bloomCanvas: HTMLElement,
    bgCanvasElement: HTMLElement,
): boolean {
    if (bgCanvasElement.style.visibility !== "hidden") {
        return false;
    }
    bgCanvasElement.style.visibility = "";
    Array.from(bloomCanvas.children)
        .filter(
            (child) =>
                child.nodeName === "IMG" &&
                !isPlaceHolderImage(child.getAttribute("src")),
        )
        .forEach((strayImg) => strayImg.remove());
    return true;
}

function switchBackgroundToCanvasElement(
    state: BackgroundImageManagerState,
    bloomCanvas: HTMLElement,
    getActiveElement: () => HTMLElement | undefined,
    alignControlFrameWithActiveElement: () => void,
): Promise<void> {
    const oldBgImage = getImageFromContainer(bloomCanvas);
    let bgCanvasElement =
        getBackgroundCanvasElementFromBloomCanvas(bloomCanvas);
    if (!bgCanvasElement) {
        // various legacy behavior, such as hiding the old-style background placeholder.
        bloomCanvas.classList.add(kHasCanvasElementClass);
        bgCanvasElement = document.createElement("div");
        bgCanvasElement.classList.add(kCanvasElementClass);
        bgCanvasElement.classList.add(kBackgroundImageClass);

        // Make a new image-container to hold just the background image, inside the new canvas element.
        // We don't want a deep clone...that will copy all the canvas elements, too.
        // I'm not sure how much good it does to clone rather than making a new one, now the classes are
        // not the same.
        const newImgContainer = bloomCanvas.cloneNode(false) as HTMLElement;
        newImgContainer.classList.add("bloom-imageContainer");
        newImgContainer.classList.remove(kBloomCanvasClass);
        newImgContainer.classList.remove(kHasCanvasElementClass);
        bgCanvasElement.appendChild(newImgContainer);
        let newImg: HTMLElement;
        if (oldBgImage) {
            // If we have an image, we want to clone it and put it in the new image-container.
            // (Could just move it, but that complicates the code for inserting the canvas element.)
            newImg = oldBgImage.cloneNode(false) as HTMLElement;
        } else {
            // Otherwise, we'll make a placeholder image. Src may get set below.
            newImg = document.createElement("img");
            newImg.setAttribute("src", "placeHolder.png");
        }
        newImg.classList.remove("bloom-imageLoadError");
        newImgContainer.appendChild(newImg);
        bgCanvasElement.style.visibility = "hidden"; // hide it until we adjust its shape and position
        // consistent with level, we want it in front of the (new, placeholder) background image
        // and behind the other canvas elements.
        if (oldBgImage) {
            bloomCanvas.insertBefore(bgCanvasElement, oldBgImage.nextSibling);
        } else {
            const canvas = bloomCanvas.getElementsByTagName(
                "canvas",
            )[0] as HTMLElement;
            if (canvas) {
                bloomCanvas.insertBefore(bgCanvasElement, canvas.nextSibling);
            } else {
                // Some old books can be in this state.  See BL-15298.
                // Put it at the start of the bloom-canvas. This is safer than appending because
                // we want the implicit z-order of the background image to be at the back.
                bloomCanvas.prepend(bgCanvasElement);
            }
        }
    }
    // Take the img from the background canvas element we just found or made, not from a
    // fresh descendant search, which would find a nested bloom-canvas's picture first.
    const bgImage = getImageFromCanvasElement(bgCanvasElement) as HTMLElement; // must exist by now
    // Whether it's a new bgImage or not, copy its src from the old-style img
    bgImage.classList.remove("bloom-imageLoadError");
    bgImage.onerror = HandleImageError;
    bgImage.setAttribute(
        "src",
        oldBgImage?.getAttribute("src") ?? "placeHolder.png",
    );
    // Keep the new background hidden until its first size adjustment settles,
    // so users never see intermediate geometry.
    //
    // The whole conversion, including the cleanup below, must count as one piece of in-flight
    // work for requestPageContent. The size adjustment holds its own delay, but that delay is
    // released (and a waiting save captures the page, synchronously) the moment the adjustment's
    // promise resolves, which is BEFORE this .finally() runs. A save requested while the image
    // was still loading would therefore capture the page with the old-style img still in the
    // bloom-canvas alongside a new, still-hidden background canvas element: a page whose image
    // can't be cropped or deleted (BL-16870). Holding an outer delay across the cleanup means
    // such a save waits until the old img is gone and the new element is visible.
    return wrapWithRequestPageContentDelay(
        () =>
            setupBackgroundImageAttributes(
                state,
                bloomCanvas,
                getActiveElement,
                alignControlFrameWithActiveElement,
                bgCanvasElement,
                true,
            )
                .finally(() => {
                    bgCanvasElement.style.visibility = "";
                    SetupMetadataButton(bloomCanvas);
                    if (oldBgImage) {
                        oldBgImage.remove();
                    }
                })
                .then(() => undefined),
        kBackgroundConversionDelayId,
    );
}

// True if the background canvas element was fitted to a bloom-canvas of another size than its
// bloom-canvas has now (see sizeBackgroundImageWasFittedTo).
function backgroundImageWasFittedToAnotherSize(
    bloomCanvas: HTMLElement,
    bgElement: HTMLElement,
): boolean {
    const style = bgElement.style;
    if (
        ![style.left, style.top, style.width, style.height].every((v) =>
            v.endsWith("px"),
        )
    ) {
        return false; // not a size Bloom wrote, so not one we know how to judge
    }
    const { width: canvasWidth, height: canvasHeight } =
        getExactClientSize(bloomCanvas);
    if (canvasWidth <= 0 || canvasHeight <= 0) {
        return false; // adjustBackgroundImageSizeToFit cannot fit anything to it either
    }
    // More than the browser's rounding of the values that Bloom wrote can explain.
    const kTolerancePx = 1;
    const fittedTo = sizeBackgroundImageWasFittedTo(bgElement);
    return (
        Math.abs(fittedTo.width - canvasWidth) > kTolerancePx ||
        Math.abs(fittedTo.height - canvasHeight) > kTolerancePx
    );
}

// Fit again each background picture in `bloomCanvases` that was fitted to a bloom-canvas of another
// size than its bloom-canvas has now, and record the size it is now fitted to.
//
// Only a bloom-canvas whose one canvas element is its background picture qualifies. When other
// canvas elements (bubbles, text) sit on the picture, the resize code
// (adjustCanvasElementChildrenIfSizeChanged) scales them and the picture as one group, which may
// rightly leave the picture off centre, and refitting the picture alone would move it away from
// them. A picture whose conversion is still under way (its canvas element is still hidden) is left
// to that conversion, which fits it once it has loaded. So is a picture that has not loaded (a
// missing file may never load, and then the fit would wait for it for ever); a placeholder has
// nothing to load.
export function refitBackgroundImagesFittedToAnotherSize(
    state: BackgroundImageManagerState,
    bloomCanvases: HTMLElement[],
    getActiveElement: () => HTMLElement | undefined,
    alignControlFrameWithActiveElement: () => void,
): Promise<void> {
    const refits = bloomCanvases.map((bloomCanvas) => {
        const bgElement =
            getBackgroundCanvasElementFromBloomCanvas(bloomCanvas);
        if (
            !bgElement ||
            bgElement.style.visibility === "hidden" ||
            bloomCanvas.getElementsByClassName(kCanvasElementClass).length !==
                1 ||
            !pictureHasLoadedOrIsPlaceholder(bgElement) ||
            !backgroundImageWasFittedToAnotherSize(bloomCanvas, bgElement)
        ) {
            return Promise.resolve();
        }
        return adjustBackgroundImageSize(
            state,
            bloomCanvas,
            bgElement,
            false,
            getActiveElement,
            alignControlFrameWithActiveElement,
        ).then(() => updateBloomCanvasSizeData(bloomCanvas));
    });
    return Promise.all(refits).then(() => undefined);
}

// True if the picture of a background canvas element can be fitted now, without waiting for it
// to load.
function pictureHasLoadedOrIsPlaceholder(bgElement: HTMLElement): boolean {
    const img = getImageFromCanvasElement(bgElement);
    if (!img) return false;
    return (
        isPlaceHolderImage(img.getAttribute("src")) ||
        (img.complete && img.naturalWidth > 0)
    );
}

// True if the background canvas element fills (or very nearly fills) its bloom-canvas in some
// dimension but does not overhang both edges in that dimension by kBackgroundImageBleedPx, as
// adjustBackgroundImageSizeToFit would now make it.
function backgroundImageLacksBleed(
    bloomCanvas: HTMLElement,
    bgElement: HTMLElement,
): boolean {
    const style = bgElement.style;
    if (
        ![style.left, style.top, style.width, style.height].every((v) =>
            v.endsWith("px"),
        )
    ) {
        return false; // not a size Bloom wrote, so not one we know how to judge
    }
    const { width: canvasWidth, height: canvasHeight } =
        getExactClientSize(bloomCanvas);
    // Allow for the rounding in the values the browser gives back for what we wrote.
    const kSlop = 0.01;
    const lacksBleed = (start: number, length: number, canvasLength: number) =>
        canvasLength - length < kBackgroundImageFillTolerancePx &&
        (start > -kBackgroundImageBleedPx + kSlop ||
            start + length < canvasLength + kBackgroundImageBleedPx - kSlop);
    return (
        lacksBleed(
            pxToNumber(style.left),
            pxToNumber(style.width),
            canvasWidth,
        ) ||
        lacksBleed(
            pxToNumber(style.top),
            pxToNumber(style.height),
            canvasHeight,
        )
    );
}

// True if the background picture already covers the whole bloom-canvas, enlarged no more than
// adjustBackgroundImageSizeToFit's bleed explains. The Fit Space command uses this: such a
// picture has nothing left to expand into, even though the bleed makes its size differ from the
// bloom-canvas. A picture enlarged further than that (cropped in by the author) does not count,
// so Fit Space can still reset it to just cover the bloom-canvas.
export function backgroundImageAlreadyFillsCanvas(
    bloomCanvas: HTMLElement,
    bgElement: HTMLElement,
    img: HTMLImageElement,
): boolean {
    if (!img.naturalWidth || !img.naturalHeight) {
        return false;
    }
    const { width: canvasWidth, height: canvasHeight } =
        getExactClientSize(bloomCanvas);
    if (!canvasWidth || !canvasHeight) {
        return false;
    }
    const elementLeft = pxToNumber(bgElement.style.left, bgElement.offsetLeft);
    const elementTop = pxToNumber(bgElement.style.top, bgElement.offsetTop);
    const elementWidth = pxToNumber(
        bgElement.style.width,
        bgElement.clientWidth,
    );
    const elementHeight = pxToNumber(
        bgElement.style.height,
        bgElement.clientHeight,
    );
    // The img box, in the canvas element's coordinates. A cropped picture has an explicit width
    // and its height follows the picture's shape; an uncropped one is the canvas element's size.
    const boxWidth = img.style.width
        ? pxToNumber(img.style.width)
        : elementWidth;
    const boxHeight = img.style.width
        ? (boxWidth * img.naturalHeight) / img.naturalWidth
        : elementHeight;
    const boxLeft = img.style.width ? pxToNumber(img.style.left) || 0 : 0;
    const boxTop = img.style.width ? pxToNumber(img.style.top) || 0 : 0;
    // The picture as drawn inside that box (object-fit: contain; a no-op for a cropped picture).
    const containScale = Math.min(
        boxWidth / img.naturalWidth,
        boxHeight / img.naturalHeight,
    );
    let drawnWidth = containScale * img.naturalWidth;
    let drawnHeight = containScale * img.naturalHeight;
    // A picture rotated a quarter turn shows its two dimensions swapped about the box's centre.
    if (getImageContentTransform(img).quarterRotations % 2 === 1) {
        [drawnWidth, drawnHeight] = [drawnHeight, drawnWidth];
    }
    const centreX = elementLeft + boxLeft + boxWidth / 2;
    const centreY = elementTop + boxTop + boxHeight / 2;
    const kSlop = 0.01;
    const covers =
        centreX - drawnWidth / 2 <= kSlop &&
        centreY - drawnHeight / 2 <= kSlop &&
        centreX + drawnWidth / 2 >= canvasWidth - kSlop &&
        centreY + drawnHeight / 2 >= canvasHeight - kSlop;
    // Fit Space centres the picture (and so does the bleed), so an off-centre crop is something
    // Fit Space would still change, even when the picture covers the bloom-canvas.
    const centred =
        Math.abs(centreX - canvasWidth / 2) < 1 &&
        Math.abs(centreY - canvasHeight / 2) < 1;
    if (!covers || !centred) {
        return false;
    }
    // How much bigger than just covering the bloom-canvas the picture is drawn. The bleed and
    // the near-fill tolerance account for a few px of that; anything more is the author's crop.
    const enlargement = Math.min(
        drawnWidth / canvasWidth,
        drawnHeight / canvasHeight,
    );
    const allowedEnlargement =
        1 +
        (2 * kBackgroundImageBleedPx + kBackgroundImageFillTolerancePx + 0.5) /
            Math.min(canvasWidth, canvasHeight);
    return enlargement <= allowedEnlargement;
}

export function setupBackgroundImageAttributes(
    state: BackgroundImageManagerState,
    bloomCanvas: HTMLElement,
    getActiveElement: () => HTMLElement | undefined,
    alignControlFrameWithActiveElement: () => void,
    bgElement?: HTMLElement,
    useSizeOfNewImage = false,
): Promise<void> {
    if (!bgElement) {
        bgElement = getBackgroundCanvasElementFromBloomCanvas(bloomCanvas);
    }
    if (bgElement?.getAttribute("data-bubble")) {
        // setup has already been done (data-bubble is added by putBubbleBefore)
        if (backgroundImageLacksBleed(bloomCanvas, bgElement)) {
            // Fitted before we added the bleed; re-fit so its edges don't show a white line.
            return adjustBackgroundImageSize(
                state,
                bloomCanvas,
                bgElement,
                false,
                getActiveElement,
                alignControlFrameWithActiveElement,
            );
        }
        return Promise.resolve();
    }
    if (!bgElement) {
        return Promise.resolve();
    }

    const sizeAdjustment = adjustBackgroundImageSize(
        state,
        bloomCanvas,
        bgElement,
        useSizeOfNewImage,
        getActiveElement,
        alignControlFrameWithActiveElement,
    );

    const canvasElementElements = Array.from(
        bloomCanvas.getElementsByClassName(kCanvasElementClass),
    ) as HTMLElement[];
    putBubbleBefore(bgElement, canvasElementElements, 1);
    return sizeAdjustment;
}

// Adjust the levels of all the bubbles of all the listed canvas elements so that
// the one passed can be given the required level and all the others (keeping their
// current order) will be perceived by ComicalJs as having a higher level
function putBubbleBefore(
    canvasElement: HTMLElement,
    canvasElementElements: HTMLElement[],
    requiredLevel: number,
) {
    let minLevel = Math.min(
        ...canvasElementElements.map(
            (b) => Bubble.getBubbleSpec(b as HTMLElement).level ?? 0,
        ),
    );
    if (minLevel <= requiredLevel) {
        // bump all the others up so we can insert one at level 1 below them all
        // We don't want to use zero as a level...some Comical code complains that
        // the canvas element doesn't have a level at all. And I'm nervous about using
        // negative numbers...something that wants a level one higher might get zero.
        canvasElementElements.forEach((b) => {
            const bubble = new Bubble(b as HTMLElement);
            const spec = bubble.getBubbleSpec();
            // the one previously at minLevel will now be at requiredLevel+1, others higher in same sequence.
            // Treat a missing level as 0, as the minLevel computation above does; else this is NaN.
            spec.level = (spec.level ?? 0) + requiredLevel - minLevel + 1;
            bubble.persistBubbleSpec();
        });
        minLevel = 2;
    }
    const bubble = new Bubble(canvasElement as HTMLElement);
    bubble.getBubbleSpec().level = requiredLevel;
    bubble.persistBubbleSpec();
    Comical.update(canvasElement.parentElement as HTMLElement);
}

export function adjustBackgroundImageSize(
    state: BackgroundImageManagerState,
    bloomCanvas: HTMLElement,
    bgCanvasElement: HTMLElement,
    useSizeOfNewImage: boolean,
    getActiveElement: () => HTMLElement | undefined,
    alignControlFrameWithActiveElement: () => void,
    cropInfo?: IImageCropInfo,
): Promise<void> {
    // adjustBackgroundImageSizeToFit may wait for the image to load and make modifications after,
    // and we want to make sure those modifications are included in any save that occurs in the meantime.
    // wrapWithRequestPageContentDelay will add the delay before calling the function and remove it
    // when the promise settles.
    return wrapWithRequestPageContentDelay(() => {
        if (cropInfo) {
            // For undo/restore, put cropping back first so size adjustment uses
            // the restored image state rather than the image being replaced.
            restoreImageCropInfo(bgCanvasElement, cropInfo);
        }
        return adjustBackgroundImageSizeToFit(
            state,
            bloomCanvas,
            bgCanvasElement,
            useSizeOfNewImage,
            getActiveElement,
            alignControlFrameWithActiveElement,
        );
    }, pageContentDelayRequestId);
}

function restoreImageCropInfo(
    imageOrContainer: HTMLElement,
    cropInfo: IImageCropInfo,
): void {
    const image = getImageElement(imageOrContainer);
    if (!image) {
        return;
    }

    image.style.width = cropInfo.width;
    image.style.height = cropInfo.height;
    image.style.left = cropInfo.left;
    image.style.top = cropInfo.top;
}

function getImageElement(
    imageOrContainer: HTMLElement,
): HTMLImageElement | undefined {
    return imageOrContainer.tagName.toLowerCase() === "img"
        ? (imageOrContainer as HTMLImageElement)
        : (imageOrContainer.getElementsByTagName("img")[0] ?? undefined);
}

// Given a bg canvas element, which is a canvas element having the bloom-backgroundImage
// class, and the height and width of the parent bloom-canvas, this method attempts to
// make the bgCanvasElement the right size and position to fill as much as possible of the parent,
// rather like object-fit:contain. It is used in two main scenarios: the user may have
// selected a different image, which means we must adjust to suit a different image aspect
// ratio. Or, the size of the container may have changed, e.g., using origami. We must also
// account for the possibility that the image has been cropped, in which case, we want to
// keep the cropped aspect ratio. (Cropping attributes will already have been removed if it
// is a new image.)
// Things are complicated because it's possible the image has not loaded yet, so we can't
// get its natural dimensions to figure an aspect ratio. In this case, the method arranges
// to be called again after the image loads or a timeout.
// A further complication is that the image may fail to load, so we never get natural
// dimensions. In this case, we expand the bgCanvasElement to the full size of the container so
// all the space is available to display the error icon and message.
function adjustBackgroundImageSizeToFit(
    state: BackgroundImageManagerState,
    bloomCanvas: HTMLElement,
    // The canvas element div that contains the background image.
    // (Since this is the background that we overlay things on, it is itself a
    // canvas element only in the sense that it has the same HTML structure in order to
    // allow many commands and functions to work on it as if it were an ordinary canvas element.)
    bgCanvasElement: HTMLElement,
    // if this is set true, we've updated the src of the background image and want to
    // ignore any cropping (assumes the img doesn't have any
    // cropping-related style settings) and just adjust the canvas element to fit the image.
    // We'll always have to wait for it to load in this case, otherwise, we may get
    // the dimensions of a previous image.
    useSizeOfNewImage: boolean,
    getActiveElement: () => HTMLElement | undefined,
    alignControlFrameWithActiveElement: () => void,
): Promise<void> {
    const { width: bloomCanvasWidth, height: bloomCanvasHeight } =
        getExactClientSize(bloomCanvas);
    if (bloomCanvasWidth <= 0 || bloomCanvasHeight <= 0) {
        // Nothing useful can be computed from a box with no area, and the numbers
        // we would write are not neutral: they become the baseline that later
        // resizes scale, so the picture ends up somewhere arbitrary. A bloom-canvas
        // in a table cell is in this state during page load, because the table lays
        // itself out with JavaScript after Bloom's page-load pass; tableEditing.ts
        // asks for a refit once the cell has its real size. A hidden bloom-canvas is
        // in this state too. (A hidden bloom-canvas with a border reports a negative
        // size, since getExactClientSize subtracts the border from a zero bounding
        // rectangle.)
        return Promise.resolve();
    }
    let imgAspectRatio =
        bgCanvasElement.clientWidth / bgCanvasElement.clientHeight;
    const img = getImageFromCanvasElement(bgCanvasElement);
    let failedImage = false;
    // We don't ever expect there not to be an img. If it happens, we'll just do nothing.
    if (!img) {
        return Promise.resolve();
    }
    // The image may not have loaded yet or may have failed to load.  If either of these
    // cases is true, then the naturalHeight and naturalWidth will be zero.  If the image
    // failed to load, a special class is added to the image to indicate this fact (if all
    // goes well).  However, we may know that this is called in response to a new image, in
    // which case the class may not have been added yet.
    // We conclude that the image has truly failed if 1) we don't have natural dimensions set
    // to something other than zero, 2) we are not waiting for new dimensions, and 3) the
    // image has the special class indicating that it failed to load.  (The class is supposed
    // to be removed when we change the src attribute, which leads to a new load attempt.)
    failedImage =
        // As of BL-15441, we use css instead of real placeHolder.png files but still set src="placeHolder.png"
        // to indicate placeholders. Treat this case as a failed image for dimensions purposes
        isPlaceHolderImage(img.getAttribute("src")) ||
        (img.naturalHeight === 0 && // not loaded successfully (yet)
            !useSizeOfNewImage && // not waiting for new dimensions
            img.classList.contains("bloom-imageLoadError")); // error occurred while trying to load
    if (failedImage) {
        // If the image failed to load, just use the container aspect ratio to fill up
        // the container with the error message (alt attribute string).
        imgAspectRatio = bloomCanvasWidth / bloomCanvasHeight;
    } else if (
        img.naturalHeight === 0 ||
        img.naturalWidth === 0 ||
        useSizeOfNewImage
    ) {
        // if we don't have a height and width, or we know the image src changed
        // and have not yet waited for new dimensions, go ahead and wait.
        // Return a promise that resolves when the image loads or after a timeout.
        return new Promise<void>((resolve) => {
            const handle = setTimeout(
                () => {
                    adjustBackgroundImageSizeToFit(
                        state,
                        bloomCanvas,
                        bgCanvasElement,
                        // after the timeout we don't consider that we MUST wait if we have dimensions
                        false,
                        getActiveElement,
                        alignControlFrameWithActiveElement,
                    ).then(resolve);
                },
                // I think this is long enough that we won't be seeing obsolete data (from a previous src).
                // OTOH it's not hopelessly long for the user to wait when we don't get an onload.
                // If by any chance this happens when the image really isn't loaded enough to
                // have naturalHeight/Width, the zero checks above will force another iteration.
                100,
                // somehow Typescript is confused and thinks this is a NodeJS version of setTimeout.
            ) as unknown as number;
            // preferably we update when we are loaded.
            // Remove any existing listener to prevent duplicates.
            clearImageLoadListener(state, img);
            const loadListener = () => {
                clearTimeout(handle);
                adjustBackgroundImageSizeToFit(
                    state,
                    bloomCanvas,
                    bgCanvasElement,
                    false, // when this call happens we have the new dimensions.
                    getActiveElement,
                    alignControlFrameWithActiveElement,
                ).then(resolve);
                state.bgImageLoadListeners.delete(img);
            };
            state.bgImageLoadListeners.set(img, loadListener);
            img.addEventListener("load", loadListener, {
                once: true,
            });
        });
    } else if (img.style.width) {
        // there is established cropping. Use the cropped size to determine the
        // aspect ratio.
        imgAspectRatio =
            pxToNumber(bgCanvasElement.style.width) /
            pxToNumber(bgCanvasElement.style.height);
    } else {
        // not cropped, so we can use the natural dimensions
        imgAspectRatio = img.naturalWidth / img.naturalHeight;
    }

    const oldCeWidth = pxToNumber(
        bgCanvasElement.style.width,
        bgCanvasElement.clientWidth,
    );
    const oldCeHeight = pxToNumber(
        bgCanvasElement.style.height,
        bgCanvasElement.clientHeight,
    );
    const containerAspectRatio = bloomCanvasWidth / bloomCanvasHeight;
    const fitCoverMode = img?.classList.contains("bloom-imageObjectFit-cover");
    let matchWidthOfContainer = imgAspectRatio > containerAspectRatio;
    if (fitCoverMode) {
        // A cover-mode picture always fills the bloom-canvas, so it always gets the bleed: the
        // canvas element covers the bloom-canvas plus kBackgroundImageBleedPx on every side.
        const coverWidth = bloomCanvasWidth + 2 * kBackgroundImageBleedPx;
        const coverHeight = bloomCanvasHeight + 2 * kBackgroundImageBleedPx;
        matchWidthOfContainer = imgAspectRatio > coverWidth / coverHeight;
        // In case it is NOT already cropped, its size will be 100%, so we must capture
        // this before we change the parent.
        const oldBoxWidth = pxToNumber(img.style.width) || img.clientWidth;
        // This is the height it would be if not cropped.
        const oldBoxHeight =
            (oldBoxWidth * img.naturalHeight) / img.naturalWidth;
        const oldBoxLeft = pxToNumber(img.style.left) || 0;
        const oldBoxTop = pxToNumber(img.style.top) || 0; // negative
        // The arithmetic below is about the rectangle the element shows. For a picture that
        // Rotate Right has rotated 90 or 270 degrees, that is the img box with its two
        // dimensions swapped, about the same centre; see getShownContentRectangle.
        const isQuarterRotation =
            getImageContentTransform(img).quarterRotations % 2 === 1;
        const oldImgWidth = isQuarterRotation ? oldBoxHeight : oldBoxWidth;
        const oldImgHeight = isQuarterRotation ? oldBoxWidth : oldBoxHeight;
        const oldImgLeft = oldBoxLeft + oldBoxWidth / 2 - oldImgWidth / 2;
        const oldImgTop = oldBoxTop + oldBoxHeight / 2 - oldImgHeight / 2;
        // make the canvas element fill the container
        bgCanvasElement.style.width = coverWidth + "px";
        bgCanvasElement.style.height = coverHeight + "px";
        bgCanvasElement.style.left = -kBackgroundImageBleedPx + "px";
        bgCanvasElement.style.top = -kBackgroundImageBleedPx + "px";
        //
        matchWidthOfContainer = !matchWidthOfContainer;
        let scale: number;
        let newImgLeft: number;
        let newImgTop: number;
        // crop the image (or adjust its cropping) to fill the container
        if (matchWidthOfContainer) {
            // image is taller than a perfect fit, so it will fill the width and be cropped
            // (more than before) in height.
            const ceScale = coverWidth / oldCeWidth;
            const minScale = coverWidth / oldImgWidth;
            scale = Math.max(ceScale, minScale);
            newImgLeft = oldImgLeft * scale; //same fraction cropped in width
            const previouslyHiddenAtTop = -oldImgTop * scale;
            const previouslyHiddenAtBottom =
                (oldImgHeight + oldImgTop - oldCeHeight) * scale;
            // this might be negative, if the container got shorter in aspect ratio.
            // That is, possibly keeping the same top cropping would leave space at the bottom
            const excessHeight =
                oldImgHeight * scale -
                coverHeight -
                previouslyHiddenAtTop -
                previouslyHiddenAtBottom;
            newImgTop = Math.min(-previouslyHiddenAtTop - excessHeight / 2, 0);
        } else {
            // image is wider than a perfect fit, so it will fill the height and be cropped
            // (more than before) in width.
            const ceScale = coverHeight / oldCeHeight;
            // we must scale it up enough to fill the height of the container.
            const minScale = coverHeight / oldImgHeight;
            scale = Math.max(ceScale, minScale);
            newImgTop = oldImgTop * scale; //same fraction cropped in height
            const previouslyHiddenAtLeft = -oldImgLeft * scale;
            const previouslyHiddenAtRight =
                (oldImgWidth + oldImgLeft - oldCeWidth) * scale;
            const excessWidth =
                oldImgWidth * scale -
                coverWidth -
                previouslyHiddenAtLeft -
                previouslyHiddenAtRight;
            newImgLeft = Math.min(-previouslyHiddenAtLeft - excessWidth / 2, 0);
        }
        // Back from the rectangle the element shows to the img box, which is what we write.
        const newBoxWidth = oldBoxWidth * scale;
        const newBoxHeight = oldBoxHeight * scale;
        img.style.width = newBoxWidth + "px";
        img.style.left =
            newImgLeft + (oldImgWidth * scale) / 2 - newBoxWidth / 2 + "px";
        img.style.top =
            newImgTop + (oldImgHeight * scale) / 2 - newBoxHeight / 2 + "px";
    } else {
        // If matchWidthOfContainer, the size of the image is width-limited: the image is wider
        // than a perfect fit, so it will fill the width of the container and have a smaller height.
        const fittedWidth = matchWidthOfContainer
            ? bloomCanvasWidth
            : bloomCanvasHeight * imgAspectRatio;
        const fittedHeight = matchWidthOfContainer
            ? bloomCanvasWidth / imgAspectRatio
            : bloomCanvasHeight;
        const { width: imgWidth, height: imgHeight } =
            getBackgroundImageSizeWithBleed(
                fittedWidth,
                fittedHeight,
                bloomCanvasWidth,
                bloomCanvasHeight,
            );
        bgCanvasElement.style.width = imgWidth + "px";
        bgCanvasElement.style.height = imgHeight + "px";
        bgCanvasElement.style.left = (bloomCanvasWidth - imgWidth) / 2 + "px";
        bgCanvasElement.style.top = (bloomCanvasHeight - imgHeight) / 2 + "px";
        // If the image was cropped, we want to adjust the cropping to the new size.
        // If it wasn't cropped, we want to leave it alone (it will default to fitting
        // within the canvas element).
        // Note that if useSizeOfNewImage is true, we assume there is no cropping yet,
        // so we don't do this adjustment.
        if (!useSizeOfNewImage && img?.style.width) {
            // need to adjust image settings to preserve cropping
            // Note that style.width can have fractional values, while clientWidth is always
            // rounded to an integer value. So we want to use style.width values (if possible)
            // for greater accuracy in scaling. (BL-15464)
            const newCeWidth = pxToNumber(
                bgCanvasElement.style.width,
                bgCanvasElement.clientWidth,
            );
            const scale = newCeWidth / oldCeWidth;
            img.style.width = pxToNumber(img.style.width) * scale + "px";
            img.style.left = pxToNumber(img.style.left) * scale + "px";
            img.style.top = pxToNumber(img.style.top) * scale + "px";
        }
    }
    // Ensure that the missing image message is displayed without being cropped.
    // See BL-14241.
    if (failedImage && img && img.style && img.style.width.length > 0) {
        const imgLeft = pxToNumber(img.style.left);
        const imgTop = pxToNumber(img.style.top);
        if (imgLeft < 0 || imgTop < 0) {
            // The failed image was cropped. Remove the cropping to facilitate displaying the error state.
            img.setAttribute(
                "data-style",
                `left:${img.style.left}; width:${img.style.width}; top:${img.style.top};`,
            );
            const imgWidth = pxToNumber(img.style.width);
            console.warn(
                `Missing image: resetting left from ${imgLeft} to 0, top from ${imgTop} to 0, and width from ${imgWidth} to ${
                    imgWidth + imgLeft
                }`,
            );
            img.style.left = "0px";
            img.style.top = "0px";
            img.style.width = imgWidth + imgLeft + "px";
        }
    }
    alignControlFrameWithActiveElement();
    if (bgCanvasElement === getActiveElement()) {
        // Rerender the image's controls, since we may need to enable the Expand Image button since the size has changed.
        // (When the page is first loaded, we adjust the background image though it is NOT the active element;
        // in that case, we must not try to render the controls as if they belonged to it.)
        renderCanvasElementContextControls(bgCanvasElement, false);
    }
    clearImageLoadListener(state, img);
    return Promise.resolve();
}
