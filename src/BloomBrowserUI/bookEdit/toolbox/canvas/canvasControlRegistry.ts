// Canvas control registry and section map.
//
// This module owns both the declarative registry tables and the concrete
// implementation code behind them.
//
// It defines:
// - `controlRegistry`: each top-level control id mapped to concrete behavior
//   (command actions, menu metadata, toolbar hints, panel component mapping,
//   and helper functions used to carry out those commands).
// - `controlSections`: declarative section groupings used by menu and tool panel
//   surfaces.
//
// How the declarative system composes:
// - `canvasElementControlRegistry.ts` picks section/order for each canvas element type.
// - `canvasControlResolution.ts` resolves those declarations into renderable rows/buttons.
// - `canvasControlAvailabilityRules.ts` + per-element rules decide visibility/enabled state.
// - `canvasPanelControls.tsx` supplies panel UI components referenced here.
//
// Note on sync vs async callbacks:
// - Keep handlers synchronous when they only do immediate DOM/manager work
//   (examples: `toggleDraggable`, `copyText`, `duplicate`, `setDestination`).
// - Use async only when we must await asynchronous APIs
//   (example: `chooseAudio` submenu "Choose..." awaits `showDialogToChooseSoundFileAsync`).
// - Ordinary leaf menu commands close centrally in `CanvasElementContextControls.tsx`.
//   Explicit `runtime.closeMenu(...)` calls here are reserved for cases that
//   need dialog-aware focus handling or submenu-specific menu behavior.
//
// UI invocation sites handle both forms through a shared safe runner so promise
// rejections are not dropped when handlers are called from click events.

import {
    clearPieceMarks,
    doesAnotherPieceHaveSameId,
    doesAnotherPieceShareTarget,
    keepTargetCountWithinPieces,
    setPieceStaysWhereDropped,
} from "../games/gameMarks";
import * as React from "react";
import { SvgIconProps } from "@mui/material";
import { default as ArrowDownwardIcon } from "@mui/icons-material/ArrowDownward";
import { default as ArrowUpwardIcon } from "@mui/icons-material/ArrowUpward";
import { default as CheckIcon } from "@mui/icons-material/Check";
import { default as CircleIcon } from "@mui/icons-material/Circle";
import { default as CopyIcon } from "@mui/icons-material/ContentCopy";
import { default as PasteIcon } from "@mui/icons-material/ContentPaste";
import { default as CopyrightIcon } from "@mui/icons-material/Copyright";
import { default as DeleteIcon } from "@mui/icons-material/DeleteOutline";
import { default as FlipIcon } from "@mui/icons-material/Flip";
import { default as LayersOutlinedIcon } from "@mui/icons-material/LayersOutlined";
import { default as RotateRightIcon } from "@mui/icons-material/RotateRight";
import { default as SearchIcon } from "@mui/icons-material/Search";
import { default as VolumeUpIcon } from "@mui/icons-material/VolumeUp";
import { getWorkspaceBundleExports } from "../../js/workspaceFrames";
import {
    doImageCommand,
    getImageFromContainer,
    getImageUrlFromImageContainer,
    HandleImageError,
    getOwningPageBackgroundColor,
    isOverlayOnBackgroundImage,
    isPlaceHolderImage,
    kImageContainerClass,
    pageBackgroundNeedsTransparency,
    refreshImgTransparentParam,
    refreshTransparentParamsInBloomCanvas,
    setImgTransparentParam,
} from "../../js/bloomImages";
import { doVideoCommand } from "../../js/bloomVideo";
import {
    copySelection,
    GetEditor,
    pasteClipboard,
} from "../../js/bloomEditing";
import { CogIcon } from "../../js/CogIcon";
import { DuplicateIcon } from "../../js/DuplicateIcon";
import { FillSpaceIcon } from "../../js/FillSpaceIcon";
import {
    BringForwardIcon,
    BringToFrontIcon,
    SendBackwardIcon,
    SendToBackIcon,
} from "../../js/LayerIcons";
import type { ZOrderMove } from "../../js/canvasElementManager/CanvasElementZOrder";
import { LinkIcon } from "../../js/LinkIcon";
import { MissingMetadataIcon } from "../../js/MissingMetadataIcon";
import StyleEditor, {
    createStyleDefnIfUndefined,
} from "../../StyleEditor/StyleEditor";
import { editLinkGrid } from "../../js/linkGrid";
import {
    copyAndPlaySoundAsync,
    makeDuplicateOfDragBubble,
    makeTargetForDraggable,
    playSound,
    showDialogToChooseSoundFileAsync,
} from "../games/GameTool";
import {
    hasAnswerTextStyle,
    kGameAnswerStyleDefaults,
    kGameAnswerStyleName,
    toggleGameChoice,
    toggleGameChoiceCorrect,
} from "../games/multipleChoiceAuthoring";
import { showTalkingBookTool } from "../talkingBook/showTalkingBookTool";
import { kBloomBlue } from "../../../bloomMaterialUITheme";
import { trackEvent } from "../../../utils/bloomApi";
import {
    IControlContext,
    IControlDefinition,
    IControlRuntime,
    IControlSection,
    IControlMenuCommandRow,
    SectionId,
    TopLevelControlId,
} from "./canvasControlTypes";
import {
    kBackgroundImageClass,
    kBloomCanvasSelector,
    kRepeatAttribute,
} from "./canvasElementConstants";
import {
    getGameValueChoices,
    isGameValueChoiceOf,
    setGameValue,
} from "../../js/repeatedPictures";
import { getCanvasElementManager } from "./canvasElementPageBridge";
import { joinGameOfLinkedPages } from "../games/joinGameOfLinkedPages";
import { kGameButtonAttribute, kLevelAttribute } from "../games/gamesOfBook";
import { isDraggable, kDraggableIdAttribute } from "./canvasElementDraggables";
import { getTarget } from "bloom-player";
import { setGeneratedDraggableId } from "./CanvasElementItem";
import { launchAiImageEditor } from "../../aiImageEditor/aiImageEditorPageCommands";
import {
    makeFieldTypeMenuItem,
    makeLanguageMenuItem,
} from "./canvasControlTextMenuItems";
import {
    BackgroundColorPanelControl,
    BubbleStylePanelControl,
    ImageFillModePanelControl,
    OutlineColorPanelControl,
    RoundedCornersPanelControl,
    ShowTailPanelControl,
    TextColorPanelControl,
} from "./canvasPanelControls";

const getImageContainer = (ctx: IControlContext): HTMLElement | undefined => {
    const imageContainer = ctx.canvasElement.getElementsByClassName(
        kImageContainerClass,
    )[0] as HTMLElement | undefined;
    if (imageContainer) {
        return imageContainer;
    }
    // Some elements have the img as a direct child with no bloom-imageContainer. Older books
    // have canvas elements like that, and an inline image in a text block is like that too
    // (its wrapper is passed in here as ctx.canvasElement). Such an element serves as its own
    // image container. buildCanvasElementControlRegistryContext falls back the same way when
    // it sets hasImage, and hasImage decides whether these commands are offered.
    return getImageFromContainer(ctx.canvasElement)
        ? ctx.canvasElement
        : undefined;
};

const getImage = (ctx: IControlContext): HTMLImageElement | undefined => {
    const imageContainer = getImageContainer(ctx);
    if (!imageContainer) {
        return undefined;
    }
    return getImageFromContainer(imageContainer) ?? undefined;
};

// Analytics support for the Transparency menu (BL-16716). Keyed by image FILE rather than by
// element, because saving the page rebuilds the DOM and we want the whole sequence of choices
// the user made on one picture, not one entry per surviving element. Session-scoped on purpose:
// what we are after is the person still guessing a minute later, not a history across runs.
const transparencyChoicesByImage = new Map<string, string[]>();

