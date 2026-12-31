// Reusable availability rule fragments for canvas controls.
//
// This module centralizes `visible`/`enabled` rules that are reused by multiple
// canvas-element control configurations. `canvasElementControlRegistry.ts`
// composes these rules per canvas element type to keep each configuration
// concise and declarative.
//
// Runtime flow:
// 1) `buildCanvasElementControlRegistryContext()` computes `IControlContext` facts.
// 2) `canvasControlResolution.ts` evaluates these rules per surface (toolbar/menu/panel).
// 3) `canvasControlRegistry.ts` provides the concrete command/panel implementations
//    that are filtered by these rules.
//
// Keep rule objects behavior-focused and side-effect free.
import { AvailabilityRulesMap } from "./canvasControlTypes";
import { isRepeatedPicture } from "./canvasElementConstants";
import { pageAllowsCanvasElements } from "./canvasElementDomUtils";
import { playsWithRestOfBook } from "../games/GameInfo";

export const imageAvailabilityRules: AvailabilityRulesMap = {
    chooseImage: {
        visible: (ctx) => ctx.hasImage,
        enabled: (ctx) => ctx.canModifyImage,
    },
    pasteImage: {
        visible: (ctx) => ctx.hasImage,
        enabled: (ctx) => ctx.canModifyImage,
    },
    copyImage: {
        visible: (ctx) => ctx.hasImage,
        enabled: (ctx) => ctx.hasRealImage,
    },
    resetImage: {
        visible: (ctx) => ctx.hasImage,
        // Reset Image puts the picture back the way it arrived, so it applies to a crop, to a
        // rotation or a mirror of the picture, and to a rotation of its box.
        enabled: (ctx) =>
            ctx.isCropped || ctx.isImageContentTransformed || ctx.isBoxRotated,
    },
    rotateRight: {
        // Navigation buttons are not rotated.
        visible: (ctx) => ctx.hasImage && !ctx.isNavigationButton,
        enabled: (ctx) => ctx.hasRealImage && ctx.canModifyImage,
    },
    flipImage: {
        visible: (ctx) => ctx.hasImage,
        enabled: (ctx) => ctx.hasRealImage && ctx.canModifyImage,
    },
    editWithAi: {
        // Only offered when the AI Image Editing experimental feature is turned on.
        // Two cases are allowed, and the user must be able to modify the image in both:
        //   - An empty placeholder slot. The editor's "create" tools make an image with
        //     no source, so an empty slot is a perfectly good thing to launch on
        //     (BL-16744). Its format is not examined: the user is going to make a new
        //     image, not edit placeHolder.png.
        //   - A real raster image whose format the editor can actually open, so the item
        //     stays disabled for e.g. an svg.
        // A broken image (hasImage, but neither real nor a placeholder) stays disabled:
        // there is nothing to edit and nothing the user asked to fill.
        visible: (ctx) => ctx.aiImageEditingAvailable && ctx.hasImage,
        enabled: (ctx) =>
            ctx.canModifyImage &&
            (ctx.isPlaceholderImage ||
                (ctx.hasRealImage && ctx.imageIsAiEditableFormat)),
    },
    missingMetadata: {
        surfacePolicy: {
            toolbar: {
                visible: (ctx) => ctx.hasRealImage && ctx.missingMetadata,
            },
            menu: {
                visible: (ctx) => ctx.hasImage && ctx.canModifyImage,
                enabled: (ctx) => ctx.hasRealImage,
            },
        },
    },
    expandToFillSpace: {
        visible: (ctx) => ctx.isBackgroundImage,
        enabled: (ctx) => ctx.canExpandBackgroundImage,
    },
    imageFieldType: {
        visible: (ctx) =>
            ctx.isCustomPage && ctx.hasImage && !ctx.isNavigationButton,
    },
    becomeBackground: {
        visible: (ctx) =>
            ctx.hasImage &&
            ctx.hasRealImage &&
            !ctx.isNavigationButton &&
            !ctx.isBackgroundImage &&
            pageAllowsCanvasElements(ctx.page),
    },
    imageBackground: {
        visible: (ctx) => ctx.hasImage,
        enabled: (ctx) => ctx.hasRealImage,
    },
};

export const videoAvailabilityRules: AvailabilityRulesMap = {
    chooseVideo: {
        visible: (ctx) => ctx.hasVideo,
    },
    recordVideo: {
        visible: (ctx) => ctx.hasVideo,
    },
    playVideoEarlier: {
        visible: (ctx) => ctx.hasVideo,
        enabled: (ctx) => ctx.hasPreviousVideoContainer,
    },
    playVideoLater: {
        visible: (ctx) => ctx.hasVideo,
        enabled: (ctx) => ctx.hasNextVideoContainer,
    },
};

