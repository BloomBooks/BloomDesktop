import { kTargetAcceptsAttribute, kTargetHoldsAttribute } from "bloom-player";
import { makeRoomForAddedPiece, scaleTargetWithPieces } from "./gameMarks";
import { css } from "@emotion/react";
import * as React from "react";
import { unmountRoot } from "../../../utils/reactRender";
import ToolboxToolReactAdaptor from "../toolboxToolReactAdaptor";
import { kGameToolId } from "../toolIds";
import { Fragment, useEffect, useMemo, useState } from "react";
import {
    kBloomBlue,
    kOptionPanelBackgroundColor,
    toolboxMenuPopupTheme,
} from "../../../bloomMaterialUITheme";
import { Div } from "../../../react_components/l10nComponents";
import {
    CanvasElementCardItem,
    CanvasElementDrawerItem,
    CanvasElementGifItem,
    CanvasElementImageItem,
    CanvasElementItemRegion,
    CanvasElementItemRow,
    CanvasElementRectangleItem,
    CanvasElementSoundItem,
    CanvasElementTextItem,
    CanvasElementVideoItem,
    setGeneratedDraggableId,
} from "../canvas/CanvasElementItem";
import { getBloomPageElement } from "../../../utils/shared";
import {
    isPlayedPage,
    kGameAttribute,
    kGameMediaPageClass,
    listenForGames,
    loadGamesOfBook,
} from "./gamesOfBook";
import { LevelButtonItems } from "./MenuPageControls";
import { SelectedGameButtonsSettings } from "./SelectedGameButtonsSettings";
import {
    hasScorePictures,
    NumberOfScorePictures,
    ScoreItems,
} from "./ScorePageControls";
import {
    adjustDraggablesForLanguage,
    classSetter,
    getTarget,
    isInSightInEditor,
    playInitialElements,
    shuffle,
} from "bloom-player";
import {
    defaultCorrectSoundUrl,
    defaultWrongSoundUrl,
    preparePageForPlay,
    takePageOutOfPlayMode,
} from "./gamePlayMode";
import { areImageDescriptionsShowing } from "../imageDescription/imageDescriptionUtils";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import {
    getWithPromise,
    postData,
    postJson,
    postString,
} from "../../../utils/bloomApi";
import {
    getEditablePageBundleExports,
    getToolboxBundleExports,
    tryGetWorkspaceBundleExports,
} from "../../js/workspaceFrames";
import { MenuItem, RadioGroup, Select } from "@mui/material";
import { MuiRadio } from "../../../react_components/muiRadio";
import { BloomCheckbox } from "../../../react_components/BloomCheckBox";
import type { StyleDefnProps } from "../../StyleEditor/StyleEditor";
import {
    ChoiceMode,
    copyChoiceToDuplicate,
    getChoiceMode,
    getShowChoiceMarkers,
    kGameAnswerStyleDefaults,
    kGameAnswerStyleName,
    kGameChoiceClass,
    kPlainGameTextStyleName,
    MultipleChoicePaletteItem,
    paletteItemStartsAsChoice,
    setChoiceMode,
    setShowChoiceMarkers,
} from "./multipleChoiceAuthoring";
import {
    startChoiceMarkerClicks,
    stopChoiceMarkerClicks,
} from "./choiceMarkerClicks";
import { useL10n } from "../../../react_components/l10nHooks";
import { BloomTooltip } from "../../../react_components/BloomToolTip";
import { BubbleSpec } from "comicaljs";
import { renderGamePromptDialog } from "./GamePromptDialog";
import {
    kBackgroundImageClass,
    kBloomCanvasSelector,
} from "../canvas/canvasElementConstants";
import { isXMatterPage } from "../canvas/canvasElementDomUtils";
import { useMountEffect } from "../../../utils/useMountEffect";
import { pxToNumber } from "../canvas/canvasElementCssUtils";
import {
    getAllDraggables,
    isDraggable,
    getPieceOfTarget,
    kDraggableIdAttribute,
} from "../canvas/canvasElementDraggables";
import { getCanvasElementManager } from "../canvas/canvasElementPageBridge";
import { kCanvasElementSelector } from "../canvas/canvasElementConstants";
import { copyContentToTargetAndCleanup } from "../../js/dragActivityRuntimeUtils";
import { ThemeChooser } from "./ThemeChooser";
import { GamePageAdvancedSettings } from "./GamePageAdvancedSettings";
import { WholeGameSettings } from "./WholeGameSettings";
import { getWhatGameScriptUses, isScriptedGamePage } from "./scriptedGames";
import { DrawerControls } from "./DrawerControls";
import { GameMarkControls } from "./GameMarkControls";
import { getWorkspaceBundleExports } from "../../js/workspaceFrames";
import { ToolSetting, ToolSettings, ToolSettingsGroup } from "../ToolSettings";
import { SoundSelect } from "./SoundSelect";
import GameIntroText, { Instructions } from "./GameIntroText";
import {
    correctTabIndex,
    gameTabNames,
    getGameType,
    isCanvasGameActivityType,
    isCanvasGamePage,
    kMultipleChoiceActivity,
    isPageBloomGame,
    playTabIndex,
    startTabIndex,
    wrongTabIndex,
} from "./GameInfo";
import {
    getImageFromCanvasElement,
    kImageContainerSelector,
    isPlaceHolderImage,
} from "../../js/bloomImages";
import { doesContainingPageHaveSameSizeMode } from "./gameUtilities";
import { CanvasSnapProvider } from "../../js/canvasElementManager/CanvasSnapProvider";
import { CanvasGuideProvider } from "../../js/canvasElementManager/CanvasGuideProvider";
import { RequiresSubscriptionOverlayWrapper } from "../../../react_components/requiresSubscription";

// This is the main code that manages the Bloom Games, including Drag Activities.
// See especially DragActivityControls, which is the main React component for the tool,
// and DragActivityTool, which is the ToolboxToolReactAdaptor subclass that represents
// the tool to the toolbox code. See also the summary in Games4.less of important classes
// and attributes which are used for these games in both template pages and the code here.

// Make the targets draggable (in Start mode).
export const enableDraggingTargets = (startingPoint: HTMLElement) => {
    const page = startingPoint.closest(".bloom-page") as HTMLElement;
    page.querySelectorAll("[data-target-of]").forEach((elt: HTMLElement) => {
        elt.addEventListener("mousedown", startDraggingTarget);
    });
    //Slider if (page.getAttribute("data-activity") === "drag-word-chooser-slider") {
    //     setupWordChooserSlider(page);
    //     const wrapper = page.getElementsByClassName(
    //         "bloom-activity-slider"
    //     )[0] as HTMLElement;
    //     wrapper.addEventListener("click", designTimeClickOnSlider);
    // }
};

// Must only be called in the right iframe, not imported elsewhere; otherwise,
// React rendering will be confused.
export const showGamePromptDialog = (onlyIfEmpty: boolean) => {
    const page = document.getElementsByClassName(
        "bloom-page",
    )[0] as HTMLElement;
    if (!page) return;
    const prompt = page.getElementsByClassName(
        "bloom-game-prompt",
    )[0] as HTMLElement;
    // So far only this one kind of game has a prompt
    if (
        !prompt ||
        page.getAttribute("data-activity") !== "drag-letter-to-target"
    ) {
        return;
    }

    if (onlyIfEmpty) {
        const editable = prompt.getElementsByClassName(
            "bloom-editable bloom-visibility-code-on",
        )[0];
        if (editable && editable.textContent?.trim()) {
            return;
        }
    }
    let dialogRoot = page.ownerDocument.getElementsByClassName(
        "bloom-ui-dialog",
    )[0] as HTMLElement;
    if (!dialogRoot) {
        dialogRoot = page.ownerDocument.createElement("div");
        // The first class makes sure not permanently saved; second is used to find it.
        dialogRoot.classList.add("bloom-ui", "bloom-ui-dialog");
        page.appendChild(dialogRoot);
    }
    // Things are simpler if no canvas element is active. We don't have to worry if we delete the
    // active one, for example.
    getCanvasElementManager()?.setActiveElement(undefined);
    renderGamePromptDialog(dialogRoot, prompt, true);
};

export const hideGamePromptDialog = (page: HTMLElement) => {
    const dialogRoot =
        page.ownerDocument.getElementsByClassName("bloom-ui-dialog")[0];
    if (dialogRoot) {
        unmountRoot(dialogRoot);
        dialogRoot.remove();
    }
};

// Make the targets not draggable (in Correct, Wrong, and Play modes).
const disableDraggingTargets = (startingPoint: HTMLElement) => {
    const page = startingPoint.closest(".bloom-page") as HTMLElement;
    page.querySelectorAll("[data-target-of]").forEach((elt: HTMLElement) => {
        elt.removeEventListener("mousedown", startDraggingTarget);
    });
    //Slider: if (page.getAttribute("data-activity") === "drag-word-chooser-slider") {
    //     const wrapper = page.getElementsByClassName(
    //         "bloom-activity-slider"
    //     )[0] as HTMLElement;
    //     wrapper.removeEventListener("click", designTimeClickOnSlider);
    // }
};

const overlap = (start: HTMLElement, end: HTMLElement): boolean => {
    return (
        start.offsetLeft + start.offsetWidth > end.offsetLeft &&
        start.offsetLeft < end.offsetLeft + end.offsetWidth &&
        start.offsetTop + start.offsetHeight > end.offsetTop &&
        start.offsetTop < end.offsetTop + end.offsetHeight
    );
};

// Make things right for start mode when something happened to an element (possibly draggable)
// that might affect the target and even other draggables, such as clicking an element on the page
// or moving or resizing a draggable.
// Draw the arrow from the draggable to its target if it has one (and remove any previous arrow).
// If the draggable is resized, adjust the target (if any) to match.
// If forceAdjustAll is true, or we're in auto-adjust mode, adjust all draggables and targets
// on the page to match the size of the draggable, except that image targets are not resized.
export const adjustTarget = (
    draggable: HTMLElement,
    target: HTMLElement | undefined,
    forceAdjustAll?: boolean,
) => {
    let arrow = draggable.ownerDocument.getElementById(
        "target-arrow",
    ) as unknown as SVGSVGElement;
    if (!target) {
        // if there is a target, we'll adjust the existing arrow if any.
        // If not, get rid of any arrow now.
        if (arrow) {
            arrow.remove();
        }
    }
    // This may get called when we click something that isn't a draggable at all.
    // That gets rid of any arrow. It shouldn't do anything else.
    if (!isDraggable(draggable)) {
        return;
    }
    const allSameSize = doesContainingPageHaveSameSizeMode(draggable);
    // get height and width of things this way, because sometimes some are not visible
    // (e.g., when creating letters in the drag-letter-to-target game)
    const getHeight = (elt: HTMLElement) => {
        return pxToNumber(elt.style.height);
    };
    const getWidth = (elt: HTMLElement) => {
        return pxToNumber(elt.style.width);
    };
    // if the target is not the same size, presumably the draggable size changed, in which case
    // we need to adjust the target, and possibly all other targets and draggables on the page.
    // If there's no target, just assume we need to adjust all if we're keeping sizes the same.
    // Note: an image might be a different size even though it has not been resized; not a great
    // problem if we adjust things anyway.
    let adjustAll = forceAdjustAll ?? false;
    if (!target) {
        adjustAll = true;
    } else if (target.hasAttribute(kTargetHoldsAttribute)) {
        // A target that holds several pieces has room for several pieces of its piece's size, not
        // the size of one.
        scaleTargetWithPieces(target, draggable);
    } else {
        if (getHeight(target) !== getHeight(draggable)) {
            if (!allSameSize) {
                target.style.height = `${getHeight(draggable)}px`;
            }
            adjustAll = true;
        }
        if (getWidth(target) !== getWidth(draggable)) {
            if (!allSameSize) {
                target.style.width = `${getWidth(draggable)}px`;
            }
            adjustAll = true;
        }
    }

    // Resize everything, unless that behavior is turned off.
    // Enhance: possibly we should only resize the ones that are initially the same size as the
    // target used to be? That could be useful if we ever again allow letter and word draggables
    // on the same game.
    if (adjustAll && allSameSize) {
        // We need to adjust the position of all the targets and non-image draggables other than the one we started with.
        const page = draggable.closest(".bloom-page") as HTMLElement;
        const otherDraggables: HTMLElement[] = [];
        const draggableImages: HTMLElement[] = [];
        const draggables: HTMLElement[] = getAllDraggables(
            page,
        ) as HTMLElement[];
        draggables.forEach((x) => {
            const img = getImageFromCanvasElement(x);
            // I don't think we want to increase the minimum size of targets to account
            // for images that are still placeholders.
            if (img && !isPlaceHolderImage(img.getAttribute("src"))) {
                draggableImages.push(x as HTMLElement);
            } else if (x !== draggable) {
                otherDraggables.push(x as HTMLElement);
            }
        });
        const targets: HTMLElement[] = Array.from(
            page.querySelectorAll("[data-target-of]"),
        );

        let targetHeight = getHeight(draggable);
        let targetWidth = getWidth(draggable);
        if (draggableImages.length > 0) {
            targetHeight = Math.max(...draggables.map((x) => getHeight(x)));
            targetWidth = Math.max(...draggables.map((x) => getWidth(x)));
        }

        // from BL-14646 we decided to limit this "same size" behavior to the targets only
        // on the idea that with the grid, it's easy to get all the draggables the same size if you want,
        // but the targets can't be manipulated directly so doing this automatically makes sense.
        //otherDraggables.concat(targets).forEach((elt: HTMLElement) => {
        targets.forEach((elt: HTMLElement) => {
            if (elt.hasAttribute(kTargetHoldsAttribute)) {
                return;
            }
            if (getHeight(elt) !== targetHeight) {
                elt.style.height = `${targetHeight}px`;
            }
            if (getWidth(elt) !== targetWidth) {
                elt.style.width = `${targetWidth}px`;
            }
        });
    }
    if (!target) {
        return;
    }
    // if start and end overlap, or the draggable is scrolled out of sight in a drawer, we don't want an arrow
    if (overlap(draggable, target) || !isInSightInEditor(draggable)) {
        if (arrow) {
            arrow.remove();
        }
        return;
    }
    arrow = makeArrowShape(draggable, target, arrow);
};