// The image file, with any query string removed.
function imageFileOf(img: HTMLImageElement): string {
    return (img.getAttribute("src") ?? "").split("?")[0];
}

// The key the choice history is filed under. Two things it must NOT be:
//
//  - the raw src, because setImgTransparentParam adds and removes a "?transparent=yes"
//    parameter, so each choice would be filed under a different key from the one before it and
//    the sequence would restart on the very first change;
//  - the file alone, because a page image's src is just its bare name relative to the book
//    folder ("placeholder.png", "aor_AOR_ABC.png"). This map is module-level and lives for the
//    whole run of Bloom, so two books -- or two pages -- using the same file would append to
//    one another's history and produce a sequence no single picture ever went through.
//
// Page id and file together, then: unique across books, since page ids are GUIDs.
function imageHistoryKeyOf(img: HTMLImageElement): string {
    const pageId = img.closest(".bloom-page")?.getAttribute("id") ?? "";
    return `${pageId}/${imageFileOf(img)}`;
}

// Append this choice to the image's sequence and return the whole of it, e.g.
// "auto > transparent > opaque".
function recordTransparencyChoice(
    img: HTMLImageElement,
    from: string,
    to: string,
): string {
    const key = imageHistoryKeyOf(img);
    const choices = transparencyChoicesByImage.get(key) ?? [from];
    choices.push(to);
    transparencyChoicesByImage.set(key, choices);
    return choices.join(" > ");
}

// The current transparency mode of an image, read from its classes. Read at click time rather
// than captured when the menu was built, so that two choices from one open submenu still
// report the mode each was actually made from.
function transparencyModeOf(img: HTMLImageElement): string {
    if (img.classList.contains("bloom-transparent")) return "transparent";
    if (img.classList.contains("bloom-opaque")) return "opaque";
    return "auto";
}

// The image's file type, lower case and without the dot ("png", "jpg", ...). Tells us whether
// the detection failures cluster on photos or on line art.
function imageFormatOf(img: HTMLImageElement): string {
    const src = imageFileOf(img);
    const dot = src.lastIndexOf(".");
    return dot < 0 ? "" : src.substring(dot + 1).toLowerCase();
}

const getVideoContainer = (ctx: IControlContext): HTMLElement | undefined => {
    return ctx.canvasElement.getElementsByClassName(
        "bloom-videoContainer",
    )[0] as HTMLElement | undefined;
};

const getEditable = (ctx: IControlContext): HTMLElement | undefined => {
    return ctx.canvasElement.getElementsByClassName(
        "bloom-editable bloom-visibility-code-on",
    )[0] as HTMLElement | undefined;
};

const getFormatTargetElement = (
    ctx: IControlContext,
): HTMLElement | undefined => {
    const editable = getEditable(ctx);
    if (editable) {
        return editable;
    }

    const candidates = Array.from(
        ctx.canvasElement.querySelectorAll("[class]"),
    ) as HTMLElement[];
    return candidates.find((candidate) =>
        StyleEditor.shouldAllowNonEditableStyleDialogTarget(candidate),
    );
};

const hasRealImage = (img: HTMLImageElement | undefined): boolean => {
    if (!img) {
        return false;
    }

    if (isPlaceHolderImage(img.getAttribute("src"))) {
        return false;
    }

    // If the image actually rendered, it is a real image, even if a stale
    // bloom-imageLoadError class is hanging around. Cover images get a persisted
    // onerror that sets that class (BookData.cs), and their resource load can fail
    // spuriously before bootstrap (see BL-14241); nothing clears the class on a
    // later successful load. naturalWidth is the ground truth: a genuinely broken
    // image has naturalWidth 0, so this still treats those as not-real. See BL-16416.
    if (img.complete && img.naturalWidth > 0) {
        return true;
    }

    if (img.classList.contains("bloom-imageLoadError")) {
        return false;
    }

    if (img.parentElement?.classList.contains("bloom-imageLoadError")) {
        return false;
    }

    return true;
};

const buildDynamicMenuItemFromControl = (
    controlId: TopLevelControlId,
    runtime: IControlRuntime,
    overrides: Partial<IControlMenuCommandRow>,
): IControlMenuCommandRow => {
    const control = controlRegistry[controlId];
    if (control.kind !== "command") {
        throw new Error(
            `Control '${controlId}' must be a command to build a menu row.`,
        );
    }

    return {
        id: control.id,
        l10nId: control.l10nId,
        englishLabel: control.englishLabel,
        ...overrides,
        onSelect:
            overrides.onSelect ??
            (async (rowCtx) => {
                await control.action(rowCtx, runtime);
            }),
    };
};

const modifyClassNames = (
    element: HTMLElement,
    modification: (className: string) => string,
): void => {
    const classList = Array.from(element.classList);
    const newClassList = classList
        .map(modification)
        .filter((className) => className !== "");
    element.classList.remove(...classList);
    element.classList.add(...newClassList);
};

const modifyAllDescendantsClassNames = (
    element: HTMLElement,
    modification: (className: string) => string,
): void => {
    const descendants = element.querySelectorAll("*");
    descendants.forEach((descendant) => {
        modifyClassNames(descendant as HTMLElement, modification);
    });
};

const getCurrentDraggableTarget = (
    ctx: IControlContext,
): HTMLElement | undefined => {
    return ctx.page ? getTarget(ctx.canvasElement) : undefined;
};

// Draggability is represented both by data attributes and by style-family class names.
// Keep both in sync so the element's appearance and game behavior stay consistent.
const toggleDraggability = (ctx: IControlContext): void => {
    const currentDraggableTarget = getCurrentDraggableTarget(ctx);

    if (isDraggable(ctx.canvasElement)) {
        // A target that other pieces share stays for them (makeAnotherPieceForSameTarget).
        if (
            currentDraggableTarget &&
            !doesAnotherPieceShareTarget(ctx.canvasElement)
        ) {
            currentDraggableTarget.ownerDocument
                .getElementById("target-arrow")
                ?.remove();
            currentDraggableTarget.remove();
        }
        ctx.canvasElement.removeAttribute(kDraggableIdAttribute);
        clearPieceMarks(ctx.canvasElement);
        // The pieces left may be too few for the target's count.
        keepTargetCountWithinPieces(currentDraggableTarget);
        if (
            ctx.canvasElement.getElementsByClassName("bloom-editable").length >
            0
        ) {
            modifyAllDescendantsClassNames(ctx.canvasElement, (className) =>
                className.replace(
                    /GameDrag((?:Small|Medium|Large)(?:Start|Center))-style/,
                    "GameText$1-style",
                ),
            );
            ctx.canvasElement.classList.remove("draggable-text");
        }
        return;
    }

    setGeneratedDraggableId(ctx.canvasElement);
    makeTargetForDraggable(ctx.canvasElement);
    const imageContainer = ctx.canvasElement.getElementsByClassName(
        kImageContainerClass,
    )[0] as HTMLElement | undefined;
    if (imageContainer) {
        // Draggables must not also act as hyperlinks in player mode.
        imageContainer.removeAttribute("data-href");
    }

    getCanvasElementManager()?.setActiveElement(ctx.canvasElement);
    if (ctx.canvasElement.getElementsByClassName("bloom-editable").length > 0) {
        modifyAllDescendantsClassNames(ctx.canvasElement, (className) =>
            className.replace(
                /GameText((?:Small|Medium|Large)(?:Start|Center))-style/,
                "GameDrag$1-style",
            ),
        );
        ctx.canvasElement.classList.add("draggable-text");
    }
};

