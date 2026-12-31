// Shared type contracts for the canvas control system.
//
// How this file fits with the other canvas-control modules:
// - `canvasControlRegistry.ts` defines the concrete controls (action/menu/panel metadata)
//   and section membership, using these interfaces.
// - `canvasControlAvailabilityRules.ts` defines reusable visibility/enabled policy fragments
//   typed against `AvailabilityRulesMap` and `IControlContext`.
// - `canvasElementControlRegistry.ts` is the declarative map from canvas element type to
//   toolbar/menu/tool-panel layout and availability rules.
// - `canvasPanelControls.tsx` implements panel control components that satisfy
//   `ICanvasToolsPanelState` + `IControlContext` contracts defined here.
//
// Keep this file dependency-light and declarative: it is the schema that lets the
// rest of the modules compose consistently.
import * as React from "react";
import { SvgIconProps } from "@mui/material";
import { Bubble, BubbleSpec } from "comicaljs";
import { IColorInfo } from "../../../react_components/color-picking/colorSwatch";
import {
    kImageFitModeContainValue,
    kImageFitModeCoverValue,
} from "./canvasElementConstants";
import { CanvasElementType } from "./canvasElementTypes";

export const kImageFitModePaddedValue = "padded";

export interface ILanguageNameValues {
    language1Name: string;
    language1Tag: string;
    language2Name: string;
    language2Tag: string;
    language3Name?: string;
    language3Tag?: string;
}

export type ImageFillMode =
    | typeof kImageFitModePaddedValue
    | typeof kImageFitModeContainValue
    | typeof kImageFitModeCoverValue;

// note: "controls" here include menus, toolbars, and tool panels.
export type ControlId =
    | "chooseImage"
    | "pasteImage"
    | "copyImage"
    | "missingMetadata"
    | "editWithAi"
    | "resetImage"
    | "rotateRight"
    | "flipImage"
    | "expandToFillSpace"
    | "imageFieldType"
    | "gameValue"
    | "becomeBackground"
    | "imageBackground"
    | "imageFillMode"
    | "chooseVideo"
    | "recordVideo"
    | "playVideoEarlier"
    | "playVideoLater"
    | "format"
    | "copyText"
    | "pasteText"
    | "autoHeight"
    | "language"
    | "fieldType" // used for fields like cover title, topic, etc.
    | "fillBackground"
    | "addChildBubble"
    | "bubbleStyle"
    | "showTail"
    | "roundedCorners"
    | "textColor"
    | "backgroundColor"
    | "outlineColor"
    | "setDestination"
    | "linkGridChooseBooks"
    | "layer" // the submenu holding the four z-order commands below
    | "bringForward"
    | "bringToFront"
    | "sendBackward"
    | "sendToBack"
    | "duplicate"
    | "delete"
    | "toggleDraggable"
    | "togglePartOfRightAnswer"
    | "toggleGameChoice"
    | "toggleGameChoiceCorrect"
    | "togglePlayerCanMove"
    | "chooseAudio"
    | "removeAudio"
    | "playCurrentAudio"
    | "useTalkingBookTool";

// Controls that appear only as rows inside another control's submenu are not top-level.
export type TopLevelControlId = Exclude<
    ControlId,
    | "removeAudio"
    | "playCurrentAudio"
    | "useTalkingBookTool"
    | "bringForward"
    | "bringToFront"
    | "sendBackward"
    | "sendToBack"
>;

export type PanelControlId =
    | "imageFillMode"
    | "bubbleStyle"
    | "showTail"
    | "roundedCorners"
    | "textColor"
    | "backgroundColor"
    | "outlineColor";

export type CommandControlId = Exclude<TopLevelControlId, PanelControlId>;

export type SectionId =
    | "gameDraggable"
    | "gameChoice"
    | "formatTarget"
    | "image"
    | "imageArrangement"
    | "imageSettings"
    | "imagePanel"
    | "video"
    | "audio"
    | "linkGrid"
    | "url"
    | "bubble"
    | "outline"
    | "text"
    | "layer"
    | "wholeElement";