// Set the internals of the arrow SVG to make an arrow from the center of the draggable
// (but the part inside the draggable is omitted )
// to a corner or side mid-point on the the target that is closest to the center of the draggable.
const makeArrowShape = (
    draggable: HTMLElement,
    target: HTMLElement,
    arrow: SVGSVGElement,
): SVGSVGElement => {
    // These values make a line from the center of the draggable to the center of the target.
    const startX = draggable.offsetLeft + draggable.offsetWidth / 2;
    const startY = draggable.offsetTop + draggable.offsetHeight / 2;
    const endXCenter = target.offsetLeft + target.offsetWidth / 2;
    const endYCenter = target.offsetTop + target.offsetHeight / 2;

    // Figure out where the tip of the arrow should be. At least one of these will be changed,
    // so that we end up at a corner or side midpoint of the target.
    // (This assumes the two don't overlap. If they do, we don't make an arrow at all.)
    let endX = endXCenter;
    let endY = endYCenter;
    if (target.offsetLeft > startX) {
        // The target is entirely to the right of the center of the draggable.
        // We will go for one of the points on the left of the target.
        endX = target.offsetLeft;
    } else if (target.offsetLeft + target.offsetWidth < startX) {
        // The target is entirely to the left of the center of the draggable.
        // We will go for one of the points on the right of the target.
        endX = target.offsetLeft + target.offsetWidth;
    }
    if (target.offsetTop > startY) {
        // The target is entirely below the center of the draggable.
        // We will go for one of the points on the top of the target.
        endY = target.offsetTop;
    } else if (target.offsetTop + target.offsetHeight < startY) {
        // The target is entirely above the center of the draggable.
        // We will go for one of points on the bottom of the target.
        endY = target.offsetTop + target.offsetHeight;
    }

    if (!arrow) {
        // Make an empty SVG that we will add lines to to make the arrow.
        arrow = draggable.ownerDocument.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg",
        );
        arrow.setAttribute("id", "target-arrow");
        arrow.setAttribute("class", "bloom-ui"); // so it won't be saved with the page
        draggable.parentElement!.appendChild(arrow);
    }

    // But we actually want to start the arrow from the border of the draggable.
    // If the line runs through the top or bottom border:
    const yMultiplier = startY < endY ? 1 : -1;
    const deltaYTB = (draggable.offsetHeight / 2) * yMultiplier;
    const startYTB = startY + deltaYTB;
    // If it's a horizontal arrow, we won't be using this, but we need to avoid dividing by zero and get a really big number
    const deltaXTB =
        endY === startY
            ? 10000000
            : ((startYTB - startY) * (endX - startX)) / (endY - startY);
    const startXTB = startX + deltaXTB;

    // If the line runs through the left or right border:
    const xMultiplier = startX < endX ? 1 : -1;
    const deltaXLR = (draggable.offsetWidth / 2) * xMultiplier;
    const startXLR = startX + deltaXLR;
    // If it's a vertical arrow, we won't be using this, but we need to avoid dividing by zero and get a really big number
    const deltaYLR =
        endX === startX
            ? 10000000
            : ((startXLR - startX) * (endY - startY)) / (endX - startX);
    const startYLR = startY + deltaYLR;

    // We need to use the point that is closest to the center of the draggable.
    // (The real delta would require sqrt, but we can just compare delta-squared values.)
    const deltaTB = deltaXTB * deltaXTB + deltaYTB * deltaYTB;
    const deltaLR = deltaXLR * deltaXLR + deltaYLR * deltaYLR;

    // The point where we actually want the starting point of the arrow.
    const finalStartX = deltaTB < deltaLR ? startXTB : startXLR;
    const finalStartY = deltaTB < deltaLR ? startYTB : startYLR;

    const finalEndX = endX;
    const finalEndY = endY;

    const deltaX = finalEndX - finalStartX;
    const deltaY = finalEndY - finalStartY;

    let line = arrow.firstChild as SVGLineElement;
    let line2 = line?.nextSibling as SVGLineElement;
    let line3 = line2?.nextSibling as SVGLineElement;
    if (!line) {
        line = draggable.ownerDocument.createElementNS(
            "http://www.w3.org/2000/svg",
            "line",
        );
        arrow.appendChild(line);
        line2 = draggable.ownerDocument.createElementNS(
            "http://www.w3.org/2000/svg",
            "line",
        );
        arrow.appendChild(line2);
        line3 = draggable.ownerDocument.createElementNS(
            "http://www.w3.org/2000/svg",
            "line",
        );
        arrow.appendChild(line3);
    }

    const arrowheadLength = 14;
    const angle =
        deltaY === 0 ? Math.sign(deltaX) * Math.PI : Math.atan(deltaX / deltaY);
    const baseX = 0;
    const baseY = 0;
    const tipX = deltaX;
    const tipY = deltaY;

    const leftAngle = angle + Math.PI / 4;
    const rightAngle = angle - Math.PI / 4;
    const leftArrowX =
        tipX + Math.sin(leftAngle) * -arrowheadLength * Math.sign(deltaY);
    const leftArrowY =
        tipY + Math.cos(leftAngle) * -arrowheadLength * Math.sign(deltaY);
    const rightArrowX =
        tipX + Math.sin(rightAngle) * -arrowheadLength * Math.sign(deltaY);
    const rightArrowY =
        tipY + Math.cos(rightAngle) * -arrowheadLength * Math.sign(deltaY);

    line.setAttribute("x1", baseX.toString());
    line.setAttribute("y1", baseY.toString());
    line.setAttribute("x2", tipX.toString());
    line.setAttribute("y2", tipY.toString());
    line2.setAttribute("x2", tipX.toString());
    line2.setAttribute("y2", tipY.toString());
    line3.setAttribute("x2", tipX.toString());
    line3.setAttribute("y2", tipY.toString());
    line2.setAttribute("x1", leftArrowX.toString());
    line2.setAttribute("y1", leftArrowY.toString());
    line3.setAttribute("x1", rightArrowX.toString());
    line3.setAttribute("y1", rightArrowY.toString());

    // Now figure out how big the arrow is and where to put it.
    const minX = Math.min(baseX, tipX, leftArrowX, rightArrowX);
    const maxX = Math.max(baseX, tipX, leftArrowX, rightArrowX);
    const minY = Math.min(baseY, tipY, leftArrowY, rightArrowY);
    const maxY = Math.max(baseY, tipY, leftArrowY, rightArrowY);
    // Big enough to hold all the points that make up the arrow
    arrow.setAttribute("width", (maxX - minX).toString());
    arrow.setAttribute("height", (maxY - minY).toString());
    // This viewBox avoids the need to translate all the points in the lines
    arrow.setAttribute(
        "viewBox",
        `${minX} ${minY} ${maxX - minX} ${maxY - minY}`,
    );
    arrow.style.left = finalStartX + minX + "px";
    arrow.style.top = finalStartY + minY + "px";
    // The arrow is "on top" of the targets, so if one of them happens to be inside the
    // rectangle that contains the arrow, without this it would not get mouse events.
    arrow.style.pointerEvents = "none";

    // Match the arrow to the target's outline color so the two read as a pair. We read the
    // target's resolved border color rather than the --game-draggable-target-outline-color
    // variable directly, so themes that define it via color-mix() still yield a concrete color.
    const color =
        target.ownerDocument.defaultView!.getComputedStyle(
            target,
        ).borderTopColor;
    const strokeWidth = "3";
    const lines = [line, line2, line3];
    lines.forEach((l) => {
        l.setAttribute("stroke", color);
        l.setAttribute("stroke-width", strokeWidth);
    });
    arrow.style.zIndex = "1003";
    arrow.style.position = "absolute";
    return arrow;
};

let targetBeingDragged: HTMLElement;
let targetClickOffsetLeft = 0;
let targetClickOffsetTop = 0;
let targetInitialPositions: { x: number; y: number; elt: HTMLElement }[] = [];
let snappedToExisting = false;

// Handle mousedown that begins dragging a target (one of the fixed destinations when playing,
// but in the Start tab they can be moved). Saves some initial state so we can do snapping,
// and sets up the mousemove and mouseup handlers that do the actual dragging and snapping.
const startDraggingTarget = (e: MouseEvent) => {
    const canvasElementManager = getCanvasElementManager();
    if (!canvasElementManager) {
        return;
    }
    // get the mouse cursor position at startup:
    const target = e.currentTarget as HTMLElement;
    targetBeingDragged = target;
    const page = target.closest(".bloom-page") as HTMLElement;
    const targets = Array.from(
        page.querySelectorAll("[data-target-of]"),
    ) as HTMLElement[];
    const canvasElements = Array.from(
        page.querySelectorAll(kCanvasElementSelector),
    ) as HTMLElement[];
    guideProvider.startDrag("move", [...targets, ...canvasElements]);

    const scale = page.getBoundingClientRect().width / page.offsetWidth;
    targetInitialPositions = [];
    targets.forEach((elt: HTMLElement) => {
        const x = elt.offsetLeft;
        const y = elt.offsetTop;
        targetInitialPositions.push({ x, y, elt });
    });
    // Sort first by y so we can compare two adjacent ones to see if they are in a row.
    targetInitialPositions.sort((a, b) => {
        const yDelta = a.y - b.y;
        return yDelta === 0 ? a.x - b.x : yDelta;
    });

    targetClickOffsetLeft = e.clientX / scale - target.offsetLeft;
    targetClickOffsetTop = e.clientY / scale - target.offsetTop;
    page.addEventListener("mouseup", stopDraggingTarget);
    page.addEventListener("mousemove", dragTarget);
    canvasElementManager.setActiveElement(getPieceOfTarget(target));
    dragTarget(e); // some side effects like drawing the arrow we want even if no movement happens.
};