// Says why an object of a scripted game can be neither deleted nor duplicated.
const getNeededByGameTooltip = (ctx: IControlContext): string | undefined =>
    ctx.isNeededByGameScript
        ? "EditTab.Toolbox.GameTool.NeededByGame"
        : undefined;

const togglePartOfRightAnswer = (ctx: IControlContext): void => {
    const draggableId = ctx.canvasElement.getAttribute(kDraggableIdAttribute);
    if (!draggableId) {
        return;
    }

    const currentDraggableTarget = getCurrentDraggableTarget(ctx);
    if (currentDraggableTarget) {
        currentDraggableTarget.ownerDocument
            .getElementById("target-arrow")
            ?.remove();
        if (doesAnotherPieceShareTarget(ctx.canvasElement)) {
            // The target stays for the other pieces; this one gets an id of its own, with no target.
            setGeneratedDraggableId(ctx.canvasElement);
            // The pieces left may be too few for the target's count.
            keepTargetCountWithinPieces(currentDraggableTarget);
        } else {
            currentDraggableTarget.remove();
            // A piece that shares its id with others would still be right in any of their targets.
            if (doesAnotherPieceHaveSameId(ctx.canvasElement)) {
                setGeneratedDraggableId(ctx.canvasElement);
            }
        }
        return;
    }

    makeTargetForDraggable(ctx.canvasElement);
};

// On a multiple-choice page, lets the player move the element freely, such as a ruler to measure with,
// or keeps it in its place again. For bloom-player it is a piece with no target that stays where it is
// dropped. It is no answer, so an answer choice stops being one.
const togglePlayerCanMove = (ctx: IControlContext): void => {
    if (isDraggable(ctx.canvasElement)) {
        ctx.canvasElement.removeAttribute(kDraggableIdAttribute);
        clearPieceMarks(ctx.canvasElement);
        return;
    }
    if (ctx.isGameChoice) {
        toggleGameChoice(ctx.canvasElement);
    }
    setGeneratedDraggableId(ctx.canvasElement);
    setPieceStaysWhereDropped(ctx.canvasElement, true);
};

const makeChooseAudioMenuItemForText = (
    ctx: IControlContext,
    runtime: IControlRuntime,
): IControlMenuCommandRow => {
    const hasTextRecording = ctx.textHasAudio;
    return {
        id: "chooseAudio",
        l10nId: hasTextRecording
            ? "ARecording"
            : "EditTab.Toolbox.DragActivity.None",
        englishLabel: hasTextRecording ? "A Recording" : "None",
        subLabelL10nId: "EditTab.Image.PlayWhenTouched",
        featureName: "canvas",
        icon: React.createElement(VolumeUpIcon, null),
        onSelect: () => {},
        subMenuItems: [
            {
                id: "useTalkingBookTool",
                l10nId: "UseTalkingBookTool",
                englishLabel: "Use Talking Book Tool",
                onSelect: () => {
                    runtime.closeMenu(false);
                    showTalkingBookTool();
                },
            },
        ],
    };
};

// The menu "Game value" of a picture: the value that it shows, by how often it is repeated. The choice in effect is under the label.
const makeGameValueMenuItem = (
    ctx: IControlContext,
): IControlMenuCommandRow => {
    const choices = getGameValueChoices(ctx.page!);
    const current = choices.find((choice) =>
        isGameValueChoiceOf(ctx.canvasElement, choice),
    );
    return {
        id: "gameValue",
        l10nId: "EditTab.Image.GameValue",
        englishLabel: "Game value",
        subLabelL10nId: current?.l10nId,
        subLabel: current
            ? current.label
            : (ctx.canvasElement.getAttribute(kRepeatAttribute) ?? undefined),
        onSelect: () => {},
        subMenuItems: choices.map((choice) => ({
            l10nId: choice.l10nId,
            englishLabel: choice.label,
            icon: React.createElement(CheckIcon, {
                style: {
                    visibility: choice === current ? "visible" : "hidden",
                },
            }),
            onSelect: () => {
                setGameValue(ctx.canvasElement, choice);
                getCanvasElementManager()?.adjustContainerAspectRatio(
                    ctx.canvasElement,
                );
            },
        })),
    };
};

// Exported for unit testing: the labels on these rows have regressed once (the
// play row showed the localized "A Recording" instead of the sound's file name),
// and this is the only way to assert them without a running Bloom.
export const makeChooseAudioMenuItemForImage = (
    ctx: IControlContext,
    runtime: IControlRuntime,
): IControlMenuCommandRow => {
    const currentSoundId =
        ctx.canvasElement.getAttribute("data-sound") ?? "none";
    const imageSoundLabel =
        ctx.currentImageSoundLabel ?? currentSoundId.replace(/\.mp3$/, "");

    return {
        id: "chooseAudio",
        l10nId: ctx.hasCurrentImageSound
            ? undefined
            : "EditTab.Toolbox.DragActivity.None",
        englishLabel: imageSoundLabel === "none" ? "None" : imageSoundLabel,
        subLabelL10nId: "EditTab.Image.PlayWhenTouched",
        featureName: "canvas",
        icon: React.createElement(VolumeUpIcon, null),
        onSelect: () => {},
        subMenuItems: [
            {
                id: "removeAudio",
                l10nId: "EditTab.Toolbox.DragActivity.None",
                englishLabel: "None",
                featureName: "canvas",
                onSelect: () => {
                    ctx.canvasElement.removeAttribute("data-sound");
                    runtime.closeMenu(false);
                },
            },
            {
                id: "playCurrentAudio",
                // Deliberately no l10nId: this row's label is the chosen sound
                // file's name, which must not be replaced by a localized string.
                englishLabel: imageSoundLabel,
                featureName: "canvas",
                // Marks this as the sound currently in effect.
                icon: React.createElement(CheckIcon, null),
                availability: {
                    visible: (itemCtx) => itemCtx.hasCurrentImageSound,
                },
                onSelect: () => {
                    if (ctx.page && currentSoundId !== "none") {
                        playSound(currentSoundId, ctx.page);
                    }
                    runtime.closeMenu(false);
                },
            },
            {
                id: "chooseAudio",
                l10nId: "EditTab.Toolbox.DragActivity.ChooseSound",
                englishLabel: "Choose...",
                featureName: "canvas",
                helpRowL10nId: "EditTab.Toolbox.DragActivity.ChooseSound.Help",
                helpRowEnglish:
                    'You can use elevenlabs.io to create sound effects if your book is non-commercial. Make sure to give credit to "elevenlabs.io".',
                helpRowSeparatorAbove: true,
                onSelect: async () => {
                    runtime.closeMenu(true);
                    const selectedSound =
                        (await showDialogToChooseSoundFileAsync()) as unknown;
                    if (typeof selectedSound !== "string" || !ctx.page) {
                        return;
                    }

                    // The plain file name, deliberately NOT URL-encoded; C# reads it straight
                    // back as a file name. See the encoding conventions note on UrlPathString.cs.
                    ctx.canvasElement.setAttribute("data-sound", selectedSound);
                    void copyAndPlaySoundAsync(selectedSound, ctx.page, false);
                },
            },
        ],
    };
};

// One command row of the "Layer" submenu. The command itself runs in the page frame's
// CanvasElementManager, which reorders the DOM and keeps the Comical bubble levels in step.
const makeLayerCommandRow = (
    id: "bringForward" | "bringToFront" | "sendBackward" | "sendToBack",
    l10nId: string,
    englishLabel: string,
    icon: React.FunctionComponent<SvgIconProps>,
    shortcutDisplay: string,
    move: ZOrderMove,
    enabled: (ctx: IControlContext) => boolean,
): IControlMenuCommandRow => ({
    id,
    l10nId,
    englishLabel,
    icon: React.createElement(icon, null),
    shortcut: {
        id: `${id}.defaultShortcut`,
        display: shortcutDisplay,
    },
    availability: { enabled },
    onSelect: () => {
        getCanvasElementManager()?.moveActiveCanvasElementInZOrder(move);
    },
});