export interface IControlContext {
    canvasElement: HTMLElement;
    page: HTMLElement | null;
    elementType: CanvasElementType;
    hasImage: boolean;
    hasRealImage: boolean;
    // True when the image slot is an empty placeholder (it shows placeHolder.png).
    // Distinct from !hasRealImage, which is also true for an image that failed to
    // load: an empty slot is a normal state a user can fill, a broken image is not.
    isPlaceholderImage: boolean;
    hasVideo: boolean;
    hasPreviousVideoContainer: boolean;
    hasNextVideoContainer: boolean;
    hasText: boolean;
    hasFormatTarget: boolean;
    isRectangle: boolean;
    rectangleHasBackground: boolean;
    isCropped: boolean;
    // The picture inside the box has been rotated or mirrored by Rotate right or Flip.
    isImageContentTransformed: boolean;
    // The canvas element box is turned, by Rotate right or the rotation handle.
    isBoxRotated: boolean;
    isNavigationButton: boolean;
    isButton: boolean;
    isBackgroundImage: boolean;
    isSpecialGameElement: boolean;
    // The script of a scripted game needs this element, so it can be neither deleted nor duplicated.
    isNeededByGameScript: boolean;
    // Whether the Layer commands can move this element up or down in the stacking order:
    // false at the top or bottom of the stack, both false when it is the only movable element
    // or the background image. See CanvasElementZOrder.ts.
    canBringForward: boolean;
    canSendBackward: boolean;
    canModifyImage: boolean;
    canExpandBackgroundImage: boolean;
    missingMetadata: boolean;
    // True on a game page whose game is played by dragging (data-activity starts with "drag-").
    isInDraggableGame: boolean;
    // True on any canvas game page: a drag game or multiple choice (see isCanvasGameActivityType).
    isInCanvasGame: boolean;
    // True when the element is a text, image, GIF, video or rectangle item on a multiple-choice page,
    // which the author may make an answer choice.
    canBeGameChoice: boolean;
    // True when the element is an answer choice (it has the class game-choice).
    isGameChoice: boolean;
    // True when the element is an answer choice marked as a right answer (game-choice-correct).
    isCorrectGameChoice: boolean;
    // True when the element is a text, picture or video on a multiple-choice page, which the author may
    // let the player move freely, such as a ruler to measure with.
    canLetPlayerMove: boolean;
    canChooseAudioForElement: boolean;
    hasCurrentImageSound: boolean;
    currentImageSoundLabel: string | undefined;
    canToggleDraggability: boolean;
    hasDraggableId: boolean;
    hasDraggableTarget: boolean;
    canHaveChildBubbles: boolean;
    textHasAudio: boolean | undefined;
    hasClipboardText: boolean;
    isCustomPage: boolean;
    languageNameValues: ILanguageNameValues;
    // True when the AI Image Editing experimental feature is turned on (its
    // FeatureStatus.visible). Off by default, so the "Edit with AI" menu item is
    // hidden until the user enables the feature in Experimental Features.
    aiImageEditingAvailable: boolean;
    // True when the current image's format is one the AI Image Editor can actually
    // edit (see aiImageEditorImageFormats.ts). False for formats the editor can't open
    // (e.g. svg), which keeps "Edit with AI" disabled for them.
    imageIsAiEditableFormat: boolean;
    // True when the user may create and restructure tables: the subscription is Pro
    // or better and the table feature is visible. A book whose tables are frozen (see
    // installHostHooks in tableEditing.ts) may still be typed in and published as a
    // derivative, so its table element keeps Delete but loses Duplicate, which would
    // be making a new table.
    tablesMayBeRestructured: boolean;
    // Deletes the object these controls belong to, when that object is not a canvas element.
    // An inline image (a picture inside a text block) sets this, because deleting one means
    // removing it from every language's text, and the canvas element manager does not know
    // how to do that. When this is not set, Delete removes the page's active canvas element.
    deleteThisObject?: () => void;
}

export interface IControlRuntime {
    closeMenu: (launchingDialog?: boolean) => void;
}

export type IControlIcon =
    | React.FunctionComponent<SvgIconProps>
    | React.ReactNode;

export interface IControlShortcut {
    id: string;
    display: string;
    matches?: (e: KeyboardEvent) => boolean;
}

export type IControlAvailability =
    | boolean
    | ((ctx: IControlContext) => boolean);

export interface IControlSurfaceRule {
    visible?: IControlAvailability;
    enabled?: IControlAvailability;
}

export interface IControlRule extends IControlSurfaceRule {
    surfacePolicy?: Partial<
        Record<"toolbar" | "menu" | "toolPanel", IControlSurfaceRule>
    >;
}

export interface IControlMenuCommandRow {
    kind?: "command";
    id?: ControlId;
    l10nId?: string;
    englishLabel?: string;
    subLabelL10nId?: string;
    subLabel?: string;
    // Optional one-line help content rendered after this command row.
    // We model this as metadata on command rows (rather than a separate
    // row kind) so section filtering/availability stays simpler.
    helpRowL10nId?: string;
    helpRowEnglish?: string;
    helpRowSeparatorAbove?: boolean;
    icon?: React.ReactNode; // for override only; e.g. dynamic checkmark row icon returned by buildMenuItem().
    iconScale?: number; // for override only; e.g. shrink one dynamic menu row icon without changing control defaults.
    disabled?: boolean;
    featureName?: string;
    subscriptionTooltipOverride?: string;
    shortcut?: IControlShortcut;
    availability?: IControlSurfaceRule;
    separatorAbove?: boolean;
    subMenuItems?: IControlMenuRow[];
    // Menu handlers may be sync or async.
    // Sync example: toggling a class or opening an in-process dialog launcher.
    // Async example: awaiting `showDialogToChooseSoundFileAsync` before
    // setting `data-sound`.
    onSelect: (
        ctx: IControlContext,
        runtime: IControlRuntime,
    ) => void | Promise<void>;
}

