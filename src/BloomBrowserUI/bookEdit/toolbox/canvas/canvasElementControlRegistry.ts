// Declarative canvas element control registry.
//
// This file is the per-element source of truth for which controls appear on each
// surface:
// - `menuSections`: which menu section groups are shown and in what order
// - `toolbar`: which context-toolbar controls are shown and in what order
// - `toolPanel`: which right-side toolbox panel sections are shown
// - `availabilityRules`: per-control visibility/enabled policy overrides
//
// Supporting modules:
// - `canvasControlRegistry.ts` provides concrete control implementations and section maps.
// - `canvasControlAvailabilityRules.ts` provides shared policy fragments composed here.
// - `canvasControlResolution.ts` resolves this registry into concrete UI rows/buttons.
//
// Design intent: keep each element type's control configuration explicit and
// readable, while leaving the concrete command/panel implementations in
// `canvasControlRegistry.ts`.
//
// Every element type lists the `layer` section (the "Layer" submenu that changes stacking
// order) just before `wholeElement`; its availability rules hide it for the background image,
// which must always stay at the back.
import { CanvasElementType } from "./canvasElementTypes";
import {
    ICanvasElementControlConfiguration,
    AvailabilityRulesMap,
} from "./canvasControlTypes";
import {
    audioAvailabilityRules,
    bubbleAvailabilityRules,
    imageAvailabilityRules,
    layerAvailabilityRules,
    textAvailabilityRules,
    videoAvailabilityRules,
    wholeElementAvailabilityRules,
} from "./canvasControlAvailabilityRules";

const mergeRules = (...rules: AvailabilityRulesMap[]): AvailabilityRulesMap => {
    return rules.reduce<AvailabilityRulesMap>((result, rule) => {
        return {
            ...result,
            ...rule,
        };
    }, {});
};

export const imageCanvasElementControls: ICanvasElementControlConfiguration = {
    type: "image",
    // Shared definition: image elements can appear on standard canvas pages and
    // also as game pieces created from the Game tool.
    // `gameDraggable` is intentionally listed here so game pages can surface
    // draggable commands; availability rules/context keep it hidden on non-game pages.
    menuSections: [
        "image",
        "imageArrangement",
        "imageSettings",
        "audio",
        "gameDraggable",
        "gameChoice",
        "layer",
        "wholeElement",
    ],
    toolbar: [
        "missingMetadata",
        "chooseImage",
        "pasteImage",
        "expandToFillSpace",
        "spacer",
        "duplicate",
        "delete",
    ],
    toolPanel: [],
    availabilityRules: mergeRules(
        imageAvailabilityRules,
        audioAvailabilityRules,
        layerAvailabilityRules,
        wholeElementAvailabilityRules,
    ),
};

export const videoCanvasElementControls: ICanvasElementControlConfiguration = {
    type: "video",
    // Shared definition: video elements are used both in normal canvas editing
    // and as game pieces on game pages.
    // `gameDraggable` is game-only in practice; non-game pages resolve this
    // section to no visible rows via runtime availability.
    menuSections: [
        "video",
        "gameDraggable",
        "gameChoice",
        "layer",
        "wholeElement",
    ],
    toolbar: ["chooseVideo", "recordVideo", "spacer", "duplicate", "delete"],
    toolPanel: [],
    availabilityRules: mergeRules(
        videoAvailabilityRules,
        layerAvailabilityRules,
        wholeElementAvailabilityRules,
    ),
};

export const soundCanvasElementControls: ICanvasElementControlConfiguration = {
    type: "sound",
    // Shared definition: sound elements are used in regular canvas content and
    // can also participate in game layouts.
    // `gameDraggable` is included for game contexts and intentionally resolves
    // to no rows on non-game pages.
    menuSections: ["audio", "gameDraggable", "layer", "wholeElement"],
    toolbar: ["duplicate", "delete"],
    toolPanel: [],
    availabilityRules: mergeRules(
        audioAvailabilityRules,
        layerAvailabilityRules,
        wholeElementAvailabilityRules,
    ),
};

