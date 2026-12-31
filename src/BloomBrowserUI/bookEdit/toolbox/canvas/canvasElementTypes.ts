// The canonical set of supported canvas element types.
//
// This type is used by the declarative canvasElementControlRegistry and by
// legacy inference/migration code.

export type CanvasElementType =
    | "image"
    | "video"
    | "sound"
    | "rectangle"
    | "drawer"
    | "speech"
    | "caption"
    | "table"
    | "book-link-grid"
    | "navigation-image-button"
    | "navigation-image-with-label-button"
    | "navigation-label-button"
    | "none";