// The "Layer" submenu: the four commands that change where the selected canvas element sits
// in the stacking order (BL-15992). The forward commands are disabled when the element is
// already at the front, the backward ones when it is already at the back; the whole submenu
// is disabled by layerAvailabilityRules when there is nothing to move past. The keyboard
// shortcuts shown here are handled by CanvasElementKeyboardProvider.
// Exported for unit testing.
export const makeLayerMenuItem = (
    _ctx: IControlContext,
    _runtime: IControlRuntime,
): IControlMenuCommandRow => ({
    id: "layer",
    l10nId: "EditTab.Toolbox.CanvasTool.Layer",
    englishLabel: "Layer",
    onSelect: () => {},
    subMenuItems: [
        makeLayerCommandRow(
            "bringForward",
            "EditTab.Toolbox.CanvasTool.Layer.BringForward",
            "Bring Forward",
            BringForwardIcon,
            "Ctrl+]",
            "forward",
            (ctx) => ctx.canBringForward,
        ),
        makeLayerCommandRow(
            "bringToFront",
            "EditTab.Toolbox.CanvasTool.Layer.BringToFront",
            "Bring to Front",
            BringToFrontIcon,
            "Ctrl+Shift+]",
            "front",
            (ctx) => ctx.canBringForward,
        ),
        makeLayerCommandRow(
            "sendBackward",
            "EditTab.Toolbox.CanvasTool.Layer.SendBackward",
            "Send Backwards",
            SendBackwardIcon,
            "Ctrl+[",
            "backward",
            (ctx) => ctx.canSendBackward,
        ),
        makeLayerCommandRow(
            "sendToBack",
            "EditTab.Toolbox.CanvasTool.Layer.SendToBack",
            "Send to Back",
            SendToBackIcon,
            "Ctrl+Shift+[",
            "back",
            (ctx) => ctx.canSendBackward,
        ),
    ],
});