const snapProvider = new CanvasSnapProvider();
const guideProvider = new CanvasGuideProvider();

const snapDelta = 30; // review: how close do we want?
const defaultGapBetweenTargets = 15;
const dragTarget = (e: MouseEvent) => {
    const page = targetBeingDragged.closest(".bloom-page") as HTMLElement;
    const scale = page.getBoundingClientRect().width / page.offsetWidth;
    e.preventDefault();
    // Where will we move the target to? If no snaps, we move it to stay in the same place
    // relative to the mouse.
    let x = e.clientX / scale - targetClickOffsetLeft;
    let y = e.clientY / scale - targetClickOffsetTop;
    const deltaMin = Number.MAX_VALUE;
    const deltaRowMin = Number.MAX_VALUE;
    const width = targetBeingDragged.offsetWidth;
    snappedToExisting = false;
    // This code tries to snap a dragged target so as to form a row with other targets at a uniform spacing,
    // including moving others over if a new one gets dragged on top of an existing one.
    // It conflicts with the new goal of making the targets snap to the grid, so we are not using it for now.
    // There's probably other code we could delete or comment out that is only needed to support this, but for now,
    // the main thing is not to have two conflicting snap behaviors.
    // for (let i = 0; i < targetInitialPositions.length; i++) {
    //     const slot = targetInitialPositions[i];
    //     const deltaX = slot.x - x;
    //     const deltaY = slot.y - y;
    //     const delta = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    //     // It's interesting if it is dropped on top of another target(or where it started),
    //     // but only if that target is in a row.
    //     let inRow = false;
    //     if (i > 0 && targetInitialPositions[i - 1].y === slot.y) {
    //         inRow = true;
    //     }
    //     if (
    //         i < targetInitialPositions.length - 1 &&
    //         targetInitialPositions[i + 1].y === slot.y
    //     ) {
    //         inRow = true;
    //     }
    //     if (inRow && delta < deltaMin) {
    //         deltaMin = delta;
    //         if (delta < snapDelta) {
    //             x = slot.x;
    //             y = slot.y;
    //             snappedToExisting = true;
    //         }
    //     }
    //     // It's also interesting if it is dropped to the right of another target
    //     // Todo: possibly also if it is below another one?
    //     // Right of it's own start position, which is likely in range initially, is not interesting.
    //     if (slot.elt === targetBeingDragged) {
    //         continue;
    //     }
    //     // By default look at a position a bit to the right of the current target.
    //     let spacing = width + defaultGapBetweenTargets;
    //     if (inRow) {
    //         // if the current target is in a row, look at a position the same distance to the right as the row spacing.
    //         const row = targetInitialPositions.filter(s => s.y === slot.y);
    //         spacing = row[row.length - 1].x - row[row.length - 2].x;
    //     }
    //     const deltaXRow = slot.x + spacing - x;
    //     const deltaRow = Math.sqrt(deltaXRow * deltaXRow + deltaY * deltaY);
    //     if (deltaRow < deltaRowMin) {
    //         deltaRowMin = deltaRow;
    //         // For a "to the right of" position to be interesting, it must be closer to that
    //         // position than to any other target
    //         if (deltaRow < snapDelta && deltaRow < deltaMin) {
    //             if (inRow) {
    //                 // If there isn't already a row, we'd only be guessing at spacing
    //                 // so don't snap in that direction.
    //                 x = slot.x + spacing;
    //             }
    //             y = slot.y;
    //             snappedToExisting = false;
    //         }
    //     }
    // }

    const snappedPoint = snapProvider.getPosition(e, x, y);
    x = snappedPoint.x;
    y = snappedPoint.y;

    targetBeingDragged.style.top = y + "px";
    targetBeingDragged.style.left = x + "px";

    const draggable = getPieceOfTarget(targetBeingDragged);
    if (draggable) {
        adjustTarget(draggable, targetBeingDragged);
    }
    guideProvider.duringDrag(targetBeingDragged);
};

const stopDraggingTarget = (_: MouseEvent) => {
    snapProvider.endDrag();
    guideProvider.endDrag();
    const page = targetBeingDragged.closest(".bloom-page") as HTMLElement;
    if (snappedToExisting) {
        // Move things around so we end up with an evenly spaced row again.
        const row = targetInitialPositions.filter(
            (s) => s.y === targetBeingDragged.offsetTop,
        );
        const indexDroppedOn = row.findIndex(
            (s) => s.x === targetBeingDragged.offsetLeft,
        );
        const indexDragged = row.findIndex((s) => s.elt === targetBeingDragged);
        if (indexDragged !== indexDroppedOn) {
            // if equal, we didn't really move it at all.
            const spacing =
                row.length >= 2
                    ? row[row.length - 1].x - row[row.length - 2].x
                    : // We dropped on another target that's not in a row. Create a row.
                      targetBeingDragged.offsetWidth + defaultGapBetweenTargets;
            if (indexDragged < 0) {
                // Not in the row previously, move others over.
                for (let i = row.length - 1; i >= indexDroppedOn; i--) {
                    row[i].elt.style.left = `${row[i].x + spacing}px`;
                }
            } else if (indexDroppedOn < indexDragged) {
                // Move others right.
                for (let i = indexDragged - 1; i >= indexDroppedOn; i--) {
                    row[i].elt.style.left = `${row[i].x + spacing}px`;
                }
            } else {
                // Move others left.
                for (let i = indexDragged + 1; i <= indexDroppedOn; i++) {
                    row[i].elt.style.left = `${row[i].x - spacing}px`;
                }
            }
        }
    }

    page.removeEventListener("mouseup", stopDraggingTarget);
    page.removeEventListener("mousemove", dragTarget);
};

// Set a class that CSS rules can use to modify the appearance of elements based on which
// tab we are in.
// The class is put on the parent element of the page. This is better than putting it on
// the page itself, because we don't want it saved. It's better than putting it on the body,
// because that doesn't work in Bloom Player due to the way we polyfill scoped styles.
const updateTabClass = (tabIndex: number) => {
    const page = getBloomPageElement();
    if (!page) {
        // try again in a bit (this might happen if the toolbox iframe loads faster than the page iframe)
        setTimeout(() => {
            updateTabClass(tabIndex);
        }, 100);
        return;
    }
    const classes = [
        "drag-activity-start",
        "drag-activity-correct", // in correct tab, or in Play after verifying answer is correct
        "drag-activity-wrong", // in wrong tab, or in Play after finding answer is wrong
        "drag-activity-play", // when in Play mode, either Play tab or Bloom Player.
        // doesn't have a tab, but used in Play when showing the correct answer.
        "drag-activity-solution",
    ];
    const isCanvasGame = isCanvasGameActivityType(
        page.getAttribute("data-activity") ?? "",
    );
    for (let i = 0; i < classes.length; i++) {
        const className = classes[i];
        classSetter(page, className, isCanvasGame && i === tabIndex);
    }
};

const getSoundFilesAsync = async (prefix: string): Promise<string[]> => {
    const result = await getWithPromise(
        `fileIO/listFiles?subPath=sounds&match=${prefix}_*`,
    );
    if (!result || !result.data) {
        return []; // huh?
    }
    return result.data.files as string[];
};

const getSoundOptions = (
    prefix: string,
    files: string[],
    currentId: string,
    defaultLabel: string,
    noneLabel: string,
    chooseLabel: string,
): { label: string; id: string; divider: boolean }[] => {
    const soundOptions = [
        { label: defaultLabel, id: "default", divider: false },
        { label: noneLabel, id: "none", divider: true },
    ];
    const idToLabel = (label) =>
        label
            .replace(new RegExp(`^${prefix}_`), "") // don't use substring, for own sounds prefix might not be found
            .replace(/\.mp3$/i, "")
            .replace(/\.webm/i, "")
            .replace("_", " ")
            .replace("-", " ")
            .replace(/ pixabay/i, "");

    files.forEach((file) => {
        soundOptions.push({ label: idToLabel(file), id: file, divider: false });
    });
    soundOptions[soundOptions.length - 1].divider = true;

    soundOptions.push({ label: chooseLabel, id: "choose", divider: false });

    if (
        currentId !== "none" &&
        !soundOptions.find((opt) => opt.id === currentId)
    ) {
        soundOptions.splice(0, 0, {
            label: idToLabel(currentId),
            id: currentId,
            divider: false,
        });
    }
    return soundOptions;
};

export let soundFolder: string;
export const setSoundFolder = (folder: string) => {
    soundFolder = folder;
};

export const copyAndPlaySoundAsync = async (
    newSoundId: string,
    page: HTMLElement,
    copyBuiltIn: boolean,
    soundType?: SoundType,
) => {
    if (copyBuiltIn) {
        await copyBuiltInSoundAsync(newSoundId);
    }
    playSound(newSoundId, page, soundType);
};

const copyBuiltInSoundAsync = async (newSoundId: string) => {
    if (!newSoundId) {
        return;
    }
    const resultAudioDir = await postJson(
        "fileIO/getSpecialLocation",
        "CurrentBookAudioDirectory",
    );

    if (!resultAudioDir) {
        return; // huh??
    }

    const targetPath = resultAudioDir.data + "/" + newSoundId;
    await postData("fileIO/copyFile", {
        from: encodeURIComponent(newSoundId),
        to: encodeURIComponent(targetPath),
    });
};

export const showDialogToChooseSoundFileAsync = async () => {
    const title = await theOneLocalizationManager.asyncGetText(
        "EditTab.Toolbox.DragActivity.ChooseSoundFile",
        "Choose Sound File",
        "",
    );
    const result = await postJson("fileIO/chooseFile", {
        // Enhance: use something with a callback that can't timeout
        title,
        fileTypes: [
            {
                name: "MP3",
                extensions: ["mp3"],
            },
        ],
        defaultPath: soundFolder,
        destFolder: "audio",
    });
    if (result?.data) {
        setSoundFolder(result?.data);
    }
    return result?.data;
};