export const rectangleBubbleCanvasElementControls: ICanvasElementControlConfiguration =
    {
        type: "rectangle",
        // Shared definition: rectangular bubble elements are used in standard canvas
        // pages and can also appear as fixed game pieces.
        menuSections: [
            "audio",
            "bubble",
            "text",
            "gameChoice",
            "layer",
            "wholeElement",
        ],
        toolbar: ["format", "spacer", "duplicate", "delete"],
        toolPanel: ["bubble", "text", "outline"],
        availabilityRules: mergeRules(
            audioAvailabilityRules,
            bubbleAvailabilityRules,
            textAvailabilityRules,
            layerAvailabilityRules,
            wholeElementAvailabilityRules,
        ),
    };

// What a drawer on a game page is for is all done by dragging: things into it and out of it. Whatever the Layer menu does,
// CanvasElementDrawers.ts keeps it behind what is in it.
export const drawerCanvasElementControls: ICanvasElementControlConfiguration = {
    type: "drawer",
    menuSections: ["layer", "wholeElement"],
    toolbar: ["duplicate", "delete"],
    toolPanel: [],
    availabilityRules: mergeRules(
        layerAvailabilityRules,
        wholeElementAvailabilityRules,
    ),
};

export const speechCanvasElementControls: ICanvasElementControlConfiguration = {
    type: "speech",
    // Shared definition: speech bubbles are used in normal canvas pages and
    // are also a primary game piece type.
    // `gameDraggable` is listed so game pages can expose drag-specific commands;
    // it remains hidden outside game context.
    menuSections: [
        "audio",
        "bubble",
        "gameDraggable",
        "gameChoice",
        "text",
        "layer",
        "wholeElement",
    ],
    toolbar: ["format", "spacer", "duplicate", "delete"],
    toolPanel: ["bubble", "text", "outline"],
    availabilityRules: mergeRules(
        audioAvailabilityRules,
        bubbleAvailabilityRules,
        textAvailabilityRules,
        layerAvailabilityRules,
        wholeElementAvailabilityRules,
    ),
};

export const captionCanvasElementControls: ICanvasElementControlConfiguration =
    {
        type: "caption",
        // Shared definition: caption elements are used in regular canvas editing
        // and can also be used as game pieces.
        // `gameDraggable` is included for game behavior and is not shown on
        // non-game pages because availability gates it.
        menuSections: [
            "audio",
            "bubble",
            "gameDraggable",
            "gameChoice",
            "text",
            "layer",
            "wholeElement",
        ],
        toolbar: ["format", "spacer", "duplicate", "delete"],
        toolPanel: ["bubble", "text", "outline"],
        availabilityRules: mergeRules(
            audioAvailabilityRules,
            bubbleAvailabilityRules,
            textAvailabilityRules,
            layerAvailabilityRules,
            wholeElementAvailabilityRules,
        ),
    };

export const tableCanvasElementControls: ICanvasElementControlConfiguration = {
    type: "table",
    // A table carries its own in-page affordances for everything inside it:
    // pills for the table, the row and the column, edge insert buttons, and
    // right-click menus. So the canvas surfaces only what belongs to the
    // element as a whole, such as its Layer and Duplicate and Delete.
    menuSections: ["layer", "wholeElement"],
    toolbar: ["duplicate", "delete"],
    toolPanel: [],
    availabilityRules: mergeRules(
        layerAvailabilityRules,
        wholeElementAvailabilityRules,
        {
            // Duplicating a table is making one, so it goes where the rest of table
            // creation goes when the feature is not available. Delete stays: the user
            // must always be able to get rid of something they cannot edit.
            duplicate: {
                visible: (ctx) => ctx.tablesMayBeRestructured,
            },
        },
    ),
};

export const bookLinkGridControls: ICanvasElementControlConfiguration = {
    type: "book-link-grid",
    menuSections: ["linkGrid", "layer", "wholeElement"],
    toolbar: ["linkGridChooseBooks", "spacer", "duplicate", "delete"],
    toolPanel: ["text"],
    availabilityRules: {
        ...layerAvailabilityRules,
        textColor: "exclude",
    },
};

