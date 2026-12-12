import { postString } from "../../../utils/bloomApi";
import { getEditablePageBundleExports } from "../../js/workspaceFrames";
import { getCanvasElementManager } from "../canvas/canvasElementPageBridge";
import { pxToNumber } from "../canvas/canvasElementCssUtils";
import { kCanvasElementSelector } from "../canvas/canvasElementConstants";

// The right-answer animations that Bloom ships, each with the sound that goes with it. The Game
// tool's Correct tab offers these; choosing one puts its GIF in the page's right-answer GIF and
// makes the page play its sound when the answer is right.
export interface IRightAnswerAnimation {
    // The GIF's file name in the Games template folder.
    gifFileName: string;
    // The value for the page's data-correct-sound: a file in src/BloomBrowserUI/sounds.
    soundId: string;
    l10nKey: string;
    englishLabel: string;
}

export const kRightAnswerAnimations: IRightAnswerAnimation[] = [
    {
        gifFileName: "smiling-flowers.gif",
        // The sound that every page of the Games template pairs with these flowers.
        soundId: "correct_tada-fanfare-a_pixabay.webm",
        l10nKey: "EditTab.Toolbox.DragActivity.Animation.SmilingFlowers",
        englishLabel: "Flowers",
    },
    {
        gifFileName: "alien-sparklers.gif",
        soundId: "correct_alienSparklers.mp3",
        l10nKey: "EditTab.Toolbox.DragActivity.Animation.Alien",
        englishLabel: "Alien",
    },
];

// The URL the toolbox can show a stock animation from.
export function getRightAnswerAnimationUrl(
    animation: IRightAnswerAnimation,
): string {
    return (
        "/bloom/templates/template%20books/Games/" +
        encodeURIComponent(animation.gifFileName)
    );
}

const kRightAnswerGifImgSelector =
    ".bloom-canvas-element.bloom-gif.drag-item-correct .bloom-imageContainer img";

// The img of the GIF that the page shows when the answer is right (the first, if there are
// several), or undefined if it has none.
export function getRightAnswerGifImg(
    page: HTMLElement,
): HTMLImageElement | undefined {
    return (
        page.querySelector<HTMLImageElement>(kRightAnswerGifImgSelector) ??
        undefined
    );
}

// Which of the stock animations the page's right-answer GIF shows, if any.
export function getCurrentRightAnswerAnimation(
    page: HTMLElement,
): IRightAnswerAnimation | undefined {
    const src = getRightAnswerGifImg(page)?.getAttribute("src");
    if (!src) {
        return undefined;
    }
    // The src is URL-encoded, and may have a query (such as the transparency parameter).
    const fileName = decodeURIComponent(src.split("?")[0].split("/").pop()!);
    // When the book already had a different file under the stock name, Bloom gave its copy a
    // number (alien-sparklers1.gif; see ImageApi.AddGamesTemplateGifToBookFolder).
    const stockName = fileName.replace(/\d+(\.gif)$/i, "$1");
    return kRightAnswerAnimations.find((a) => a.gifFileName === stockName);
}

// Make the page show `animation` when the answer is right, and play its sound.
// If the page has a right-answer GIF, its picture changes, and the new one is as big as the old
// one's longer side; otherwise a new right-answer GIF goes in the middle of the page.
// setCorrectSound is the Game tool's way of setting the right-answer sound, which also copies the
// sound into the book and plays it.
export async function applyRightAnswerAnimation(
    page: HTMLElement,
    animation: IRightAnswerAnimation,
    setCorrectSound: (soundId: string) => void,
): Promise<void> {
    const pageExports = getEditablePageBundleExports()!;
    const delayId = "applyRightAnswerAnimation";
    pageExports.addRequestPageContentDelay(delayId);
    try {
        const response = await postString(
            "image/addGamesTemplateGif",
            animation.gifFileName,
        );
        const imageInfo = response!.data as {
            src: string;
            copyright: string;
            creator: string;
            license: string;
        };
        let img = getRightAnswerGifImg(page);
        if (img) {
            makeSquareAroundCenter(
                img.closest<HTMLElement>(kCanvasElementSelector)!,
            );
        } else {
            img = addRightAnswerGif(page);
        }
        // "true" only so that Undo of the page's other pictures stays: "false" clears it all.
        pageExports.changeImageByElement(img, {
            ...imageInfo,
            undoable: "true",
        });
        // Image Undo would put back the old picture but not its sound, so Undo must not reach
        // this GIF's changes. (Choosing the other animation puts back both.)
        pageExports.forgetAllImageOperationUndoFor(
            img.closest<HTMLElement>(kCanvasElementSelector)!,
        );
        setCorrectSound(animation.soundId);
    } finally {
        pageExports.removeRequestPageContentDelay(delayId);
    }
}

// Bloom fits a new picture inside the box of the old one, keeping its center
// (CanvasElementManager.adjustContainerAspectRatio). Switching between a tall animation and a wide
// one would then shrink it every time, so first make the box a square as big as its longer side,
// with the same center.
// Exported for testing.
export function makeSquareAroundCenter(canvasElement: HTMLElement): void {
    const style = canvasElement.style;
    const width = pxToNumber(style.width);
    const height = pxToNumber(style.height);
    const side = Math.max(width, height);
    style.left = `${pxToNumber(style.left) - (side - width) / 2}px`;
    style.top = `${pxToNumber(style.top) - (side - height) / 2}px`;
    style.width = `${side}px`;
    style.height = `${side}px`;
}

// Add a right-answer GIF, square and half as big as the page's canvas's shorter side, in the
// middle of the canvas, and return its img. (The picture that goes in it then sets its shape.)
function addRightAnswerGif(page: HTMLElement): HTMLImageElement {
    const bloomCanvas = page.querySelector<HTMLElement>(".bloom-canvas")!;
    const side =
        Math.min(bloomCanvas.offsetWidth, bloomCanvas.offsetHeight) / 2;
    const canvasElement =
        getCanvasElementManager()!.addPictureCanvasElementToCanvas(
            bloomCanvas,
            (bloomCanvas.offsetWidth - side) / 2,
            (bloomCanvas.offsetHeight - side) / 2,
            { width: side, height: side },
        );
    canvasElement.classList.add("bloom-gif", "drag-item-correct");
    return canvasElement.querySelector<HTMLImageElement>(
        ".bloom-imageContainer img",
    )!;
}