// The core of the Game tool. (a good many classes and function names reflect its original
// name, Drag Activity Tool))
const DragActivityControls: React.FunctionComponent<{
    activeTab: number;
    pageGeneration: number; // incremented when the page changes
}> = (props) => {
    // The sound files for correct and wrong answers, determined by attributes of the page.
    const [correctSoundId, setCorrectSoundId] = useState("default");
    const [wrongSoundId, setWrongSoundId] = useState("default");

    // The core type of activity of the current page, from the data-activity attribute.
    const [activityType, setActivityType] = useState<string>("");

    // Option values, stored in page attributes
    const [allItemsSameSize, setAllItemsSameSize] = useState(true);
    const [showTargetsDuringPlay, setShowTargetsDuringPlay] = useState(true);
    const [showAnswersInTargets, setShowAnswersInTargets] = useState(false);
    // Options of a multiple-choice page, also stored in page attributes (see multipleChoiceAuthoring.ts).
    const [choiceMode, setChoiceModeState] = useState<ChoiceMode>("single");
    const [showChoiceMarkers, setShowChoiceMarkersState] = useState(true);

    // Observer to copy changes to the current canvas element to its target when showAnswersInTargets is true.
    const draggableToTargetObserver = React.useRef<MutationObserver | null>(
        null,
    );

    // Menu item names for 'none' and "Choose...", options in both the correct and wrong sound menus.
    const defaultLabel = useL10n("Default", "Common.Default", "");
    const noneLabel = useL10n("None", "EditTab.Toolbox.DragActivity.None", "");
    const chooseLabel = useL10n(
        "Choose...",
        "EditTab.Toolbox.DragActivity.ChooseSound",
        "",
    );

    const canvasElementManager = getCanvasElementManager();
    let currentCanvasElement = canvasElementManager?.getActiveElement();
    // Currently we mainly use this to decide whether to show the delete and duplicate buttons.
    // Maybe those are obsolete now we have the new toolbox?
    // In any case, we don't want to duplicate or delete a background image, so it doesn't count.
    if (currentCanvasElement?.classList.contains(kBackgroundImageClass)) {
        currentCanvasElement = undefined;
    }
    const currentCanvasElementTargetId = currentCanvasElement?.getAttribute(
        kDraggableIdAttribute,
    );
    // Found again on each render, because two pieces can have the same id and different targets, and
    // the canvas element menu can take a target away or make one while its piece stays selected.
    const currentDraggableTarget =
        currentCanvasElementTargetId &&
        currentCanvasElement?.closest(".bloom-page")
            ? getTarget(currentCanvasElement)
            : undefined;
    const [_, setBubble] = useState<BubbleSpec | undefined>(undefined);
    useEffect(() => {
        // The only use of this is to force a re-render when the canvas element changes.
        // We will get a different result from getActiveElement, and various things may need
        // to update as a result.
        // For better or worse, I'm currently not bothering to detach from these
        // requests. I'm not entirely sure we we don't need the notifications, even if the tool is
        // hidden, at least to make sure things are right if it is shown again.
        // At worst, CanvasElementManager is a singleton, and we only allow one
        // requester with the key dragActivityTool, so it won't be a large leak.
        canvasElementManager?.requestCanvasElementChangeNotification(
            "dragActivityTool",
            (b) => setBubble(b?.getBubbleSpec()),
        );
    }, [props.pageGeneration, canvasElementManager]);
    // The main point of this is to make the visibility of the arrow consistent with whether
    // a draggable is actually selected when changing pages. As far as I know, we don't need to do it when the
    // draggable or target change otherwise...other code handles target adjustment for those changes...
    // but it's fairly harmless to do it an extra time, and makes lint happy, and maybe will
    // catch some inconsistency that would otherwise be missed.
    useEffect(() => {
        if (currentCanvasElement) {
            adjustTarget(currentCanvasElement, currentDraggableTarget);
        } else {
            const page = getBloomPageElement();
            const arrow = page?.querySelector("#target-arrow") as HTMLElement;
            if (arrow) {
                arrow.remove();
            }
        }
    }, [currentCanvasElement, currentDraggableTarget, props.pageGeneration]);
    // If applicable, set up an observer to copy changes to the current canvas element to its target,
    // whenever the target (or other relevant factors) changes. I don't think there's any
    // way an unselected canvas element can change in a way that requires the target to do so.
    // (For example, a style change might affect it, but would have the same effect on the target.)
    // We don't need this when the active tab is the play tab, because the content of the
    // draggable can't change, and also, we don't want to copy the content to the target
    // if in that mode unless showAnswersInTargets is true.
    useEffect(() => {
        if (draggableToTargetObserver.current) {
            draggableToTargetObserver.current.disconnect();
            draggableToTargetObserver.current = null;
        }
        if (
            props.activeTab !== playTabIndex &&
            currentCanvasElement &&
            currentDraggableTarget
        ) {
            draggableToTargetObserver.current = new MutationObserver(() => {
                // Skip if it's no longer current (observer hasn't been removed yet)
                if (
                    currentCanvasElement !==
                    getCanvasElementManager()?.getActiveElement()
                ) {
                    return;
                }
                // copyContentToTarget diffs the result against the current target
                // innerHTML before making any DOM change, so it's safe to call even
                // when the mutation doesn't actually affect the copy (e.g. position
                // changes during a canvas element drag).
                copyContentToTargetAndCleanup(currentCanvasElement);
            });
            draggableToTargetObserver.current.observe(currentCanvasElement, {
                childList: true,
                subtree: true,
                // It's not obvious that we need to observe attribute changes, since
                // copyContentToTargetAndCleanup() mainly copies content. However, it does
                // pay attention to the size of the container, and uses it to create a cropping
                // container inside the target in some cases. Especially when moving the
                // right and bottom crop handles, the attributes of the img don't change at all,
                // but the size of the cropping container needs to.
                // There are lots of possible attribute changes on the canvas element
                // that we don't care about, but rather than making a complex filter,
                // I decided to just leave it to copyContentToTargetAndCleanup to ignore
                // irrelevant ones, by means of a test that doesn't replace the content
                // if the innerHTML of the target isn't actually going to change.
                attributes: true,
            });
        }
    }, [currentCanvasElement, currentDraggableTarget, props.activeTab]);
    // Get various state values from the current page, initially and whenever it changes.
    useEffect(() => {
        const getStateFromPage = () => {
            const page = getBloomPageElement();
            if (!page) {
                // Hopefully the only way this happens is if the toolbox iframe loads faster than the page iframe.
                setTimeout(() => {
                    getStateFromPage();
                }, 100);
                return;
            }

            setAllItemsSameSize(doesContainingPageHaveSameSizeMode(page));
            setShowTargetsDuringPlay(
                page.getAttribute("data-show-targets-during-play") !== "false",
            );
            setShowAnswersInTargets(
                page.getAttribute("data-show-answers-in-targets") === "true",
            );
            setChoiceModeState(getChoiceMode(page));
            setShowChoiceMarkersState(getShowChoiceMarkers(page));
            const getSoundId = (attr: string) => {
                const id = page.getAttribute(attr);
                // No value at all means default. We did it this way because legacy games
                // without this attribute should play the default sound.
                return id ?? "default";
            };
            setCorrectSoundId(getSoundId("data-correct-sound"));
            setWrongSoundId(getSoundId("data-wrong-sound"));
            setActivityType(page.getAttribute("data-activity") ?? "");
        };
        getStateFromPage();
    }, [props.pageGeneration]);

    const updateSoundShowingDialog = async (soundType: SoundType) => {
        const newSoundId = await showDialogToChooseSoundFileAsync();
        if (!newSoundId) {
            return;
        }

        const page = getBloomPageElement()!;
        const copyBuiltIn = false; // already copied, and not in our sounds folder
        setSound(soundType, newSoundId, copyBuiltIn);
        playSound(newSoundId, page);
    };

    // There's a lot of async stuff here, and a lot of arguments passed. Some of the argument-passing
    // could be avoided by making getSoundFilesAsync and/or getSoundOptionsAsync local functions.
    // My goal in breaking things up like this was that we clearly only need to do the server queries
    // (to localize None and Choose and get the lists of files) once each, while making it very clear
    // when the list of options must be recomputed.
    const [correctFiles, setCorrectFiles] = useState<string[]>([]);
    const [wrongFiles, setWrongFiles] = useState<string[]>([]);
    useEffect(() => {
        getSoundFilesAsync("correct").then(setCorrectFiles);
        getSoundFilesAsync("wrong").then(setWrongFiles);
    }, []);

    const correctSoundOptions = useMemo(
        () =>
            getSoundOptions(
                "correct",
                correctFiles,
                correctSoundId,
                defaultLabel,
                noneLabel,
                chooseLabel,
            ),
        [correctFiles, correctSoundId, defaultLabel, noneLabel, chooseLabel],
    );
    const wrongSoundOptions = useMemo(
        () =>
            getSoundOptions(
                "wrong",
                wrongFiles,
                wrongSoundId,
                defaultLabel,
                noneLabel,
                chooseLabel,
            ),
        [wrongFiles, wrongSoundId, defaultLabel, noneLabel, chooseLabel],
    );

    // const [dragObjectType, setDragObjectType] = useState("text");
    // Todo: something has to call setDragObjectType when a draggable is selected.
    // Not needed until we implement the order circle game.
    // let titleId = "EditTab.Toolbox.DragActivity.ObjectsToDrag";
    // if (dragObjectType === "dragTarget") {
    //     titleId = "EditTab.Toolbox.DragActivity.DraggableTarget";
    // } else if (dragObjectType === "orderCircle") {
    //     titleId = "EditTab.Toolbox.DragActivity.OrderCircle";
    // }

    const onSoundItemChosen = (soundType: SoundType, newSoundId: string) => {
        if (newSoundId === "choose") {
            updateSoundShowingDialog(soundType);
            return;
        }
        if (
            (newSoundId === correctSoundId && soundType === "correct") ||
            (newSoundId === wrongSoundId && soundType === "wrong")
        ) {
            // Nothing is changing; also, we don't want to try to copy the sound file again, especially if it
            // is a user-chosen one that we won't find in our sounds folder.
            return;
        }
        // built-in sound needs to be copied to the book's audio folder,
        // unless there isn't one, or are using the default built into Bloom Player.
        const copyBuiltIn = newSoundId !== "none" && newSoundId !== "default";
        setSound(soundType, newSoundId, copyBuiltIn);
    };
    const setSound = (
        soundType: SoundType,
        newSoundId: string,
        copyBuiltIn: boolean,
    ) => {
        const page = getBloomPageElement()!;
        // The sound attributes hold the plain file name, deliberately NOT URL-encoded (unlike
        // data-backgroundaudio, which the toolbox does encode). C# reads these straight back as
        // file names. See the encoding conventions note on UrlPathString.cs.
        const setSoundAttr = (soundAttr: string, newSoundId: string) => {
            if (newSoundId === "default") {
                page.removeAttribute(soundAttr);
            } else {
                page.setAttribute(soundAttr, newSoundId);
            }
        };
        switch (soundType) {
            case "correct":
                setCorrectSoundId(newSoundId);
                setSoundAttr("data-correct-sound", newSoundId);
                break;
            case "wrong":
                setWrongSoundId(newSoundId);
                setSoundAttr("data-wrong-sound", newSoundId);
                break;
        }
        if (newSoundId !== "none") {
            // I think this can be fire-and-forget. But if you add something else that
            // needs the file to be there,you should await this, or add it to copyAndPlaySound.
            copyAndPlaySoundAsync(newSoundId, page, copyBuiltIn, soundType);
        }
    };

    const toggleAllSameSize = () => {
        const newAllSameSize = !allItemsSameSize;
        setAllItemsSameSize(newAllSameSize);
        const page = getBloomPageElement()!;
        page.setAttribute("data-same-size", newAllSameSize ? "true" : "false");
        if (newAllSameSize) {
            const canvasElementManager = getCanvasElementManager();
            let someDraggable = canvasElementManager?.getActiveElement(); // prefer the selected one
            if (!someDraggable || !isDraggable(someDraggable)) {
                // find something
                someDraggable = page.querySelector(
                    kDraggableIdAttribute,
                ) as HTMLElement;
            }
            if (!someDraggable) {
                return;
            }
            adjustTarget(someDraggable, getTarget(someDraggable), true);
        } else {
            // No longer all same size, so each target should match the size of its own draggable.
            // When images are involved, because of matching canvas element aspect ratio to image, it
            // isn't workable to make all the draggables the same size, so turning this off can
            // actually make a difference to image targets that previously matched the largest
            // draggable in each dimension.
            page.querySelectorAll(
                "[data-target-of] " + kImageContainerSelector,
            ).forEach((ic: HTMLElement) => {
                const target = ic.closest("[data-target-of]") as HTMLElement;
                target.style.width = ic.style.width;
                target.style.height = ic.style.height;
            });
        }
    };

    const toggleShowAnswersInTargets = () => {
        const newShowAnswersInTargets = !showAnswersInTargets;
        // This will trigger a new render that sets up the observer if needed.
        setShowAnswersInTargets(newShowAnswersInTargets);
        const page = getBloomPageElement()!;
        page.setAttribute(
            "data-show-answers-in-targets",
            newShowAnswersInTargets ? "true" : "false",
        );
        // Don't actually change it. Answers always show in Start mode.
    };

    const toggleShowTargetsDuringPlay = () => {
        const newShowTargetsDuringPlay = !showTargetsDuringPlay;
        setShowTargetsDuringPlay(newShowTargetsDuringPlay);
        const page = getBloomPageElement()!;
        page.setAttribute(
            "data-show-targets-during-play",
            newShowTargetsDuringPlay ? "true" : "false",
        );
    };

    const changeChoiceMode = (mode: ChoiceMode) => {
        setChoiceModeState(mode);
        setChoiceMode(getBloomPageElement()!, mode);
    };

    const toggleShowChoiceMarkers = () => {
        const newShowChoiceMarkers = !showChoiceMarkers;
        setShowChoiceMarkersState(newShowChoiceMarkers);
        setShowChoiceMarkers(getBloomPageElement()!, newShowChoiceMarkers);
    };

    // The rules of a scripted game are its own, so the parts of this tool that are for the rules of a
    // drag game or a multiple-choice page do not show for it.
    const page = getBloomPageElement();
    const isScripted = isScriptedGamePage(page);
    const whatScriptUses = isScripted ? getWhatGameScriptUses(page!) : [];

    const isMultipleChoice =
        activityType === kMultipleChoiceActivity && !isScripted;

    // Does this activity type have items that should be dragged to a specific location during play?
    // Sentence sorting actually does involve dragging things, but not items that the author can add manually;
    // they are created at play time. So it is not listed here.
    // It ought to be possible to make this a const and assign the result of the or, but somehow
    // doing so confuses typescript about the type of activityType, and we get spurious errors.
    let anyDraggables = false;
    if (
        !isScripted &&
        (activityType === "drag-letter-to-target" ||
            activityType === "drag-image-to-target" ||
            // anticipating
            activityType === "drag-to-destination")
    ) {
        anyDraggables = true;
    }
    let anyFixedInPlace = anyDraggables || isScripted;
    if (activityType === "drag-sort-sentence") {
        anyFixedInPlace = true;
    }

    // Does this activity type have a row of options buttons in Start mode?
    const anyOptions = anyDraggables; // but they might diverge as we do more?
    // which controls to show?
    const showLetterDraggable =
        activityType !== "drag-word-chooser-slider" &&
        activityType !== "drag-image-to-target";
    const showWordDraggable =
        activityType !== "drag-word-chooser-slider" &&
        activityType !== "drag-letter-to-target"; //&&
    // For now we'll show for this game also. We probably want to add a generic game
    // that shows all the options and go back to hiding it for this.
    //activityType !== "drag-image-to-target";
    const showImageDraggable = activityType !== "drag-letter-to-target";
    const showVideoDraggable = true;
    const showSoundDraggable = activityType !== "drag-letter-to-target";
    const legacyGame =
        activityType === "simple-dom-choice" ||
        activityType === "simple-checkbox-quiz";
    // The older kinds of game pages have none of the settings that a game has.
    const isInGamePossible = anyFixedInPlace || isMultipleChoice;
    const themeChooser = (!isScripted || whatScriptUses.includes("theme")) && (
        <ThemeChooser pageGeneration={props.pageGeneration} />
    );
    // What belongs to the page. With no part given, it has the settings of its game too.
    const getPageSettings = (part: "page" | undefined) => (
        <>
            {isMultipleChoice && (
                <MultipleChoiceOptions
                    choiceMode={choiceMode}
                    onChoiceModeChanged={changeChoiceMode}
                    showChoiceMarkers={showChoiceMarkers}
                    onToggleShowChoiceMarkers={toggleShowChoiceMarkers}
                />
            )}
            {legacyGame && (
                <>
                    <SoundControls
                        soundType="correct"
                        whenTheAnswerIsSubKey="CorrectSound"
                        soundOptions={correctSoundOptions}
                        currentSound={correctSoundId}
                        onSoundItemChosen={onSoundItemChosen}
                    />
                    <SoundControls
                        soundType="wrong"
                        whenTheAnswerIsSubKey="WrongSound"
                        soundOptions={wrongSoundOptions}
                        currentSound={wrongSoundId}
                        onSoundItemChosen={onSoundItemChosen}
                    />
                </>
            )}
            {anyOptions && (
                <ToolSettingsGroup headingL10nKey="EditTab.Toolbox.DragActivity.Options">
                    <div className="tool-settings-pictures">
                        <BloomTooltip
                            id="sameSize"
                            placement="top-end"
                            tip={
                                <Div l10nKey="EditTab.Toolbox.DragActivity.TargetsSameSize"></Div>
                            }
                        >
                            <div
                                css={css`
                                    ${optionCss(allItemsSameSize)}
                                `}
                                onClick={toggleAllSameSize}
                            >
                                <img src="images/uniform sized targets.svg"></img>
                            </div>
                        </BloomTooltip>
                        <BloomTooltip
                            id="sameSize"
                            placement="top-end"
                            tip={
                                <Div l10nKey="EditTab.Toolbox.DragActivity.ShowTargetsPlay"></Div>
                            }
                        >
                            <div
                                css={css`
                                    ${optionCss(showTargetsDuringPlay)}
                                `}
                                onClick={toggleShowTargetsDuringPlay}
                            >
                                <img src="images/Show Targets During Play.svg"></img>
                            </div>
                        </BloomTooltip>

                        <BloomTooltip
                            id="showAnswersInTargets"
                            placement="top"
                            tip={
                                <Div l10nKey="EditTab.Toolbox.DragActivity.ShowAnswersInTargets"></Div>
                            }
                        >
                            <div
                                css={css`
                                    ${optionCss(showAnswersInTargets)}
                                `}
                                onClick={toggleShowAnswersInTargets}
                            >
                                <img src="images/Show answers on targets.svg"></img>
                            </div>
                        </BloomTooltip>
                    </div>
                </ToolSettingsGroup>
            )}
            {isInGamePossible && (
                <GamePageAdvancedSettings
                    part={part}
                    // Each page has its own settings.
                    key={page?.id}
                    page={page}
                    only={isScripted ? whatScriptUses : undefined}
                    choosePage={(currentLink, onChosen) =>
                        getWorkspaceBundleExports().showLinkTargetChooserDialog(
                            currentLink,
                            onChosen,
                        )
                    }
                >
                    {anyDraggables && currentCanvasElementTargetId && (
                        <GameMarkControls
                            piece={currentCanvasElement!}
                            onAddAnotherPiece={makeAnotherPieceForSameTarget}
                            onAddInterchangeablePieceAndTarget={
                                makeInterchangeablePieceAndTarget
                            }
                        />
                    )}
                </GamePageAdvancedSettings>
            )}
        </>
    );
    if (page && !isPlayedPage(page)) {
        return (
            <UnplayedPageControls
                key={page.id}
                page={page}
                pageGeneration={props.pageGeneration}
            />
        );
    }
    return (
        <RequiresSubscriptionOverlayWrapper featureName={kGameToolId as string}>
            {props.activeTab === startTabIndex && (
                <div>
                    {anyDraggables && (
                        <CanvasElementItemRegion
                            l10nKey="EditTab.Toolbox.DragActivity.ObjectsToDrag"
                            theme="blueOnTan"
                        >
                            <CanvasElementItemRow>
                                {showLetterDraggable && (
                                    <CanvasElementTextItem
                                        css={draggableWordCss}
                                        l10nKey="EditTab.Toolbox.DragActivity.Letter"
                                        makeTarget={true}
                                        addClasses="draggable-text bloom-noAutoHeight"
                                        userDefinedStyleName="GameDragMediumCenter"
                                    />
                                )}
                                {showImageDraggable && (
                                    <Fragment>
                                        <CanvasElementImageItem
                                            makeTarget={
                                                activityType !==
                                                "drag-word-chooser-slider"
                                            }
                                            makeMatchingTextBox={
                                                activityType ===
                                                "drag-word-chooser-slider"
                                            }
                                            color={kBloomBlue}
                                            strokeColor={kBloomBlue}
                                            showOuterRectangle={true}
                                        />
                                        {showVideoDraggable && (
                                            <CanvasElementVideoItem
                                                makeTarget={
                                                    activityType !==
                                                    "drag-word-chooser-slider"
                                                }
                                                showOuterRectangle={true}
                                            />
                                        )}
                                    </Fragment>
                                )}
                            </CanvasElementItemRow>
                            <CanvasElementItemRow>
                                {showSoundDraggable && (
                                    <CanvasElementSoundItem />
                                )}
                                {showImageDraggable && (
                                    <CanvasElementCardItem makeTarget={true} />
                                )}
                                <CanvasElementTextItem
                                    css={draggableWordCss}
                                    l10nKey="EditTab.Toolbox.DragActivity.Word"
                                    makeTarget={true}
                                    addClasses="draggable-text bloom-noAutoHeight"
                                    hide={!showWordDraggable}
                                    userDefinedStyleName="GameDragMediumCenter"
                                />

                                {/* Slider: rather than reinstating this item, make the "selected item is part of answer" control work.
                                // Keeping this just as a reminder of what it might take to make that work.
                                 {activityType === "drag-word-chooser-slider" && (
                                    <CanvasElementWrongImageItem
                                        style="image"
                                        makeTarget={false}
                                        makeMatchingTextBox={false}
                                        color={kBloomBlue}
                                        strokeColor={kBloomBlue}
                                        // without this it won't be initially visible
                                        addClasses="bloom-activePicture"
                                        extraAction={bubble =>
                                            bubble.setAttribute(
                                                "data-img-txt",
                                                "wrong"
                                            )
                                        }
                                    />
                                )} */}
                            </CanvasElementItemRow>
                            {/* If we want this at all, it would only be in the drag-sort-sentence activity
                            <CanvasElementTextItem
                                css={textItemProps}
                                l10nKey="EditTab.Toolbox.DragActivity.OrderSentence"
                                style="none"
                                draggable={false}
                                addClasses="drag-item-order-sentence"
                            />
                        </CanvasElementItemRow> */}
                            {anyFixedInPlace && (
                                <div
                                    css={css`
                                        border-top: 3px solid ${kBloomBlue};
                                        opacity: 0.15;
                                        width: 100%;
                                        margin-top: 10px;
                                        //background-color: white;
                                        //margin: 0 10px 0 10px;
                                    `}
                                ></div>
                            )}
                        </CanvasElementItemRegion>
                    )}

                    {isMultipleChoice && <MultipleChoicePalette />}
                    {anyFixedInPlace && (
                        <CanvasElementItemRegion
                            // Items in this region are draggable in Start mode, but not in Play mode.
                            l10nKey="EditTab.Toolbox.DragActivity.FixedInPlace"
                            theme="blueOnTan"
                        >
                            <FixedInPlaceItems
                                // A drag page has one to drag, above.
                                hasCard={!anyDraggables}
                                // An Order Words page makes its own pieces, all in the sentence.
                                hasDrawer={
                                    activityType !== "drag-sort-sentence"
                                }
                            />
                        </CanvasElementItemRegion>
                    )}
                </div>
            )}
            {props.activeTab === startTabIndex && (
                <ToolSettings>
                    {!isScripted && (
                        <GameIntroText
                            gameType={getGameType(activityType, page)}
                        />
                    )}
                    {isInGamePossible && page ? (
                        <WholeGameSettings
                            key={page.id}
                            page={page}
                            whatScriptUses={
                                isScripted ? whatScriptUses : undefined
                            }
                            themeChooser={themeChooser}
                            pageSettings={getPageSettings}
                            selectionSettings={
                                currentCanvasElement && (
                                    <DrawerControls
                                        element={currentCanvasElement}
                                    />
                                )
                            }
                        />
                    ) : (
                        <>
                            {themeChooser}
                            {getPageSettings(undefined)}
                        </>
                    )}
                </ToolSettings>
            )}

            {props.activeTab === correctTabIndex && (
                <CorrectWrongControls
                    page={page!}
                    soundType="correct"
                    instructionsL10nKey="EditTab.Toolbox.DragActivity.CorrectInstructions"
                    whenTheAnswerIsSubKey="CorrectSound"
                    classToAddToItems="drag-item-correct"
                    soundOptions={correctSoundOptions}
                    currentSound={correctSoundId}
                    onSoundItemChosen={onSoundItemChosen}
                />
            )}

            {
                // At one point, we had extra controls in the Wrong tab to add Try Again and Show Answer buttons,
                // but decided to build those in.
                props.activeTab === wrongTabIndex && (
                    <CorrectWrongControls
                        page={page!}
                        soundType="wrong"
                        instructionsL10nKey="EditTab.Toolbox.DragActivity.WrongInstructions"
                        whenTheAnswerIsSubKey="WrongSound"
                        classToAddToItems="drag-item-wrong"
                        soundOptions={wrongSoundOptions}
                        currentSound={wrongSoundId}
                        onSoundItemChosen={onSoundItemChosen}
                    />
                )
            }
            {props.activeTab === playTabIndex && (
                <ToolSettings>
                    <Instructions l10nKey="EditTab.Toolbox.DragActivity.TestInstructions" />
                </ToolSettings>
            )}
        </RequiresSubscriptionOverlayWrapper>
    );
};

