import {
    findNextVideoContainer,
    findPreviousVideoContainer,
} from "../../js/bloomVideo";
import {
    getImageFromContainer,
    isPlaceHolderImage,
    kImageContainerClass,
} from "../../js/bloomImages";
import {
    getGameType,
    GameType,
    isCanvasGameActivityType,
    isDragActivityType,
    kMultipleChoiceActivity,
} from "../games/GameInfo";
import {
    isCorrectGameChoice,
    isGameChoice,
} from "../games/multipleChoiceAuthoring";
import StyleEditor from "../../StyleEditor/StyleEditor";
import { kDraggableIdAttribute } from "./canvasElementDraggables";
import {
    isNeededByGameScript,
    isScriptedGamePage,
} from "../games/scriptedGames";
import { getTarget } from "bloom-player";
import {
    kBackgroundImageClass,
    kBloomButtonClass,
} from "./canvasElementConstants";
import { getCanvasElementManager } from "./canvasElementPageBridge";
import { inferCanvasElementType } from "./canvasElementTypeInference";
import { canvasElementControlRegistry } from "./canvasElementControlRegistry";
import { CanvasElementType } from "./canvasElementTypes";
import { IControlContext } from "./canvasControlTypes";
import { isAiEditableImageSrc } from "../../aiImageEditor/aiImageEditorImageFormats";
import {
    canBringCanvasElementForward,
    canSendCanvasElementBackward,
} from "../../js/canvasElementManager/CanvasElementZOrder";
import { imageContentIsTransformed } from "../../js/imageContentTransform";
import { getCanvasElementRotation } from "../../js/canvasElementManager/canvasElementRotation";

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

