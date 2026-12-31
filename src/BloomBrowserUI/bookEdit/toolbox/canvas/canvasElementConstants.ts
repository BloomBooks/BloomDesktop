// split-pane.js and editMode.less know about this too
export const kBackgroundImageClass = "bloom-backgroundImage";

// Used in multiple places (toolbox + page iframe); keep this dependency-light.
export const kBloomButtonClass = "bloom-canvas-button";

// Used in multiple places (toolbox + page iframe); keep this dependency-light.
export const kCanvasElementClass = "bloom-canvas-element";
export const kCanvasElementSelector = `.${kCanvasElementClass}`;

/**
 * Whether `element` is in a canvas element's own content. A table cell's text is not: it is an
 * ordinary text box of fixed size, even when the table is on a Canvas page and so inside a canvas
 * element. But a canvas element inside a cell (a text overlay on an image cell's picture) is, so
 * the nearer of the two boundaries decides.
 */
export function isInCanvasElementOutsideTableCell(element: Element): boolean {
    return !!element
        .closest(`.bloom-cell, ${kCanvasElementSelector}`)
        ?.matches(kCanvasElementSelector);
}

// On a canvas element with a picture: the name of the value that says how often play shows the picture, and
// the value or number of which that is a part. See repeatedPictures.ts.
export const kRepeatAttribute = "data-repeat";
export const kRepeatOfAttribute = "data-repeat-of";

/** Whether play repeats the picture. The box of such an element may have any shape, not just the picture's. */
export function isRepeatedPicture(canvasElement: Element): boolean {
    return canvasElement.hasAttribute(kRepeatAttribute);
}

export const kHasCanvasElementClass = "bloom-has-canvas-element";
// The requestPageContent delay id held for the whole conversion of an old-style background
// image (an img directly in the bloom-canvas) into a background canvas element, cleanup
// included. Shared here because the off-screen capture in bloomEditing.ts refuses to give up
// waiting on this particular delay (see captureContentForExternalProcessing).
export const kBackgroundConversionDelayId = "switchBackgroundToCanvasElement";
// also declared in split-pane.js, which needs it but doesn't want to be a module.
export const kBloomCanvasClass = "bloom-canvas";
export const kBloomCanvasSelector = `.${kBloomCanvasClass}`;
// The class of what comicaljs draws a bloom-canvas's bubbles on: a canvas while it is editing,
// and the svg that it leaves in the page when it stops.
export const kComicalGeneratedClass = "comical-generated";
// The class of the svg that a bloom-canvas keeps, hidden, for each language other than the
// current one (CanvasElementAlternates.ts).
export const kComicalAlternateClass = "comical-alternate";

export const kImageFitModeAttribute = "data-image-fit";
export const kImageFitModeContainValue = "contain";
export const kImageFitModeCoverValue = "cover";

// The class Bloom puts on an image slot, and the selector for it. Lives here rather than in
// bloomImages.ts so that modules which must not drag that file (and everything it imports)
// into their bundle can still name a slot; bloomImages.ts re-exports both. C# knows the same
// name as HtmlDom.kImageContainerClass.
export const kImageContainerClass = "bloom-imageContainer";
export const kImageContainerSelector = `.${kImageContainerClass}`;

// The class Bloom puts on a video slot. Lives here for the same reason as kImageContainerClass;
// videoUtils.ts re-exports it.
export const kVideoContainerClass = "bloom-videoContainer";