// The controls for a page that the reader does not play, such as a menu, an explanation or the score of a game. An ordinary page
// of the book shows only the choice of a game until it is in one.
const UnplayedPageControls: React.FunctionComponent<{
    page: HTMLElement;
    pageGeneration: number;
}> = (props) => {
    // The author can put the page in a game, or take it out, while this shows.
    const [, setChanges] = useState(0);
    useMountEffect(() => listenForGames(() => setChanges((old) => old + 1)));
    const isForGames =
        // Readers never see it, so nothing for them goes on it.
        !props.page.classList.contains(kGameMediaPageClass) &&
        (props.page.hasAttribute(kGameAttribute) ||
            props.page.getAttribute("data-tool-id") === kGameToolId);
    return (
        <RequiresSubscriptionOverlayWrapper featureName={kGameToolId as string}>
            {isForGames && props.page.querySelector(kBloomCanvasSelector) && (
                <CanvasElementItemRegion l10nKey="" theme="blueOnTan">
                    <LevelButtonItems page={props.page} />
                    <ScoreItems />
                    {/* No drawer: in the player, drawers only work on a page that is played. */}
                    <FixedInPlaceItems hasCard={true} hasDrawer={false} />
                </CanvasElementItemRegion>
            )}
            <ToolSettings>
                <WholeGameSettings
                    page={props.page}
                    themeChooser={
                        isForGames && (
                            <ThemeChooser
                                pageGeneration={props.pageGeneration}
                            />
                        )
                    }
                    pageSettings={
                        hasScorePictures(props.page)
                            ? () => <NumberOfScorePictures page={props.page} />
                            : undefined
                    }
                    selectionSettings={undefined}
                />
            </ToolSettings>
        </RequiresSubscriptionOverlayWrapper>
    );
};