export const audioAvailabilityRules: AvailabilityRulesMap = {
    chooseAudio: {
        visible: (ctx) => ctx.canChooseAudioForElement,
    },
    // The values that it offers come from a game, so it is only on a page that is part of one.
    gameValue: {
        visible: (ctx) =>
            ctx.hasImage &&
            !ctx.isBackgroundImage &&
            !ctx.isButton &&
            !ctx.hasDraggableId &&
            !!ctx.page &&
            (isRepeatedPicture(ctx.canvasElement) ||
                playsWithRestOfBook(ctx.page)),
        enabled: (ctx) => ctx.hasRealImage,
    },
};

export const textAvailabilityRules: AvailabilityRulesMap = {
    format: {
        visible: (ctx) => ctx.hasFormatTarget,
    },
    copyText: {
        // Keep this available whenever the element has text. The command
        // intentionally falls back to copying the whole active element when
        // there is no range selection.
        visible: (ctx) => ctx.hasText,
    },
    pasteText: {
        visible: (ctx) => ctx.hasText,
        enabled: (ctx) => ctx.hasClipboardText,
    },
    autoHeight: {
        visible: (ctx) => ctx.hasText && !ctx.isButton,
    },
    language: {
        visible: (ctx) => {
            const translationGroup = ctx.canvasElement.getElementsByClassName(
                "bloom-translationGroup",
            )[0] as HTMLElement | undefined;
            if (
                !ctx.isCustomPage ||
                ctx.isNavigationButton ||
                !translationGroup ||
                translationGroup.getElementsByClassName("bloom-editable")
                    .length === 0
            ) {
                return false;
            }

            const tags = [
                ctx.languageNameValues.language1Tag,
                ctx.languageNameValues.language2Tag,
                ctx.languageNameValues.language3Tag,
            ].filter((tag): tag is string => !!tag);
            return new Set(tags).size > 1;
        },
    },
    fieldType: {
        visible: (ctx) => {
            const translationGroup = ctx.canvasElement.getElementsByClassName(
                "bloom-translationGroup",
            )[0] as HTMLElement | undefined;
            return (
                ctx.isCustomPage &&
                !ctx.isNavigationButton &&
                !!translationGroup &&
                translationGroup.getElementsByClassName("bloom-editable")
                    .length > 0
            );
        },
    },
    fillBackground: {
        visible: (ctx) => ctx.isRectangle,
    },
};

export const bubbleAvailabilityRules: AvailabilityRulesMap = {
    addChildBubble: {
        visible: (ctx) => ctx.canHaveChildBubbles && !ctx.isInCanvasGame,
    },
};

export const layerAvailabilityRules: AvailabilityRulesMap = {
    layer: {
        // The background image is always at the very back, so it has no layer to change.
        visible: (ctx) => !ctx.isBackgroundImage,
        // The whole submenu is disabled when there is nothing to move past, i.e. this is the
        // only movable element on its canvas. Each command inside it is further disabled in
        // the direction the element cannot go (see makeLayerMenuItem).
        enabled: (ctx) => ctx.canBringForward || ctx.canSendBackward,
    },
};

export const wholeElementAvailabilityRules: AvailabilityRulesMap = {
    duplicate: {
        visible: (ctx) => !ctx.isBackgroundImage && !ctx.isSpecialGameElement,
        enabled: (ctx) => !ctx.isNeededByGameScript,
    },
    delete: {
        surfacePolicy: {
            toolbar: {
                visible: (ctx) =>
                    !ctx.isBackgroundImage && !ctx.isSpecialGameElement,
            },
            menu: {
                visible: true,
            },
        },
        enabled: (ctx) => {
            if (ctx.isBackgroundImage) {
                return ctx.hasRealImage;
            }
            if (ctx.isSpecialGameElement || ctx.isNeededByGameScript) {
                return false;
            }
            return true;
        },
    },
    toggleDraggable: {
        visible: (ctx) => ctx.canToggleDraggability,
    },
    togglePartOfRightAnswer: {
        visible: (ctx) => ctx.hasDraggableId && ctx.isInDraggableGame,
    },
    // These three commands show only on a multiple-choice page. An item is an answer choice, or something
    // that the player can move, or neither; only a choice can be marked as a right answer.
    toggleGameChoice: {
        visible: (ctx) => ctx.canBeGameChoice,
    },
    toggleGameChoiceCorrect: {
        visible: (ctx) => ctx.canBeGameChoice && ctx.isGameChoice,
    },
    togglePlayerCanMove: {
        visible: (ctx) => ctx.canLetPlayerMove,
    },
};