export const controlRegistry: Record<TopLevelControlId, IControlDefinition> = {
    layer: {
        kind: "command",
        id: "layer",
        l10nId: "EditTab.Toolbox.CanvasTool.Layer",
        englishLabel: "Layer",
        icon: LayersOutlinedIcon,
        // Only a submenu; selecting the row itself does nothing.
        action: () => {},
        menu: {
            buildMenuItem: makeLayerMenuItem,
        },
    },
    chooseImage: {
        kind: "command",
        id: "chooseImage",
        l10nId: "EditTab.Image.ChooseImage",
        englishLabel: "Choose image from your computer...",
        icon: SearchIcon,
        action: (ctx, runtime) => {
            const img = getImage(ctx);
            if (!img) {
                return;
            }

            runtime.closeMenu(true);
            doImageCommand(img, "change");
        },
    },
    pasteImage: {
        kind: "command",
        id: "pasteImage",
        l10nId: "EditTab.Image.PasteImage",
        englishLabel: "Paste image",
        icon: PasteIcon,
        menu: {
            shortcutDisplay: "Ctrl+V",
        },
        action: (ctx) => {
            const img = getImage(ctx);
            if (!img) {
                return;
            }

            doImageCommand(img, "paste");
        },
    },
    copyImage: {
        kind: "command",
        id: "copyImage",
        l10nId: "EditTab.Image.CopyImage",
        englishLabel: "Copy image",
        icon: CopyIcon,
        menu: {
            shortcutDisplay: "Ctrl+C",
        },
        action: (ctx) => {
            const img = getImage(ctx);
            if (!img) {
                return;
            }

            doImageCommand(img, "copy");
        },
    },
    missingMetadata: {
        kind: "command",
        id: "missingMetadata",
        l10nId: "EditTab.Image.EditMetadataOverlay",
        englishLabel: "Set Image Information...",
        icon: MissingMetadataIcon,
        menu: {
            icon: React.createElement(CopyrightIcon, null),
            subLabelL10nId: "EditTab.Image.EditMetadataOverlayMore",
        },
        action: (ctx, runtime) => {
            const imageContainer = getImageContainer(ctx);
            if (!imageContainer) {
                return;
            }

            runtime.closeMenu(true);
            // Launch via the workspace (top window) bundle, not this page iframe, so that saving
            // the metadata — which reloads the page iframe — doesn't tear the dialog down.
            getWorkspaceBundleExports().showCopyrightAndLicenseDialog(
                getImageUrlFromImageContainer(imageContainer),
            );
        },
    },
    resetImage: {
        kind: "command",
        id: "resetImage",
        l10nId: "EditTab.Image.Reset",
        englishLabel: "Reset Image",
        // No icon: the row reads better without one, and the command is the odd one out in
        // its group, because it undoes the commands above it.
        action: () => {
            getCanvasElementManager()?.resetImage();
        },
    },
    // "Rotate right" — 90 degrees clockwise. What rotates depends on what the image is
    // part of, because the two cases want different things:
    // - An ordinary image canvas element rotates as a whole, using the same rotation the
    //   rotate handle on the control frame sets, so the two commands cannot disagree.
    // - A background image fills its bloom-canvas and cannot be rotated as a box, so the
    //   picture inside rotates and its own box is reshaped to match. Any cropping is kept: the
    //   cropped region rotates with the picture and is scaled to fit the page.
    rotateRight: {
        kind: "command",
        id: "rotateRight",
        l10nId: "EditTab.Image.RotateRight",
        englishLabel: "Rotate right",
        icon: RotateRightIcon,
        action: () => {
            getCanvasElementManager()?.rotateActiveImageRight90Degrees();
        },
    },
    // "Flip" — mirror the picture. This always applies to the picture rather than to the
    // canvas element, because mirroring a box moves it without changing how it looks.
    // The axes are the ones the user sees on screen, whatever way the picture is rotated.
    flipImage: {
        kind: "command",
        id: "flipImage",
        l10nId: "EditTab.Image.Flip",
        englishLabel: "Flip",
        icon: FlipIcon,
        action: () => {},
        menu: {
            buildMenuItem: () => {
                return {
                    id: "flipImage",
                    l10nId: "EditTab.Image.Flip",
                    englishLabel: "Flip",
                    onSelect: () => {},
                    subMenuItems: [
                        {
                            l10nId: "EditTab.Image.FlipHorizontal",
                            englishLabel: "Flip horizontal",
                            icon: React.createElement(FlipIcon, null),
                            onSelect: () => {
                                getCanvasElementManager()?.flipActiveImage(
                                    "horizontal",
                                );
                            },
                        },
                        {
                            l10nId: "EditTab.Image.FlipVertical",
                            englishLabel: "Flip vertical",
                            // The same icon rotated 90 degrees, so that the pair reads as
                            // one idea about two axes. MUI has no vertical flip icon.
                            icon: React.createElement(FlipIcon, {
                                style: { transform: "rotate(90deg)" },
                            }),
                            onSelect: () => {
                                getCanvasElementManager()?.flipActiveImage(
                                    "vertical",
                                );
                            },
                        },
                    ],
                };
            },
        },
    },
    // "Edit with AI…" — the entry point for the AI Image Editor integration. This command
    // only reports the clicked image to C#, which saves the page and then opens the overlay
    // (aiImageEditorPageCommands.launchAiImageEditor explains why). The heavy lifting — overlay,
    // postMessage handshake, commit — is in the top window, like the two commands above;
    // see aiImageEditorOverlay.ts's header for the full flow.
    editWithAi: {
        kind: "command",
        id: "editWithAi",
        featureName: "AiImageEditing",
        l10nId: "EditTab.Image.EditWithAI",
        englishLabel: "Edit with AI...",
        iconScale: 0.75,
        icon: React.createElement("img", {
            src: "/bloom/images/ai-edit.svg",
            alt: "",
            className: "canvas-context-menu-monochrome-icon",
        }),
        action: (ctx, runtime) => {
            const img = getImage(ctx);
            if (!img) {
                return;
            }
            launchAiImageEditor(img, getImageContainer(ctx));
            runtime.closeMenu(true);
        },
    },
    expandToFillSpace: {
        kind: "command",
        id: "expandToFillSpace",
        l10nId: "EditTab.Toolbox.ComicTool.Options.FillSpace",
        englishLabel: "Fit Space",
        icon: FillSpaceIcon,
        menu: {
            iconScale: 0.8,
            icon: React.createElement("img", {
                src: "/bloom/images/fill image black.svg",
                alt: "",
                className: "canvas-context-menu-monochrome-icon",
            }),
        },
        action: () => {
            getCanvasElementManager()?.expandImageToFillSpace();
        },
    },
    imageFieldType: {
        kind: "command",
        id: "imageFieldType",
        l10nId: "EditTab.Toolbox.ComicTool.Options.UseForBookThumbnail",
        englishLabel: "Use for book thumbnail",
        action: () => {},
        menu: {
            buildMenuItem: (ctx) => {
                const img = getImage(ctx);
                const isCoverImage =
                    img?.getAttribute("data-book") === "coverImage";

                return {
                    id: "imageFieldType",
                    l10nId: "EditTab.Toolbox.ComicTool.Options.UseForBookThumbnail",
                    englishLabel: "Use for book thumbnail",
                    icon: isCoverImage
                        ? React.createElement(CheckIcon, null)
                        : undefined,
                    onSelect: (rowCtx) => {
                        const rowImage = getImage(rowCtx);
                        if (!rowImage) {
                            return;
                        }

                        if (isCoverImage) {
                            rowImage.removeAttribute("data-book");
                            return;
                        }

                        const page = rowCtx.canvasElement.closest(
                            ".bloom-page",
                        ) as HTMLElement | null;
                        if (!page) {
                            return;
                        }

                        Array.from(
                            page.querySelectorAll(
                                'img[data-book="coverImage"]',
                            ),
                        ).forEach((existingCoverImage) => {
                            if (existingCoverImage !== rowImage) {
                                existingCoverImage.removeAttribute("data-book");
                            }
                        });
                        rowImage.setAttribute("data-book", "coverImage");
                    },
                };
            },
        },
    },
    gameValue: {
        kind: "command",
        id: "gameValue",
        l10nId: "EditTab.Image.GameValue",
        englishLabel: "Game value",
        action: () => {},
        menu: { buildMenuItem: (ctx) => makeGameValueMenuItem(ctx) },
    },
    becomeBackground: {
        kind: "command",
        id: "becomeBackground",
        l10nId: "EditTab.Toolbox.ComicTool.Options.BecomeBackground",
        englishLabel: "Become Background",
        action: (ctx) => {
            const img = getImage(ctx);
            if (!img) {
                return;
            }

            const bloomCanvas = ctx.canvasElement.closest(
                kBloomCanvasSelector,
            ) as HTMLElement | null;
            if (!bloomCanvas) {
                return;
            }

            const canvasElementManager = getCanvasElementManager();
            if (!canvasElementManager) {
                return;
            }

            // Ensure a background canvas element exists before we try to swap.
            canvasElementManager.turnOnCanvasElementEditing();

            const bgImageCe = bloomCanvas.getElementsByClassName(
                kBackgroundImageClass,
            )[0] as HTMLElement | undefined;
            if (!bgImageCe) {
                return;
            }

            const bgImgContainer =
                bgImageCe.getElementsByClassName(kImageContainerClass)[0];
            const bgImg = bgImgContainer?.getElementsByTagName("img")[0] as
                | HTMLImageElement
                | undefined;
            if (!bgImg) {
                return;
            }

            const haveRealBgImage = hasRealImage(bgImg);
            const currentImageSource = img.getAttribute("src") || "";
            const currentCopyright = img.getAttribute("data-copyright");
            const currentCreator = img.getAttribute("data-creator");
            const currentLicense = img.getAttribute("data-license");
            const currentDataBook = img.getAttribute("data-book");
            const backgroundDataBook = bgImg.getAttribute("data-book");

            if (haveRealBgImage) {
                img.setAttribute("src", bgImg.getAttribute("src") || "");
                img.setAttribute(
                    "data-copyright",
                    bgImg.getAttribute("data-copyright") || "",
                );
                img.setAttribute(
                    "data-creator",
                    bgImg.getAttribute("data-creator") || "",
                );
                img.setAttribute(
                    "data-license",
                    bgImg.getAttribute("data-license") || "",
                );
                if (backgroundDataBook) {
                    img.setAttribute("data-book", backgroundDataBook);
                } else {
                    img.removeAttribute("data-book");
                }
                img.classList.remove("bloom-imageObjectFit-cover");
                canvasElementManager.updateCanvasElementForChangedImage(img);
            }

            // Reset any stale load-error state before changing the src, matching
            // switchBackgroundToCanvasElement. Otherwise a leftover bloom-imageLoadError
            // class (e.g. from the cover image's spurious early-load failure) can make
            // the new background image look unreal and disable Delete. See BL-16416.
            // hasRealImage() checks the class on both the img and its container, so
            // clear both.
            bgImg.classList.remove("bloom-imageLoadError");
            bgImgContainer?.classList.remove("bloom-imageLoadError");
            bgImg.onerror = HandleImageError;
            // Keep the stored value book-relative; assigning .src can expand to an absolute URL.
            bgImg.setAttribute("src", currentImageSource);
            bgImg.setAttribute("data-copyright", currentCopyright || "");
            bgImg.setAttribute("data-creator", currentCreator || "");
            bgImg.setAttribute("data-license", currentLicense || "");
            bgImg.classList.add("bloom-imageObjectFit-cover");
            if (currentDataBook) {
                if (currentDataBook === "coverImage" && ctx.page) {
                    Array.from(
                        ctx.page.querySelectorAll(
                            'img[data-book="coverImage"]',
                        ),
                    ).forEach((existingCoverImage) => {
                        if (existingCoverImage !== bgImg) {
                            existingCoverImage.removeAttribute("data-book");
                        }
                    });
                }
                img.removeAttribute("data-book");
                // Order matters when img === bgImg: remove old value first, then set desired value.
                bgImg.setAttribute("data-book", currentDataBook);
            }

            // The srcs we swapped carry the transparent param suited to each image's old role.
            // An overlay on a real background image gets Auto transparency even on a white page,
            // but a background does not; and if there was no real background before, every other
            // overlay on this canvas now sits on one. So recompute them all (BL-16993).
            refreshTransparentParamsInBloomCanvas(bloomCanvas);

            if (!haveRealBgImage) {
                canvasElementManager.deleteCurrentCanvasElement();
            }

            canvasElementManager.updateCanvasElementForChangedImage(bgImg);
            if (!haveRealBgImage) {
                // Wait until selection settles after conversion, then ensure background fills.
                setTimeout(() => {
                    canvasElementManager.setActiveElement(bgImageCe);
                    canvasElementManager.expandImageToFillSpace();
                });
            }
        },
    },
    imageFillMode: {
        kind: "panel",
        id: "imageFillMode",
        l10nId: "EditTab.Toolbox.CanvasTool.ImageFit",
        englishLabel: "Image Fit",
        canvasToolsControl: ImageFillModePanelControl,
    },
    imageBackground: {
        kind: "command",
        id: "imageBackground",
        l10nId: "EditTab.Image.Transparency",
        englishLabel: "Transparency",
        action: () => {},
        menu: {
            buildMenuItem: (ctx, _runtime) => {
                const img = getImage(ctx);
                const isTransparent =
                    img?.classList.contains("bloom-transparent") ?? false;
                const isOpaque =
                    img?.classList.contains("bloom-opaque") ?? false;
                const isAuto = !isTransparent && !isOpaque;

                // After mutating the img's classes, recompute and apply the transparent param.
                function applyTransparencyParam() {
                    if (!img) return;
                    refreshImgTransparentParam(img);
                }

                // Every explicit choice here is a user telling us our line-art detection got
                // it wrong -- and which way. Opaque means Auto fired when it should not have
                // and Bloom was eating parts of their picture (forcing transparency "can also
                // erase very light-colored parts of an image"); Transparent means the detector
                // failed to recognise line art that plainly is line art. There is no other way
                // to evaluate that heuristic in the field, and this gives us a continuous read
                // on it. Call this BEFORE mutating the classes, so "from" is the mode we chose.
                function reportTransparencyChoice(to: string) {
                    if (!img) return;
                    const from = transparencyModeOf(img);
                    if (from === to) return; // re-picking what is already ticked says nothing
                    const choices = recordTransparencyChoice(img, from, to);
                    trackEvent("Image Transparency Set", {
                        from,
                        to,
                        // What gates Auto in the first place, so failures can be read against it.
                        pageBackgroundIsColored:
                            pageBackgroundNeedsTransparency(
                                getOwningPageBackgroundColor(img),
                            ),
                        isOverlayOnBackgroundImage:
                            isOverlayOnBackgroundImage(img),
                        imageFormat: imageFormatOf(img),
                        // Every transparency choice made on this image so far, joined with " > "
                        // -- so a picture switched twice reads "auto > transparent > opaque"
                        // (built by recordTransparencyChoice above). A long one may mean the three
                        // labels did not predict the result and the user was guessing, though it
                        // could as easily be someone just exploring the options.
                        choices,
                    });
                }

                return {
                    id: "imageBackground",
                    l10nId: "EditTab.Image.Transparency",
                    englishLabel: "Transparency",
                    onSelect: () => {},
                    subMenuItems: [
                        {
                            l10nId: "EditTab.Image.Transparency.Auto",
                            englishLabel: "Auto",
                            icon: isAuto
                                ? React.createElement(CheckIcon, null)
                                : undefined,
                            onSelect: () => {
                                if (!img) return;
                                reportTransparencyChoice("auto");
                                img.classList.remove(
                                    "bloom-transparent",
                                    "bloom-opaque",
                                );
                                applyTransparencyParam();
                            },
                        },
                        {
                            l10nId: "EditTab.Image.Transparency.Transparent",
                            englishLabel: "Transparent",
                            icon: isTransparent
                                ? React.createElement(CheckIcon, null)
                                : undefined,
                            onSelect: () => {
                                if (!img) return;
                                reportTransparencyChoice("transparent");
                                img.classList.add("bloom-transparent");
                                img.classList.remove("bloom-opaque");
                                applyTransparencyParam();
                            },
                        },
                        {
                            l10nId: "EditTab.Image.Transparency.Opaque",
                            englishLabel: "Opaque",
                            icon: isOpaque
                                ? React.createElement(CheckIcon, null)
                                : undefined,
                            onSelect: () => {
                                if (!img) return;
                                reportTransparencyChoice("opaque");
                                img.classList.add("bloom-opaque");
                                img.classList.remove("bloom-transparent");
                                // bloom-opaque always means "none" regardless of page background.
                                setImgTransparentParam(img, "none");
                            },
                        },
                    ],
                };
            },
        },
    },
    chooseVideo: {
        kind: "command",
        id: "chooseVideo",
        l10nId: "EditTab.Toolbox.ComicTool.Options.ChooseVideo",
        englishLabel: "Choose Video from your Computer...",
        icon: SearchIcon,
        action: (ctx, runtime) => {
            const videoContainer = getVideoContainer(ctx);
            if (!videoContainer) {
                return;
            }

            runtime.closeMenu(true);
            doVideoCommand(videoContainer, "choose");
        },
    },
    recordVideo: {
        kind: "command",
        id: "recordVideo",
        l10nId: "EditTab.Toolbox.ComicTool.Options.RecordYourself",
        englishLabel: "Record yourself...",
        icon: CircleIcon,
        toolbar: {
            iconScale: 0.8,
        },
        menu: {
            icon: React.createElement(CircleIcon, {
                fontSize: "small",
            }),
        },
        action: (ctx, runtime) => {
            const videoContainer = getVideoContainer(ctx);
            if (!videoContainer) {
                return;
            }

            runtime.closeMenu(true);
            doVideoCommand(videoContainer, "record");
        },
    },
    playVideoEarlier: {
        kind: "command",
        id: "playVideoEarlier",
        l10nId: "EditTab.Toolbox.ComicTool.Options.PlayEarlier",
        englishLabel: "Play Earlier",
        icon: ArrowUpwardIcon,
        action: (ctx) => {
            const videoContainer = getVideoContainer(ctx);
            if (!videoContainer) {
                return;
            }

            doVideoCommand(videoContainer, "playEarlier");
        },
    },
    playVideoLater: {
        kind: "command",
        id: "playVideoLater",
        l10nId: "EditTab.Toolbox.ComicTool.Options.PlayLater",
        englishLabel: "Play Later",
        icon: ArrowDownwardIcon,
        action: (ctx) => {
            const videoContainer = getVideoContainer(ctx);
            if (!videoContainer) {
                return;
            }

            doVideoCommand(videoContainer, "playLater");
        },
    },
    format: {
        kind: "command",
        id: "format",
        l10nId: "EditTab.Toolbox.ComicTool.Options.Format",
        englishLabel: "Format",
        icon: CogIcon,
        toolbar: {
            iconScale: 0.8,
        },
        action: (ctx) => {
            const target = getFormatTargetElement(ctx);
            if (!target) {
                return;
            }

            GetEditor().runFormatDialog(target);
        },
    },
    copyText: {
        kind: "command",
        id: "copyText",
        l10nId: "EditTab.Toolbox.ComicTool.Options.CopyText",
        englishLabel: "Copy Text",
        icon: CopyIcon,
        action: () => {
            copySelection();
        },
    },
    pasteText: {
        kind: "command",
        id: "pasteText",
        l10nId: "EditTab.Toolbox.ComicTool.Options.PasteText",
        englishLabel: "Paste Text",
        icon: PasteIcon,
        action: () => {
            pasteClipboard(false);
        },
    },
    autoHeight: {
        kind: "command",
        id: "autoHeight",
        l10nId: "EditTab.Toolbox.ComicTool.Options.AutoHeight",
        englishLabel: "Auto Height",
        icon: CheckIcon,
        menu: {
            buildMenuItem: (ctx, runtime) =>
                buildDynamicMenuItemFromControl("autoHeight", runtime, {
                    icon: React.createElement(CheckIcon, {
                        style: {
                            visibility: ctx.canvasElement.classList.contains(
                                "bloom-noAutoHeight",
                            )
                                ? "hidden"
                                : "visible",
                        },
                    }),
                }),
        },
        action: (ctx) => {
            ctx.canvasElement.classList.toggle("bloom-noAutoHeight");
            getCanvasElementManager()?.updateAutoHeight();
        },
    },
    language: {
        kind: "command",
        id: "language",
        l10nId: "EditTab.Toolbox.ComicTool.Options.Language",
        englishLabel: "Language:",
        action: () => {},
        menu: {
            buildMenuItem: (ctx) => makeLanguageMenuItem(ctx),
        },
    },
    fieldType: {
        kind: "command",
        id: "fieldType",
        l10nId: "EditTab.Toolbox.ComicTool.Options.FieldType",
        englishLabel: "Field:",
        action: () => {},
        menu: {
            buildMenuItem: (ctx) => makeFieldTypeMenuItem(ctx),
        },
    },
    fillBackground: {
        kind: "command",
        id: "fillBackground",
        l10nId: "EditTab.Toolbox.ComicTool.Options.FillBackground",
        englishLabel: "Fill Background",
        icon: CheckIcon,
        menu: {
            buildMenuItem: (ctx, runtime) =>
                buildDynamicMenuItemFromControl("fillBackground", runtime, {
                    icon: ctx.rectangleHasBackground
                        ? React.createElement(CheckIcon, null)
                        : undefined,
                }),
        },
        action: (ctx) => {
            const rectangle = ctx.canvasElement.getElementsByClassName(
                "bloom-rectangle",
            )[0] as HTMLElement | undefined;
            rectangle?.classList.toggle("bloom-theme-background");
        },
    },
    addChildBubble: {
        kind: "command",
        id: "addChildBubble",
        l10nId: "EditTab.Toolbox.ComicTool.Options.AddChildBubble",
        englishLabel: "Add Child Bubble",
        action: () => {
            getCanvasElementManager()?.addChildCanvasElement?.();
        },
    },
    bubbleStyle: {
        kind: "panel",
        id: "bubbleStyle",
        l10nId: "EditTab.Toolbox.ComicTool.Options.ElementType",
        englishLabel: "Element Type",
        canvasToolsControl: BubbleStylePanelControl,
    },
    showTail: {
        kind: "panel",
        id: "showTail",
        l10nId: "EditTab.Toolbox.ComicTool.Options.ShowTail",
        englishLabel: "Show Tail",
        canvasToolsControl: ShowTailPanelControl,
    },
    roundedCorners: {
        kind: "panel",
        id: "roundedCorners",
        l10nId: "EditTab.Toolbox.ComicTool.Options.RoundedCorners",
        englishLabel: "Rounded Corners",
        canvasToolsControl: RoundedCornersPanelControl,
    },
    textColor: {
        kind: "panel",
        id: "textColor",
        l10nId: "EditTab.Toolbox.ComicTool.Options.TextColor",
        englishLabel: "Text Color",
        canvasToolsControl: TextColorPanelControl,
    },
    backgroundColor: {
        kind: "panel",
        id: "backgroundColor",
        l10nId: "EditTab.Toolbox.ComicTool.Options.BackgroundColor",
        englishLabel: "Background Color",
        canvasToolsControl: BackgroundColorPanelControl,
    },
    outlineColor: {
        kind: "panel",
        id: "outlineColor",
        l10nId: "EditTab.Toolbox.ComicTool.Options.OuterOutlineColor",
        englishLabel: "Outer Outline Color",
        canvasToolsControl: OutlineColorPanelControl,
    },
    setDestination: {
        kind: "command",
        id: "setDestination",
        featureName: "canvas",
        l10nId: "EditTab.Toolbox.CanvasTool.SetDest",
        englishLabel: "Set Destination",
        icon: LinkIcon,
        toolbar: {
            iconScale: 0.8,
        },
        action: (ctx, runtime) => {
            runtime.closeMenu(true);

            // For navigation canvas elements we keep the destination on the canvas
            // element itself (not on any nested image container).
            const currentUrl =
                ctx.canvasElement.getAttribute("data-href") ?? "";
            // Shown from the workspace root so its backdrop covers the page list too.
            const showLinkTargetChooserDialog =
                getWorkspaceBundleExports().showLinkTargetChooserDialog;
            showLinkTargetChooserDialog(
                currentUrl,
                (newUrl, levelId) => {
                    if (levelId) {
                        ctx.canvasElement.setAttribute(
                            kLevelAttribute,
                            levelId,
                        );
                    } else {
                        ctx.canvasElement.removeAttribute(kLevelAttribute);
                    }
                    if (newUrl) {
                        // It was a button such as Play again, which knows where to go.
                        ctx.canvasElement.removeAttribute(kGameButtonAttribute);
                        ctx.canvasElement.setAttribute("data-href", newUrl);
                        if (ctx.page) void joinGameOfLinkedPages(ctx.page);
                    } else {
                        ctx.canvasElement.removeAttribute("data-href");
                    }
                },
                ctx.canvasElement.getAttribute(kLevelAttribute) ?? "",
            );
        },
    },
    linkGridChooseBooks: {
        kind: "command",
        id: "linkGridChooseBooks",
        l10nId: "EditTab.Toolbox.CanvasTool.LinkGrid.ChooseBooks",
        englishLabel: "Choose books...",
        icon: CogIcon,
        toolbar: {
            render: (ctx, _runtime) => {
                const linkGrid = ctx.canvasElement.getElementsByClassName(
                    "bloom-link-grid",
                )[0] as HTMLElement | undefined;
                if (!linkGrid) {
                    return null;
                }

                // This toolbar render callback lives inside the registry object,
                // not inside a normal JSX component body, so it returns the node
                // with React.createElement instead of JSX. Use plain style objects
                // here: passing Emotion's css prop through createElement would
                // serialize to a literal DOM attribute.
                return React.createElement(
                    React.Fragment,
                    null,
                    React.createElement(
                        "button",
                        {
                            style: {
                                borderColor: "transparent",
                                backgroundColor: "transparent",
                                verticalAlign: "middle",
                                width: "22px",
                            },
                            onClick: () => {
                                editLinkGrid(linkGrid);
                            },
                        },
                        React.createElement(CogIcon, {
                            color: "primary",
                            style: {
                                fontSize: "1.04rem",
                            },
                        }),
                    ),
                    React.createElement(
                        "span",
                        {
                            style: {
                                // UX requirement: match the primary-blue affordance
                                // used by other clickable toolbar text.
                                color: kBloomBlue,
                                fontSize: "10px",
                                marginLeft: "4px",
                                cursor: "pointer",
                            },
                            onClick: () => {
                                editLinkGrid(linkGrid);
                            },
                        },
                        "Choose books...",
                    ),
                );
            },
        },
        action: (ctx, runtime) => {
            const linkGrid = ctx.canvasElement.getElementsByClassName(
                "bloom-link-grid",
            )[0] as HTMLElement | undefined;
            if (!linkGrid) {
                return;
            }

            runtime.closeMenu(true);
            editLinkGrid(linkGrid);
        },
    },
    duplicate: {
        kind: "command",
        id: "duplicate",
        l10nId: "EditTab.Toolbox.ComicTool.Options.Duplicate",
        englishLabel: "Duplicate",
        getDisabledTooltipL10nId: getNeededByGameTooltip,
        icon: DuplicateIcon,
        menu: {
            shortcutDisplay: "Ctrl+D",
        },
        action: () => {
            makeDuplicateOfDragBubble();
        },
    },
    delete: {
        kind: "command",
        id: "delete",
        l10nId: "Common.Delete",
        englishLabel: "Delete",
        getDisabledTooltipL10nId: getNeededByGameTooltip,
        icon: DeleteIcon,
        menu: {
            iconScale: 1.2,
        },
        action: (ctx) => {
            // An inline image supplies deleteThisObject (see IControlContext), because it is
            // not the page's active canvas element, and deleting it means removing it from
            // every language's text.
            if (ctx.deleteThisObject) {
                ctx.deleteThisObject();
                return;
            }
            getCanvasElementManager()?.deleteCurrentCanvasElement?.();
        },
    },
    toggleDraggable: {
        kind: "command",
        id: "toggleDraggable",
        l10nId: "EditTab.Toolbox.DragActivity.Draggability",
        englishLabel: "Draggable",
        icon: CheckIcon,
        menu: {
            buildMenuItem: (ctx, runtime) =>
                buildDynamicMenuItemFromControl("toggleDraggable", runtime, {
                    subLabelL10nId:
                        "EditTab.Toolbox.DragActivity.DraggabilityMore",
                    icon: React.createElement(CheckIcon, {
                        style: {
                            visibility: isDraggable(ctx.canvasElement)
                                ? "visible"
                                : "hidden",
                        },
                    }),
                }),
        },
        action: (ctx) => {
            toggleDraggability(ctx);
        },
    },
    togglePartOfRightAnswer: {
        kind: "command",
        id: "togglePartOfRightAnswer",
        l10nId: "EditTab.Toolbox.DragActivity.PartOfRightAnswer",
        englishLabel: "Part of the right answer",
        icon: CheckIcon,
        menu: {
            buildMenuItem: (ctx, runtime) =>
                buildDynamicMenuItemFromControl(
                    "togglePartOfRightAnswer",
                    runtime,
                    {
                        subLabelL10nId:
                            "EditTab.Toolbox.DragActivity.PartOfRightAnswerMore.v2",
                        icon: React.createElement(CheckIcon, {
                            style: {
                                visibility: ctx.hasDraggableTarget
                                    ? "visible"
                                    : "hidden",
                            },
                        }),
                    },
                ),
        },
        action: (ctx) => {
            togglePartOfRightAnswer(ctx);
        },
    },
    toggleGameChoice: {
        kind: "command",
        id: "toggleGameChoice",
        l10nId: "EditTab.Toolbox.GameTool.AnswerChoice",
        englishLabel: "Answer choice",
        icon: CheckIcon,
        menu: {
            buildMenuItem: (ctx, runtime) =>
                buildDynamicMenuItemFromControl("toggleGameChoice", runtime, {
                    icon: React.createElement(CheckIcon, {
                        style: {
                            visibility: ctx.isGameChoice ? "visible" : "hidden",
                        },
                    }),
                }),
        },
        action: (ctx) => {
            toggleGameChoice(ctx.canvasElement);
            // A book whose game pages were added before GameAnswer-style existed has no rule for it.
            if (hasAnswerTextStyle(ctx.canvasElement)) {
                createStyleDefnIfUndefined(
                    kGameAnswerStyleName,
                    kGameAnswerStyleDefaults,
                );
            }
        },
    },
    toggleGameChoiceCorrect: {
        kind: "command",
        id: "toggleGameChoiceCorrect",
        l10nId: "EditTab.Toolbox.GameTool.CorrectAnswer",
        englishLabel: "Correct answer",
        icon: CheckIcon,
        menu: {
            buildMenuItem: (ctx, runtime) =>
                buildDynamicMenuItemFromControl(
                    "toggleGameChoiceCorrect",
                    runtime,
                    {
                        icon: React.createElement(CheckIcon, {
                            style: {
                                visibility: ctx.isCorrectGameChoice
                                    ? "visible"
                                    : "hidden",
                            },
                        }),
                    },
                ),
        },
        action: (ctx) => {
            toggleGameChoiceCorrect(ctx.canvasElement);
        },
    },
    togglePlayerCanMove: {
        kind: "command",
        id: "togglePlayerCanMove",
        l10nId: "EditTab.Toolbox.GameTool.PlayerCanMove",
        englishLabel: "The player can move this",
        icon: CheckIcon,
        menu: {
            buildMenuItem: (ctx, runtime) =>
                buildDynamicMenuItemFromControl(
                    "togglePlayerCanMove",
                    runtime,
                    {
                        icon: React.createElement(CheckIcon, {
                            style: {
                                visibility: ctx.hasDraggableId
                                    ? "visible"
                                    : "hidden",
                            },
                        }),
                    },
                ),
        },
        action: (ctx) => {
            togglePlayerCanMove(ctx);
        },
    },
    chooseAudio: {
        kind: "command",
        id: "chooseAudio",
        featureName: "canvas",
        l10nId: "EditTab.Toolbox.DragActivity.ChooseSound",
        englishLabel: "Choose...",
        icon: VolumeUpIcon,
        action: () => {},
        menu: {
            buildMenuItem: (ctx, runtime) => {
                if (ctx.hasText) {
                    return makeChooseAudioMenuItemForText(ctx, runtime);
                }
                return makeChooseAudioMenuItemForImage(ctx, runtime);
            },
        },
    },
};