export const navigationImageButtonControls: ICanvasElementControlConfiguration =
    {
        type: "navigation-image-button",
        menuSections: [
            "url",
            "image",
            "imageArrangement",
            "imageSettings",
            "layer",
            "wholeElement",
        ],
        toolbar: [
            "setDestination",
            "chooseImage",
            "pasteImage",
            "spacer",
            "duplicate",
            "delete",
        ],
        toolPanel: ["text", "imagePanel"],
        availabilityRules: {
            ...mergeRules(
                imageAvailabilityRules,
                textAvailabilityRules,
                layerAvailabilityRules,
                wholeElementAvailabilityRules,
            ),
            setDestination: {
                visible: true,
            },
            imageFillMode: {
                visible: (ctx) => ctx.hasImage,
            },
            textColor: {
                visible: (ctx) => ctx.hasText,
            },
            backgroundColor: {
                visible: true,
            },
            missingMetadata: {
                // Keep metadata editing in the menu for navigation buttons,
                // but do not show it as a toolbar icon.
                surfacePolicy: {
                    toolbar: {
                        visible: false,
                    },
                    menu: {
                        visible: (ctx) => ctx.hasImage && ctx.canModifyImage,
                        enabled: (ctx) => ctx.hasRealImage,
                    },
                },
            },
        },
    };

export const navigationImageWithLabelButtonControls: ICanvasElementControlConfiguration =
    {
        type: "navigation-image-with-label-button",
        menuSections: [
            "url",
            "image",
            "imageArrangement",
            "imageSettings",
            "text",
            "layer",
            "wholeElement",
        ],
        toolbar: [
            "setDestination",
            "chooseImage",
            "pasteImage",
            "spacer",
            "duplicate",
            "delete",
        ],
        toolPanel: ["text", "imagePanel"],
        availabilityRules: {
            ...mergeRules(
                imageAvailabilityRules,
                textAvailabilityRules,
                layerAvailabilityRules,
                wholeElementAvailabilityRules,
            ),
            setDestination: {
                visible: true,
            },
            imageFillMode: {
                visible: (ctx) => ctx.hasImage,
            },
            textColor: {
                visible: (ctx) => ctx.hasText,
            },
            backgroundColor: {
                visible: true,
            },
            missingMetadata: {
                // Keep metadata editing in the menu for navigation buttons,
                // but do not show it as a toolbar icon.
                surfacePolicy: {
                    toolbar: {
                        visible: false,
                    },
                    menu: {
                        visible: (ctx) => ctx.hasImage && ctx.canModifyImage,
                        enabled: (ctx) => ctx.hasRealImage,
                    },
                },
            },
        },
    };

export const navigationLabelButtonControls: ICanvasElementControlConfiguration =
    {
        type: "navigation-label-button",
        menuSections: ["url", "text", "layer", "wholeElement"],
        toolbar: ["setDestination", "spacer", "duplicate", "delete"],
        toolPanel: ["text"],
        availabilityRules: {
            ...mergeRules(
                textAvailabilityRules,
                layerAvailabilityRules,
                wholeElementAvailabilityRules,
            ),
            setDestination: {
                visible: true,
            },
            backgroundColor: {
                visible: true,
            },
        },
    };

export const noneCanvasElementControls: ICanvasElementControlConfiguration = {
    type: "none",
    menuSections: ["formatTarget", "layer", "wholeElement"],
    toolbar: ["format", "spacer", "duplicate", "delete"],
    toolPanel: [],
    availabilityRules: mergeRules(
        textAvailabilityRules,
        layerAvailabilityRules,
        wholeElementAvailabilityRules,
    ),
};

export const canvasElementControlRegistry: Record<
    CanvasElementType,
    ICanvasElementControlConfiguration
> = {
    image: imageCanvasElementControls,
    video: videoCanvasElementControls,
    sound: soundCanvasElementControls,
    rectangle: rectangleBubbleCanvasElementControls,
    drawer: drawerCanvasElementControls,
    speech: speechCanvasElementControls,
    caption: captionCanvasElementControls,
    table: tableCanvasElementControls,
    "book-link-grid": bookLinkGridControls,
    "navigation-image-button": navigationImageButtonControls,
    "navigation-image-with-label-button":
        navigationImageWithLabelButtonControls,
    "navigation-label-button": navigationLabelButtonControls,
    none: noneCanvasElementControls,
};