// Builds the registry evaluation context used to resolve which canvas controls
// should be shown/enabled for the currently selected canvas element.
export const buildCanvasElementControlRegistryContext = (
    canvasElement: HTMLElement,
): IControlContext => {
    const closestPage = canvasElement.closest(".bloom-page");
    const page = closestPage instanceof HTMLElement ? closestPage : null;

    const inferredCanvasElementType = inferCanvasElementType(canvasElement);
    const isKnownType =
        !!inferredCanvasElementType &&
        inferredCanvasElementType in canvasElementControlRegistry;

    // Fail soft for unknown/undefined inferred types. We need this because
    // type is inferred from DOM (not persisted), and mixed-version content can
    // legitimately produce shapes this build doesn't recognize yet.
    if (!inferredCanvasElementType) {
        const canvasElementId = canvasElement.getAttribute("id");
        const canvasElementClasses = canvasElement.getAttribute("class");
        console.warn(
            `inferCanvasElementType() returned undefined for a selected canvas element${canvasElementId ? ` id='${canvasElementId}'` : ""}${canvasElementClasses ? ` (class='${canvasElementClasses}')` : ""}. Falling back to 'none'.`,
        );
    } else if (!isKnownType) {
        console.warn(
            `Canvas element type '${inferredCanvasElementType}' is not registered in canvasElementControlRegistry. Falling back to 'none'.`,
        );
    }

    // "none" intentionally degrades to safest controls rather than throwing.
    const elementType: CanvasElementType = isKnownType
        ? inferredCanvasElementType
        : "none";

    const imgContainer = canvasElement.getElementsByClassName(
        kImageContainerClass,
    )[0] as HTMLElement | undefined;

    const legacyImageContainer = canvasElement;
    const img =
        (imgContainer && getImageFromContainer(imgContainer)) ||
        getImageFromContainer(legacyImageContainer);
    const imageContainerForCommands =
        imgContainer ?? (img ? legacyImageContainer : undefined);

    const videoContainer = canvasElement.getElementsByClassName(
        "bloom-videoContainer",
    )[0] as HTMLElement | undefined;

    const hasImage = !!img;
    const hasVideo = !!videoContainer;
    const hasEditableText =
        canvasElement.getElementsByClassName("bloom-editable").length > 0;
    const hasDerivedText =
        canvasElement.hasAttribute("data-derived") ||
        canvasElement.querySelector("[data-derived]") !== null;
    const hasText = hasEditableText || hasDerivedText;
    let canHaveChildBubbles = hasText;
    if (hasText) {
        const dataBubble = canvasElement.getAttribute("data-bubble");
        if (dataBubble) {
            if (
                dataBubble.includes("`style`:`caption`") ||
                dataBubble.includes("`style`:`none`")
            ) {
                canHaveChildBubbles = false;
            }
        }
    }
    const hasFormatTarget =
        canvasElement.getElementsByClassName(
            "bloom-editable bloom-visibility-code-on",
        ).length > 0 ||
        Array.from(canvasElement.querySelectorAll("[class]")).some(
            (candidate) =>
                StyleEditor.shouldAllowNonEditableStyleDialogTarget(
                    candidate as HTMLElement,
                ),
        );
    const isRectangle =
        canvasElement.getElementsByClassName("bloom-rectangle").length > 0;
    const rectangle = canvasElement.getElementsByClassName(
        "bloom-rectangle",
    )[0] as HTMLElement | undefined;
    const isBackgroundImage = canvasElement.classList.contains(
        kBackgroundImageClass,
    );
    const isSpecialGameElement = canvasElement.classList.contains(
        "drag-item-order-sentence",
    );
    const isButton = canvasElement.classList.contains(kBloomButtonClass);

    const dataSound = canvasElement.getAttribute("data-sound") ?? "none";
    const hasCurrentImageSound = dataSound !== "none";

    const activityType = page?.getAttribute("data-activity") ?? "";
    // The commands that change the rules of Bloom's own games mean nothing to a scripted game.
    const isScripted = isScriptedGamePage(page);
    const isInDraggableGame = isDragActivityType(activityType) && !isScripted;
    const isInCanvasGame = isCanvasGameActivityType(activityType);

    // On a multiple-choice page, any item the Game tool's palette adds may be an answer choice: a
    // text, picture, GIF (an "image" here), video or rectangle. The exceptions are the background
    // image and the items that show only on the Correct or Wrong screen.
    const canBeGameChoice =
        activityType === kMultipleChoiceActivity &&
        !isScripted &&
        (elementType === "speech" ||
            elementType === "caption" ||
            elementType === "image" ||
            elementType === "video" ||
            elementType === "rectangle") &&
        !isBackgroundImage &&
        !canvasElement.classList.contains("drag-item-wrong") &&
        !canvasElement.classList.contains("drag-item-correct");

    const currentDraggableId = canvasElement.getAttribute(
        kDraggableIdAttribute,
    );
    const hasDraggableId = !!currentDraggableId;

    // Draggability is intentionally constrained for several element kinds and
    // game states so we don't offer controls that would create invalid or
    // unsupported game behavior.
    const canToggleDraggability =
        page !== null &&
        isInDraggableGame &&
        getGameType(activityType, page) !== GameType.DragSortSentence &&
        !canvasElement.classList.contains("drag-item-wrong") &&
        !canvasElement.classList.contains("drag-item-correct") &&
        !canvasElement.classList.contains("bloom-gif") &&
        !canvasElement.querySelector(".bloom-rectangle") &&
        !isSpecialGameElement &&
        !isBackgroundImage &&
        !canvasElement.querySelector(`[data-icon-type=\"audio\"]`);

    return {
        canvasElement,
        page,
        elementType,
        hasImage,
        hasRealImage: hasRealImage(img ?? undefined),
        isPlaceholderImage:
            hasImage && isPlaceHolderImage(img?.getAttribute("src")),
        hasVideo,
        hasPreviousVideoContainer: videoContainer
            ? !!findPreviousVideoContainer(videoContainer)
            : false,
        hasNextVideoContainer: videoContainer
            ? !!findNextVideoContainer(videoContainer)
            : false,
        hasText,
        hasFormatTarget,
        isRectangle,
        rectangleHasBackground:
            rectangle?.classList.contains("bloom-theme-background") ?? false,
        isCropped: !!img?.style?.width,
        isImageContentTransformed: img ? imageContentIsTransformed(img) : false,
        isBoxRotated: getCanvasElementRotation(canvasElement) !== 0,
        isNavigationButton: elementType.startsWith("navigation-"),
        isButton,
        isBackgroundImage,
        isSpecialGameElement,
        isNeededByGameScript: isNeededByGameScript(canvasElement),
        canBringForward: canBringCanvasElementForward(canvasElement),
        canSendBackward: canSendCanvasElementBackward(canvasElement),
        canModifyImage:
            !!imageContainerForCommands &&
            !imageContainerForCommands.classList.contains(
                "bloom-unmodifiable-image",
            ) &&
            !!img,
        canExpandBackgroundImage:
            getCanvasElementManager()?.canExpandToFillSpace() ?? false,
        missingMetadata:
            hasImage &&
            !isPlaceHolderImage(img?.getAttribute("src")) &&
            !!img &&
            !img.getAttribute("data-copyright"),
        isInDraggableGame,
        isInCanvasGame,
        // What the player moves is not an answer.
        canBeGameChoice: canBeGameChoice && !hasDraggableId,
        canLetPlayerMove:
            canBeGameChoice &&
            !isRectangle &&
            !canvasElement.classList.contains("bloom-gif"),
        isGameChoice: isGameChoice(canvasElement),
        isCorrectGameChoice: isCorrectGameChoice(canvasElement),
        // A click sound ("play when touched") is offered for any image, on any page, not
        // just inside a draggable game: attaching a sound to a picture is ordinary book
        // making, and the game-only gate was an unintended casualty of the move to this
        // declarative registry -- it left no way at all to set one on a normal page
        // (BL-16669 testing).
        // Text is deliberately NOT broadened. There has never been a click sound for text;
        // the text form of this menu item just points at the Talking Book tool, so it stays
        // where it was.
        canChooseAudioForElement:
            elementType === "sound" || hasImage || (isInCanvasGame && hasText),
        hasCurrentImageSound,
        currentImageSoundLabel: hasCurrentImageSound
            ? dataSound.replace(/\.mp3$/, "")
            : undefined,
        canToggleDraggability,
        hasDraggableId,
        hasDraggableTarget:
            !!currentDraggableId && !!page && !!getTarget(canvasElement),
        canHaveChildBubbles,
        textHasAudio: false,
        hasClipboardText: false,
        isCustomPage: page?.classList.contains("bloom-customLayout") ?? false,
        languageNameValues: {
            language1Name: "",
            language1Tag: "",
            language2Name: "",
            language2Tag: "",
        },
        // Default off; CanvasElementContextControls overlays the real feature
        // status (which is async) when it assembles the context.
        aiImageEditingAvailable: false,
        imageIsAiEditableFormat: isAiEditableImageSrc(img?.getAttribute("src")),
        // Default off, for the same reason as aiImageEditingAvailable above:
        // CanvasElementContextControls overlays the real (async) feature status when
        // it assembles the context.
        tablesMayBeRestructured: false,
    };
};