export const controlSections: Record<SectionId, IControlSection> = {
    gameDraggable: {
        id: "gameDraggable",
        controlsBySurface: {
            menu: ["toggleDraggable", "togglePartOfRightAnswer"],
        },
    },
    gameChoice: {
        id: "gameChoice",
        controlsBySurface: {
            menu: [
                "toggleGameChoice",
                "toggleGameChoiceCorrect",
                "togglePlayerCanMove",
            ],
        },
    },
    formatTarget: {
        id: "formatTarget",
        controlsBySurface: {
            menu: ["format"],
        },
    },
    // The image commands come in three menu sections, so that the menu shows a line between
    // them. The first section is about which picture is in the box, the second about how the
    // picture sits in the box, and the third about the other things we can do to it. Reset
    // image is last in its section because it undoes the commands above it.
    image: {
        id: "image",
        controlsBySurface: {
            menu: ["missingMetadata", "chooseImage", "copyImage", "pasteImage"],
        },
    },
    imageArrangement: {
        id: "imageArrangement",
        controlsBySurface: {
            menu: [
                "expandToFillSpace",
                "rotateRight",
                "flipImage",
                "imageBackground",
                "resetImage",
            ],
        },
    },
    imageSettings: {
        id: "imageSettings",
        controlsBySurface: {
            menu: ["becomeBackground", "imageFieldType", "editWithAi"],
        },
    },
    imagePanel: {
        id: "imagePanel",
        controlsBySurface: {
            toolPanel: ["imageFillMode"],
        },
    },
    video: {
        id: "video",
        controlsBySurface: {
            menu: [
                "chooseVideo",
                "recordVideo",
                "playVideoEarlier",
                "playVideoLater",
            ],
        },
    },
    audio: {
        id: "audio",
        controlsBySurface: {
            menu: ["chooseAudio", "gameValue"],
        },
    },
    linkGrid: {
        id: "linkGrid",
        controlsBySurface: {
            menu: ["linkGridChooseBooks"],
        },
    },
    url: {
        id: "url",
        controlsBySurface: {
            menu: ["setDestination"],
        },
    },
    bubble: {
        id: "bubble",
        controlsBySurface: {
            menu: ["addChildBubble"],
            toolPanel: ["bubbleStyle", "showTail", "roundedCorners"],
        },
    },
    outline: {
        id: "outline",
        controlsBySurface: {
            toolPanel: ["outlineColor"],
        },
    },
    text: {
        id: "text",
        controlsBySurface: {
            menu: [
                "format",
                "copyText",
                "pasteText",
                "autoHeight",
                "language",
                "fieldType",
            ],
            toolPanel: ["textColor", "backgroundColor"],
        },
    },
    layer: {
        id: "layer",
        controlsBySurface: {
            menu: ["layer"],
        },
    },
    wholeElement: {
        id: "wholeElement",
        controlsBySurface: {
            menu: ["duplicate", "delete"],
        },
    },
};