// Four things fill a row of a palette. They shrink a little rather than touch.
const kRowOfFourCss =
    "justify-content: space-between; & > * { flex: none; width: 36px !important; } & > [data-testid=palette-none] { width: auto !important; padding: 0 !important; } svg, img { max-width: 36px; }";

// The items an author drags onto a page of a game that the reader can't move.
const FixedInPlaceItems: React.FunctionComponent<{
    hasCard: boolean;
    hasDrawer: boolean;
}> = (props) => (
    <Fragment>
        <PictureTextAndVideoItems hasCard={props.hasCard} />
        <CanvasElementItemRow>
            <CanvasElementGifItem />
            <CanvasElementRectangleItem />
            {props.hasDrawer && <CanvasElementDrawerItem />}
        </CanvasElementItemRow>
    </Fragment>
);

// The first row of the items that the reader can't move.
const PictureTextAndVideoItems: React.FunctionComponent<{
    hasCard: boolean;
}> = (props) => (
    <CanvasElementItemRow extraCss={props.hasCard ? kRowOfFourCss : undefined}>
        <CanvasElementImageItem
            makeTarget={false}
            color={kBloomBlue}
            strokeColor={kBloomBlue}
        />
        {props.hasCard && <CanvasElementCardItem />}
        <GameTextItem capitalize={true} />
        <CanvasElementVideoItem />
    </CanvasElementItemRow>
);

// The items an author drags onto a multiple-choice page: one of each kind, with no heading, since
// any of them may be an answer choice or plain content (the "Answer choice" command in its menu
// switches it). Those that start as answer choices get the game-choice class, and a text gets the
// answer style; see paletteItemStartsAsChoice.
export const MultipleChoicePalette: React.FunctionComponent = () => {
    const choiceClass = (item: MultipleChoicePaletteItem) =>
        paletteItemStartsAsChoice(item) ? kGameChoiceClass : undefined;
    const textStartsAsChoice = paletteItemStartsAsChoice("text");
    return (
        <CanvasElementItemRegion l10nKey="" theme="blueOnTan">
            <CanvasElementItemRow extraCss={kRowOfFourCss}>
                <CanvasElementImageItem
                    makeTarget={false}
                    addClasses={choiceClass("image")}
                    color={kBloomBlue}
                    strokeColor={kBloomBlue}
                />
                <CanvasElementCardItem addClasses={choiceClass("image")} />
                <GameTextItem
                    capitalize={true}
                    addClasses={choiceClass("text")}
                    userDefinedStyleName={
                        textStartsAsChoice ? kGameAnswerStyleName : undefined
                    }
                    defaultStyleProps={
                        textStartsAsChoice
                            ? kGameAnswerStyleDefaults
                            : undefined
                    }
                />
                <CanvasElementVideoItem addClasses={choiceClass("video")} />
            </CanvasElementItemRow>
            <CanvasElementItemRow>
                <CanvasElementGifItem addClasses={choiceClass("gif")} />
                <CanvasElementRectangleItem
                    addClasses={choiceClass("rectangle")}
                />
                <CanvasElementDrawerItem />
            </CanvasElementItemRow>
        </CanvasElementItemRegion>
    );
};

const GameTextItem: React.FunctionComponent<{
    addClasses?: string;
    capitalize?: boolean;
    // The style of the new text, without "-style"; the default is the plain game text style.
    userDefinedStyleName?: string;
    // If the book has no rule for userDefinedStyleName, one is made with these properties.
    defaultStyleProps?: StyleDefnProps;
}> = (props) => {
    // We don't want game text items to autosize, so we add this class to them. (BL-14779)
    let classesToAdd = props.addClasses ?? "";
    if (!classesToAdd.includes("bloom-noAutoHeight")) {
        classesToAdd = classesToAdd + " bloom-noAutoHeight";
    }
    return (
        <CanvasElementTextItem
            css={textItemCss({
                fontSize: "14pt",
                capitalize: props.capitalize,
            })}
            l10nKey="EditTab.Toolbox.DragActivity.Text"
            makeTarget={false}
            addClasses={classesToAdd.trim()}
            userDefinedStyleName={
                props.userDefinedStyleName ?? kPlainGameTextStyleName
            }
            defaultStyleProps={props.defaultStyleProps}
        />
    );
};

function textItemCss(options?: {
    fontSize?: string;
    darkBackground?: boolean;
    radius?: string;
    capitalize?: boolean;
}) {
    const fontSize = options?.fontSize ?? "larger";
    const darkBackground = options?.darkBackground ?? false;
    const radius = options?.radius ?? "0";
    const capitalize = options?.capitalize ?? false;
    return css`
        margin-left: 5px;
        text-align: center; // Center the text horizontally
        padding: 5px 0.5em;
        vertical-align: middle;
        color: ${darkBackground ? "white" : kBloomBlue};
        background-color: ${darkBackground ? kBloomBlue : "white"};
        border-radius: ${radius};
        font-size: ${fontSize};
        text-transform: ${capitalize ? "uppercase" : "none"};
    `;
}

const draggableWordCss = textItemCss({
    fontSize: "20px",
    darkBackground: true,
    radius: "5px",
});

const SoundControls: React.FunctionComponent<{
    soundType: SoundType;
    whenTheAnswerIsSubKey: string;
    soundOptions: { label: string; id: string; divider: boolean }[];
    currentSound: string;
    onSoundItemChosen: (soundType: SoundType, value: string) => void;
}> = (props) => {
    return (
        <ToolSettingsGroup>
            <ToolSetting
                testId={`game-${props.soundType}-sound`}
                l10nKey={
                    "EditTab.Toolbox.DragActivity." +
                    props.whenTheAnswerIsSubKey
                }
            >
                <SoundSelect
                    soundType={props.soundType}
                    options={props.soundOptions}
                    value={props.currentSound}
                    setValue={props.onSoundItemChosen}
                />
            </ToolSetting>
        </ToolSettingsGroup>
    );
};

// The Start tab options of a multiple-choice page: whether the reader chooses one answer or several,
// and whether the choices show a radio button or checkbox.
const MultipleChoiceOptions: React.FunctionComponent<{
    choiceMode: ChoiceMode;
    onChoiceModeChanged: (mode: ChoiceMode) => void;
    showChoiceMarkers: boolean;
    onToggleShowChoiceMarkers: () => void;
}> = (props) => {
    return (
        <ToolSettingsGroup testId="multiple-choice-options">
            <ToolSetting l10nKey="EditTab.Toolbox.GameTool.ChoiceMode">
                <RadioGroup
                    value={props.choiceMode}
                    onChange={(_e, value) =>
                        props.onChoiceModeChanged(value as ChoiceMode)
                    }
                >
                    <MuiRadio
                        value="single"
                        label="One answer"
                        l10nKey="EditTab.Toolbox.GameTool.ChoiceMode.Single"
                    />
                    <MuiRadio
                        value="multiple"
                        label="One or more answers"
                        l10nKey="EditTab.Toolbox.GameTool.ChoiceMode.Multiple"
                    />
                </RadioGroup>
            </ToolSetting>
            <BloomCheckbox
                label="Show radio buttons or checkboxes"
                l10nKey="EditTab.Toolbox.GameTool.ShowChoiceMarkers"
                checked={props.showChoiceMarkers}
                onCheckChanged={() => props.onToggleShowChoiceMarkers()}
            />
        </ToolSettingsGroup>
    );
};

const CorrectWrongControls: React.FunctionComponent<{
    page: HTMLElement;
    soundType: SoundType;
    instructionsL10nKey: string;
    whenTheAnswerIsSubKey: string;
    classToAddToItems: string;
    soundOptions: { label: string; id: string; divider: boolean }[];
    currentSound: string;
    onSoundItemChosen: (soundType: SoundType, value: string) => void;
}> = (props) => {
    return (
        <div>
            <CanvasElementItemRegion theme="blueOnTan" l10nKey="">
                <CanvasElementItemRow>
                    <CanvasElementImageItem
                        makeTarget={false}
                        addClasses={props.classToAddToItems}
                        color={kBloomBlue}
                        strokeColor={kBloomBlue}
                    />
                    <CanvasElementVideoItem
                        addClasses={props.classToAddToItems}
                    />
                </CanvasElementItemRow>
                <CanvasElementItemRow>
                    <CanvasElementGifItem
                        addClasses={props.classToAddToItems}
                    />
                    <CanvasElementRectangleItem
                        addClasses={props.classToAddToItems}
                    />
                </CanvasElementItemRow>
                <CanvasElementItemRow>
                    <GameTextItem addClasses={props.classToAddToItems} />
                </CanvasElementItemRow>
            </CanvasElementItemRegion>
            <ToolSettings>
                <Instructions l10nKey={props.instructionsL10nKey} />
                <SoundControls
                    soundType={props.soundType}
                    whenTheAnswerIsSubKey={props.whenTheAnswerIsSubKey}
                    soundOptions={props.soundOptions}
                    currentSound={props.currentSound}
                    onSoundItemChosen={props.onSoundItemChosen}
                />
                <SelectedGameButtonsSettings
                    key={props.page.id}
                    page={props.page}
                />
            </ToolSettings>
        </div>
    );
};

// Gives the duplicate of a piece the piece's attributes (its draggable id among them) but not its
// position, and frees its text from the book's data.
function copyPieceAttributes(old: HTMLElement, duplicate: HTMLElement) {
    const oldAttributes = old.attributes;
    for (let i = 0; i < oldAttributes.length; i++) {
        const attr = oldAttributes[i];
        if (attr.name !== "style") {
            duplicate.setAttribute(attr.name, attr.value);
        }
    }
    // Duplicate had better not be locked to contain the same text!
    Array.from(duplicate.querySelectorAll("[data-book]")).forEach((e) =>
        e.removeAttribute("data-book"),
    );
}