export type IControlMenuRow = IControlMenuCommandRow;

export interface IBaseControlDefinition {
    id: TopLevelControlId;
    featureName?: string;
    l10nId: string;
    englishLabel: string;
    // Optional help line to show beneath the default menu row for this control.
    helpRowL10nId?: string;
    helpRowEnglish?: string;
    helpRowSeparatorAbove?: boolean;
    icon?: IControlIcon;
    iconScale?: number;
    tooltipL10nId?: string;
    // The tooltip while the control is disabled for a reason that the author would not guess. Undefined
    // for the usual tooltip.
    getDisabledTooltipL10nId?: (ctx: IControlContext) => string | undefined;
}

export interface ICommandControlDefinition extends IBaseControlDefinition {
    kind: "command";
    // Action handlers follow the same sync-or-async contract as menu rows.
    // Prefer sync unless an awaited dependency is truly required.
    action: (
        ctx: IControlContext,
        runtime: IControlRuntime,
    ) => void | Promise<void>;
    toolbar?: {
        icon?: IControlIcon; // for override only; e.g. use a toolbar-specific icon while keeping a monochrome menu icon.
        iconScale?: number; // for override only; e.g. make a dense toolbar icon slightly smaller than the default control scale.
        render?: (
            ctx: IControlContext,
            runtime: IControlRuntime,
        ) => React.ReactNode;
    };
    menu?: {
        icon?: React.ReactNode; // for override only; e.g. swap in a grayscale-friendly menu icon while toolbar stays blue.
        iconScale?: number; // for override only; e.g. reduce menu icon size if it appears heavy in list rows.
        subLabelL10nId?: string;
        shortcutDisplay?: string;
        buildMenuItem?: (
            ctx: IControlContext,
            runtime: IControlRuntime,
        ) => IControlMenuCommandRow;
    };
}

export interface IPanelOnlyControlDefinition extends IBaseControlDefinition {
    kind: "panel";
    canvasToolsControl: React.FunctionComponent<{
        ctx: IControlContext;
        panelState: ICanvasToolsPanelState;
    }>;
}

export type IControlDefinition =
    | ICommandControlDefinition
    | IPanelOnlyControlDefinition;

export interface IControlSection {
    id: SectionId;
    controlsBySurface: Partial<
        Record<"menu" | "toolPanel", TopLevelControlId[]>
    >;
}

export interface ICanvasToolsPanelState {
    style: string;
    setStyle: (s: string) => void;
    onStyleChanged: (event: unknown) => void;
    showTail: boolean;
    setShowTail: (v: boolean) => void;
    onShowTailChanged: (value: boolean) => void;
    roundedCorners: boolean;
    setRoundedCorners: (v: boolean) => void;
    onRoundedCornersChanged: (value: boolean | undefined) => void;
    outlineColor: string | undefined;
    setOutlineColor: (c: string | undefined) => void;
    onOutlineColorChanged: (event: unknown) => void;
    textColorSwatch: IColorInfo;
    setTextColorSwatch: (c: IColorInfo) => void;
    textColorIsDefault: boolean;
    openTextColorChooser: () => void;
    backgroundColorSwatch: IColorInfo;
    setBackgroundColorSwatch: (c: IColorInfo) => void;
    percentTransparencyString: string | undefined;
    openBackgroundColorChooser: (transparency: boolean) => void;
    imageFillMode: ImageFillMode;
    setImageFillMode: (m: ImageFillMode) => void;
    onImageFillChanged: (event: unknown) => void;
    currentBubble: Bubble | undefined;
    selectedItemSpec: BubbleSpec | undefined;
}

export interface ICanvasElementControlConfiguration {
    type: CanvasElementType;
    menuSections: SectionId[];
    toolbar: Array<CommandControlId | "spacer">;
    toolPanel: SectionId[];
    availabilityRules: Partial<
        Record<TopLevelControlId, IControlRule | "exclude">
    >;
}

export type AvailabilityRulesMap =
    ICanvasElementControlConfiguration["availabilityRules"];

export interface IResolvedControl {
    control: IControlDefinition;
    enabled: boolean;
    menuRow?: IControlMenuCommandRow;
}