// Makes another piece like the selected one that belongs to the same target: it keeps the piece's
// draggable id, and no new target is made. This is how an author gives a target that holds several
// pieces (data-target-holds) more pieces of its own, such as the beans of the bowl in a counting
// game, since every piece made otherwise gets a target of its own.
export function makeAnotherPieceForSameTarget(): void {
    const canvasElementManager = getCanvasElementManager();
    const old = canvasElementManager?.getActiveElement();
    if (!old || !isDraggable(old)) {
        return;
    }
    const duplicate = canvasElementManager!.duplicateCanvasElement();
    if (!duplicate) {
        return;
    }
    copyPieceAttributes(old, duplicate);
    const target = getTarget(duplicate);
    if (target) {
        makeRoomForAddedPiece(target, duplicate);
        // Point the arrow to the target at its new size.
        adjustTarget(duplicate, target);
    }
}

// Makes another piece like the selected one, and a target like its target, that share the piece's id.
// bloom-player takes either piece as right in either target, which is how an author makes places whose
// pieces can be swapped, such as the two places for the letter r in "correr".
export function makeInterchangeablePieceAndTarget(): void {
    const canvasElementManager = getCanvasElementManager();
    const old = canvasElementManager?.getActiveElement();
    if (!old || !isDraggable(old)) {
        return;
    }
    const oldTarget = getTarget(old);
    if (!oldTarget) {
        return;
    }
    const duplicate = canvasElementManager!.duplicateCanvasElement();
    if (!duplicate) {
        return;
    }
    copyPieceAttributes(old, duplicate);
    const target = makeTargetForDraggable(duplicate);
    // A target that takes only its own pieces has a twin that does so too.
    const accepts = oldTarget.getAttribute(kTargetAcceptsAttribute);
    if (accepts !== null) {
        target.setAttribute(kTargetAcceptsAttribute, accepts);
    }
}

export const makeDuplicateOfDragBubble = () => {
    const canvasElementManager = getCanvasElementManager();
    const old = canvasElementManager?.getActiveElement();
    const duplicate = canvasElementManager?.duplicateCanvasElement();
    if (!duplicate || !old) {
        // can't be duplicate without an old, but make TS happy
        return;
    }
    copyChoiceToDuplicate(old, duplicate);
    const oldTarget = getTarget(old);
    if (isDraggable(old)) {
        copyPieceAttributes(old, duplicate);
        setGeneratedDraggableId(duplicate);

        if (oldTarget) {
            // Review: can we do anything smart about where to put it?
            // The same offset from duplicate as oldTarget has from old MIGHT be somewhat helpful,
            // though probably not right (e.g., if targets are in a row), and possibly off-the page.
            // We could try to detect that targets are in a row...but they may not be, and where in
            // the row does the new one belong? I think just leaving it in a position we've already
            // tried to make at least safe is the best we can do.
            makeTargetForDraggable(duplicate);
        }
    }
};

// Three kinds of sound we can set with a dropdown.
// Temporarily we also allowed "image", so it was not a boolean
export type SoundType = "correct" | "wrong";

// Function to produce the CSS for an option button.
const optionCss = (turnedOn) => `background-color: ${
    turnedOn ? kBloomBlue : "transparent"
};
padding: 6px;
border-radius: 3px;
height: 30px;
width: 30px;
img {
    height: 100%;
    width: 100%;
}
}`;

export function getActiveGameTab(): number {
    const toolbox = getToolboxBundleExports()?.getTheOneToolbox();
    if (!toolbox) {
        return -1; // some weird state early in initialization
    }
    const gameTool = toolbox.getTheOneGameTool();
    if (gameTool) {
        // always exists, even if we're not in it.
        return gameTool.getActiveTab();
    }
    return -1;
}

// What the controls in the toolbox need in order to draw themselves: which of the Start /
// Correct / Wrong / Play tabs is selected, and a counter that is bumped whenever they should
// redo the setup that depends on the current page.
interface IGamePanelState {
    tab: number;
    pageGeneration: number;
}

// What the user sees in the toolbox when a game page is showing: the Start / Correct /
// Wrong / Play tabs and the controls belonging to the selected one.
//
// GameTool itself is the ITool the toolbox registers, not a React component -- nothing can
// render it -- yet it is what learns that the tab changed or a new page arrived. So it
// doubles as an external store, and these controls subscribe to it.
const GamePanel: React.FunctionComponent<{ tool: GameTool }> = (props) => {
    const panelState = React.useSyncExternalStore(
        props.tool.subscribeToPanelState,
        props.tool.getPanelState,
    );

    return (
        <div>
            <DragActivityControls
                activeTab={panelState.tab}
                pageGeneration={panelState.pageGeneration}
            />
        </div>
    );
};

export class GameTool extends ToolboxToolReactAdaptor {
    public static theOneDragActivityTool: GameTool | undefined;

    public callOnNewPageReady: () => void | undefined;

    public constructor() {
        super();

        GameTool.theOneDragActivityTool = this;
    }

    public setActiveTab(tab: number) {
        this.tab = tab;
        this.notifyPanel();
    }
    // True when the page being edited is a game page that shows the game tabs above it.
    public static areGameTabsActive(): boolean {
        const page = getBloomPageElement();
        return !!page && isCanvasGamePage(page);
    }

    // If we're on a game page, return which tab of the game tool is active (even if the game tool is not running).
    // If we're not on a game page, return -1.
    public getActiveTab(): number {
        if (!GameTool.areGameTabsActive()) {
            return -1;
        }

        return this.tab;
    }

    // This tool opens by itself on a page with a matching data-tool-id attribute.
    public requiresToolId(): boolean {
        return true;
    }

    // Any content page that is not itself some activity can be put in a game of the book, for example to explain it.
    public async canBeOfferedOn(page: HTMLElement): Promise<boolean> {
        if (isPlayedPage(page) || isXMatterPage(page)) return false;
        if (page.hasAttribute(kGameAttribute)) return true;
        return (await loadGamesOfBook()).some((other) => other.game);
    }

    private tab = 0;
    // Incremented whenever we notify the panel; DragActivityControls uses it as an effect
    // dependency so that it redoes its page-dependent setup. (The old imperative version
    // bumped it on every re-render of the tool's own React root, which is exactly when we
    // now notify.)
    private pageGeneration = 1;
    // The immutable snapshot useSyncExternalStore hands to the panel. Replaced, never
    // mutated, so that React can see that something changed.
    private panelState: IGamePanelState = {
        tab: this.tab,
        pageGeneration: this.pageGeneration,
    };
    private panelStateListeners = new Set<() => void>();

    // The two halves of the external store the panel subscribes to. They are
    // arrow-function fields because useSyncExternalStore re-subscribes whenever the
    // functions it is given change identity.
    public subscribeToPanelState = (listener: () => void): (() => void) => {
        this.panelStateListeners.add(listener);
        return () => {
            this.panelStateListeners.delete(listener);
        };
    };
    public getPanelState = (): IGamePanelState => this.panelState;

    // Makes the panel re-render with the tool's current tab, and asks it to redo its
    // page-dependent setup.
    private notifyPanel(): void {
        this.pageGeneration++;
        this.panelState = {
            tab: this.tab,
            pageGeneration: this.pageGeneration,
        };
        this.panelStateListeners.forEach((listener) => listener());
    }

    public renderPanel(): JSX.Element {
        return <GamePanel tool={this} />;
    }

    public id(): string {
        return kGameToolId;
    }

    private lastPageId = "";

    public newPageReady() {
        const page = getBloomPageElement();

        const pageFrameExports = getEditablePageBundleExports();
        if (!getCanvasElementManager() || !page || !pageFrameExports) {
            // probably the toolbox just finished loading before the page.
            // No clean way to fix this
            window.setTimeout(() => this.newPageReady(), 100);
            return;
        }
        randomlyAssignTargetsIfNeeded(page);
        adjustDraggablesForLanguage(page);

        const pageId = page.getAttribute("id") ?? "";
        if (pageId === this.lastPageId) {
            // reinitialize for the current tab, so that the tab control and this tool agree on it.
            // (If the page is already in play mode, this leaves it be: see preparePageForPlay.)
            const currentTab = getActiveDragActivityTab();
            getToolboxBundleExports()?.setActiveDragActivityTab(currentTab);
        } else {
            this.lastPageId = pageId;
            // useful during development, MAY not need in production.
            const canvasElementManager = getCanvasElementManager();
            if (!canvasElementManager) {
                window.setTimeout(() => this.newPageReady(), 100);
                return;
            }
            canvasElementManager.removeDetachedTargets();
            canvasElementManager.adjustCanvasElementOrdering();

            // Force things to Start tab as we change page.
            // If we decide not to do this, we should probably at least find a way to do it
            // when it's a brand newly-created page.
            getToolboxBundleExports()?.setActiveDragActivityTab(0);
        }
    }

    // No removeToolMarkup override. The only thing on a game page that changes the DOM in a way a
    // save must undo is Play mode, and that is controlled by the game tabs, not this tool: Play
    // works whatever tool is open, so every save cleans it off its copy of the page through
    // gamePlayMode.ts, whether or not this tool is open.
}
export function playSound(
    newSoundId: string,
    page: HTMLElement,
    soundType?: SoundType,
) {
    // encodeURIComponent because newSoundId is a plain file name, not a URL: the sound
    // attributes deliberately store the unencoded name (see the encoding conventions note on
    // UrlPathString.cs), so anything in it that means something in a URL has to be escaped
    // here, when we build one. Without this, a sound genuinely called "beep%41.mp3" is asked
    // for as "beepA.mp3", and one called "bird#1.mp3" as "bird", and neither plays. Safe to
    // encode the whole thing because this is a bare file name -- no '/' of its own to
    // preserve. (BL-16669, BL-16177)
    let url = "audio/" + encodeURIComponent(newSoundId);
    if (newSoundId === "default") {
        if (soundType === undefined) {
            throw new Error(
                "If newSoundId is 'default', soundType must be provided.",
            );
        }
        url =
            soundType === "correct"
                ? defaultCorrectSoundUrl
                : defaultWrongSoundUrl;
    }
    const audio = new Audio(url);
    audio.style.visibility = "hidden";
    audio.classList.add("bloom-ui"); // so it won't be saved, even if we fail to remove it otherwise

    // To my surprise, in BP storybook it works without adding the audio to any document.
    // But in Bloom proper, it does not. I think it is because this code is part of the toolbox,
    // so the audio element doesn't have the right context to interpret the relative URL.
    page.append(audio);
    // It feels cleaner if we remove it when done. This could fail, e.g., if the user
    // switches tabs or pages before we get done playing. Removing it immediately
    // prevents the sound being played. It's not a big deal if it doesn't get removed.
    audio.onended = () => {
        page.removeChild(audio);
    };
    audio.play();
}

//Slider: function designTimeClickOnSlider(this: HTMLElement, ev: MouseEvent) {
//     if (draggingSlider) {
//         return;
//     }
//     const target = ev.target as HTMLElement;
//     // If they click on the wrong one in play mode, don't select it.
//     if (target.closest(".drag-activity-play")) {
//         return;
//     }
//     const src = target.getAttribute("src");
//     const id = target.getAttribute("data-img");
//     if (!id) {
//         return;
//     }
//     const possibleBubbles = Array.from(
//         target.ownerDocument.querySelectorAll("[data-img-txt='" + id + "']")
//     );
//     // usually there will only be one possibleBubble, but all the 'wrong' ones have the same data-img-txt.
//     const bubbleToSelect = possibleBubbles.find(
//         b => b.getElementsByTagName("img")[0].getAttribute("src") === src
//     );
//     if (bubbleToSelect) {
//         theOneCanvasElementManager?.setActiveElement(
//             bubbleToSelect as HTMLElement
//         );
//     }
// }

// After careful thought, I think the right source of truth for which tab is active is a variable on the
// top level window object.
// For a long time it was an attribute of the parent element of the bloom-page. This makes it difficult to
// stay on the same tab when reloading the current page (typically after a Save), since the whole document
// is reloaded.
// I don't want it anywhere in the toolbox, because it is applicable even when the Game tool is not running.
// In addition to the reason above for not wanting it anywhere in the page iframe,
// I don't want it part of the page, because then I have to take steps to prevent persisting it.
// I don't want it in the element we add to hold the tab control, because it's possible for the page
// to exist before that gets created, and then we have another complication for the toolbox to worry about
// when trying to get it.
// With this new strategy, I think it would be possible to stay on the same tab while changing pages.
// I'm not sure this is desirable. Currently newPageReady() explicitly resets to the Start tab
// if it is loading a different page.
export function getActiveDragActivityTab(): number {
    return window.top!["dragActivityPage"] ?? 0;
}

function removeBloomSelectedFromTargets(page: HTMLElement): void {
    page.querySelectorAll("[data-target-of] .bloom-selected").forEach((el) => {
        el.classList.remove("bloom-selected");
    });
}

function scheduleRemoveBloomSelectedFromTargets(page: HTMLElement): void {
    // Some drag-activity runtime operations can copy content asynchronously after
    // tab setup, so run cleanup again on the next tick.
    setTimeout(() => removeBloomSelectedFromTargets(page), 0);
}

// The top-level function to get everything into the right state for the specified tab
// (Start, Correct, Wrong, Play).
// Note: the games code is currently pulled into the page bundle, but this function
// MUST be called using the toolbox bundle copy, because it adds and removes event
// handlers, and if we mix bundles, removing the handlers will fail since a different
// copy of the function is being 'removed'. Safest to always use
// getToolboxBundleExports()?.setActiveDragActivityTab(), which works in any bundle.
// Even in this file, a calling function could be running in the page bundle.
export function setActiveDragActivityTab(tab: number) {
    const page = getBloomPageElement();
    const pageFrameExports = getEditablePageBundleExports();
    if (!page || !pageFrameExports) {
        // just loading page??
        setTimeout(() => {
            console.log(
                "had to postpone setting tab to ",
                tab,
                " because page not ready yet.",
            );
            setActiveDragActivityTab(tab);
        }, 100);
        return;
    }
    const parent = page.parentElement;
    if (!parent) {
        console.error("No parent for page");
        return;
    }
    const activityType = page.getAttribute("data-activity") ?? "";
    const isCanvasGame = isCanvasGameActivityType(activityType);
    // The older games (not canvas games) can still pass through this API during page setup. Force
    // Start mode there so the positioning logic for Correct/Wrong/Play cannot mutate their canvas
    // elements.
    let effectiveTab = isCanvasGame ? tab : startTabIndex;
    // Play is not available while image descriptions are showing (see the note above isGamePageInPlay); this
    // catches a page load that would restore it.
    if (
        effectiveTab === playTabIndex &&
        areImageDescriptionsShowing(page.ownerDocument.body)
    ) {
        effectiveTab = startTabIndex;
    }
    window.top!["dragActivityPage"] = effectiveTab;
    // Play is for seeing how the game behaves when published, not for editing it.
    // (Off-screen, e.g. process-book, there is no workspace.)
    tryGetWorkspaceBundleExports()?.setEditingDisabled(
        effectiveTab === playTabIndex,
    );

    if (effectiveTab !== playTabIndex) {
        // Before updateTabClass, because this takes away the classes of a game's result screens, which
        // are also the classes of the Correct and Wrong tabs.
        takePageOutOfPlayMode(page);
    }
    if (isCanvasGame && tryGetWorkspaceBundleExports()) {
        postString(
            `editView/gameMode?pageId=${page.id}`,
            gameTabNames[effectiveTab],
        );
    }

    updateTabClass(effectiveTab);
    tryGetWorkspaceBundleExports()?.updateAbovePageControls({
        activeGameTab: effectiveTab,
    });
    // Update the toolbox.
    /// Review: might it not exist yet? Do we need a timeout if so?
    // I think we're OK, if for no other reason, because both the dragActivityTool code and the
    // code here agree that we start in the Start tab after switching pages.
    const toolbox = getToolboxBundleExports()?.getTheOneToolbox();
    toolbox?.getTheOneGameTool()?.setActiveTab(effectiveTab);

    //Slider: const wrapper = page.getElementsByClassName(
    //     "bloom-activity-slider"
    // )[0] as HTMLElement;

    const canvasElementManager = getCanvasElementManager();
    if (effectiveTab === playTabIndex) {
        canvasElementManager!.suspendCanvasElementEditing("forGamePlayMode");
        // Enhance: perhaps the next/prev page buttons could do something even here?
        // If so, would we want them to work only in TryIt mode, or always?
        if (
            preparePageForPlay(page, () =>
                setActiveDragActivityTab(startTabIndex),
            )
        ) {
            setUpPlayOnPreparedPage(page);
        }
        //Slider: wrapper?.removeEventListener("click", designTimeClickOnSlider);
    } else {
        canvasElementManager?.endGamePlayModeSuspension();
        canvasElementManager?.checkActiveElementIsVisible();
        //Slider: wrapper?.addEventListener("click", designTimeClickOnSlider);
    }
    if (
        isCanvasGame &&
        (effectiveTab === correctTabIndex || effectiveTab === wrongTabIndex)
    ) {
        // We can't currently do this for hidden canvas elements, and selecting one of these tabs
        // may cause some previously hidden canvas elements to become visible.
        canvasElementManager?.ensureCanvasElementsIntersectParent(page);
    }
    if (effectiveTab === startTabIndex) {
        enableDraggingTargets(page);
        pageFrameExports.showGamePromptDialog(true);
    } else {
        disableDraggingTargets(page);
        hideGamePromptDialog(page);
    }
    if (
        effectiveTab === startTabIndex &&
        activityType === kMultipleChoiceActivity
    ) {
        startChoiceMarkerClicks(page);
    } else {
        stopChoiceMarkerClicks(page);
    }

    // Defensive cleanup: copies of draggables in targets should never carry video
    // selection state, even if copied by external runtime code paths.
    removeBloomSelectedFromTargets(page);
    scheduleRemoveBloomSelectedFromTargets(page);
}

// A game's Play tab and image descriptions (shown by the Image Description tool, or by the Talking
// Book tool when asked) don't go together. Nobody who needs image descriptions is likely to play a
// dragging game, and both take over the page's canvas elements, so we don't let them overlap: Play
// is disabled while they show, and they never show during Play. Like setActiveDragActivityTab, both
// of these must be called through getToolboxBundleExports().

// True while the page being edited is a game page in Play, when image descriptions must not show.
// (In Play the whole toolbox, its show/hide toggle included, is disabled, so no tool should ask
// for them then; showImageDescriptions checks this so that they still can't.)
export function isGamePageInPlay(): boolean {
    const page = getBloomPageElement();
    return (
        !!page &&
        isPageBloomGame(page) &&
        getActiveDragActivityTab() === playTabIndex
    );
}

// The rest of starting play on a page that preparePageForPlay() has just put into play mode. Like
// that, it must happen only once per time the page enters Play, or the opening audio plays again and
// each image link gets a second click handler.
function setUpPlayOnPreparedPage(page: HTMLElement): void {
    playInitialElements(page, true);

    // Follow image hyperlinks to external sites.
    // Bloom player has its own image hyperlink handling and follows both links to external sites and links to other
    // pages and books, which we can't do here in the Edit tab.
    const imagesWithLinks = Array.from(
        page.querySelectorAll("[data-href]"),
    ).filter((elt: HTMLElement) => {
        return (
            elt.classList.contains("bloom-imageContainer") &&
            !elt.closest(kDraggableIdAttribute)
        );
    });
    imagesWithLinks.forEach((elt: HTMLElement) => {
        elt.addEventListener("click", (e: MouseEvent) => {
            const linkElement = (e.target as HTMLElement).closest(
                "[href], [data-href]",
            ) as HTMLElement;
            if (!linkElement) return;

            const href: string | undefined =
                (linkElement.getAttribute("href") ||
                    linkElement.getAttribute("data-href")) ??
                undefined;
            if (!href) return;
            if (href.startsWith("http://") || href.startsWith("https://")) {
                // This is a generic external link. We open it in a new window or tab.
                // (The host possibly could intercept this and open a browser to handle it.)
                e.preventDefault();
                e.stopPropagation();
                postString("link", href);
                return;
            }
        });
    });
}

// Replace the origami control with the Game tab control if the page is a game.
export function setupDragActivityTabControl() {
    const page = getBloomPageElement();
    if (!page) {
        return;
    }

    if (!isPageBloomGame(page)) {
        return;
    }
    getToolboxBundleExports()?.setActiveDragActivityTab(
        getActiveDragActivityTab(),
    );
}

export const makeTargetForDraggable = (
    canvasElement: HTMLElement,
): HTMLElement => {
    const id = canvasElement.getAttribute(kDraggableIdAttribute);
    if (!id) {
        throw new Error("Bubble does not have a data-draggable-id attribute");
    }
    // don't simplify to 'document.createElement'; may be in a different iframe
    const target = canvasElement.ownerDocument.createElement("div");
    target.setAttribute("data-target-of", id);
    const left = pxToNumber(canvasElement.style.left);
    const top = pxToNumber(canvasElement.style.top);
    const width = pxToNumber(canvasElement.style.width);
    const height = pxToNumber(canvasElement.style.height);
    let newLeft = left + 20;
    let newTop = top + height + 30;
    if (newTop + height > canvasElement.parentElement!.clientHeight) {
        newTop = Math.max(0, top - height - 30);
    }
    if (newLeft + width > canvasElement.parentElement!.clientWidth) {
        newLeft = Math.max(0, left - width - 30);
    }
    const { x: snapX, y: snapY } = snapProvider.getPosition(
        undefined,
        newLeft,
        newTop,
    );
    // Review: can we do any more to make sure it's visible and not overlapping canvas element?
    // Should we try to avoid overlapping other canvas elements and/or targets?
    target.style.left = `${snapX}px`;
    target.style.top = `${snapY}px`;
    target.style.width = `${width}px`;
    target.style.height = `${height}px`;
    // This allows it to get focus, which allows it to get the shadow effect we want when
    // clicked. But is that really right? We can't actually type there.
    target.setAttribute("tabindex", "0");
    canvasElement.parentElement!.appendChild(target);
    enableDraggingTargets(target);
    adjustTarget(canvasElement, target);
    return target;
};

function randomlyAssignTargetsIfNeeded(page): void {
    if (page.classList.contains("draggables-need-shuffling")) {
        const draggables = getAllDraggables(page) as HTMLElement[];
        const origDraggableIdOrder = draggables.map((d) =>
            d.getAttribute(kDraggableIdAttribute),
        );

        const targets = Array.from(
            page.querySelectorAll("[data-target-of]"),
        ) as HTMLElement[];

        // If there are the same number of draggables and targets, we don't ever want the situation where the draggables
        // are already completely in the right order. But if there is a different number of targets, usually three
        // draggables and one target, an occasional null shuffle is good because we want all of the draggables to be selected
        // with similar frequency
        const requireShuffleDifference = draggables.length === targets.length;

        // If we get null shuffles, we will try again a few times
        for (let i = 0; i < 5; i++) {
            shuffle(
                draggables,
                (_a, _b) => false,
                // This uses fischer-yates shuffle. If we let it check for differences, it will ensure that no draggable
                // ends up in the same place, which we don't want because with only 3 draggables this would mean very few
                // possible arrangements.
            );
            const newDraggableIdOrder = draggables.map((d) =>
                d.getAttribute(kDraggableIdAttribute),
            );
            if (
                !newDraggableIdOrder.every(
                    (value, index) => value === origDraggableIdOrder[index],
                ) ||
                !requireShuffleDifference
            ) {
                break;
            }
        }

        for (let i = 0; i < targets.length; i++) {
            const target = targets[i];
            target.setAttribute(
                "data-target-of",
                draggables[i].getAttribute(kDraggableIdAttribute) ?? "",
            );
        }

        page.classList.remove("draggables-need-shuffling");
    }
}
