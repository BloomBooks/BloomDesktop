import { postString } from "../../../utils/bloomApi";
import { getEditablePageBundleExports } from "../../js/workspaceFrames";
import { getCanvasElementManager } from "../canvas/canvasElementPageBridge";
import { pxToNumber } from "../canvas/canvasElementCssUtils";
import { kCanvasElementSelector } from "../canvas/canvasElementConstants";
import type { SoundType } from "./GameTool";

// The answer animations that Bloom ships, each with the sound that goes with it. The Game tool's
// Correct tab offers the "correct" ones and its Wrong tab the "wrong" ones; choosing one puts its
// GIF in the page's GIF for that answer and makes the page play its sound for that answer.
export interface IAnswerAnimation {
    // Which answer it is shown for.
    kind: SoundType;
    // The GIF's file name in the Games template folder.
    gifFileName: string;
    // The value for the page's data-correct-sound or data-wrong-sound: a file in
    // src/BloomBrowserUI/sounds.
    soundId: string;
    // The sound is a stand-in until John picks this animation's sound (BL-17468).
    placeholderSound?: true;
    // The sound is one the sound menus have always offered, so an author may have chosen it for a
    // picture of their own. Every other animation's sound belongs to that animation alone.
    soundAlsoOfferedInMenus?: true;
    l10nKey: string;
    englishLabel: string;
}

const kLabelKeyPrefix = "EditTab.Toolbox.DragActivity.Animation.";

export const kAnswerAnimations: IAnswerAnimation[] = [
    {
        kind: "correct",
        gifFileName: "smiling-flowers.gif",
        // The sound that every page of the Games template pairs with these flowers.
        soundId: "correct_tada-fanfare-a_pixabay.webm",
        soundAlsoOfferedInMenus: true,
        l10nKey: kLabelKeyPrefix + "SmilingFlowers",
        englishLabel: "Flowers",
    },
    {
        kind: "correct",
        gifFileName: "alien-sparklers.gif",
        soundId: "correct_alienSparklers.mp3",
        l10nKey: kLabelKeyPrefix + "Alien",
        englishLabel: "Alien",
    },
    {
        kind: "correct",
        gifFileName: "bird-hatches.gif",
        soundId: "correct_birdHatches.mp3",
        l10nKey: kLabelKeyPrefix + "Bird",
        englishLabel: "Bird",
    },
    {
        kind: "correct",
        gifFileName: "fireflies-high-five.gif",
        soundId: "correct_firefliesHighFive.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Fireflies",
        englishLabel: "Fireflies",
    },
    {
        kind: "correct",
        gifFileName: "frog-catches-fly.gif",
        soundId: "correct_frogCatchesFly.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Frog",
        englishLabel: "Frog",
    },
    {
        kind: "correct",
        gifFileName: "hedgehog-roll.gif",
        soundId: "correct_hedgehogRoll.mp3",
        l10nKey: kLabelKeyPrefix + "Hedgehog",
        englishLabel: "Hedgehog",
    },
    {
        kind: "correct",
        gifFileName: "ladybug-confetti.gif",
        soundId: "correct_ladybugConfetti.mp3",
        l10nKey: kLabelKeyPrefix + "Ladybug",
        englishLabel: "Ladybug",
    },
    {
        kind: "correct",
        gifFileName: "monster-bounce-stars.gif",
        soundId: "correct_monsterBounceStars.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Monster",
        englishLabel: "Monster",
    },
    {
        kind: "correct",
        gifFileName: "snail-party-hat.gif",
        soundId: "correct_snailPartyHat.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Snail",
        englishLabel: "Snail",
    },
    {
        kind: "correct",
        gifFileName: "sunflower-grin.gif",
        soundId: "correct_sunflowerGrin.mp3",
        l10nKey: kLabelKeyPrefix + "Sunflower",
        englishLabel: "Sunflower",
    },
    {
        kind: "wrong",
        gifFileName: "sad-face.gif",
        // The sound that every page of the Games template pairs with this face.
        soundId: "wrong_twoDownElectronic2_pixabay.webm",
        soundAlsoOfferedInMenus: true,
        l10nKey: kLabelKeyPrefix + "SadFace",
        englishLabel: "Sad Face",
    },
    {
        kind: "wrong",
        gifFileName: "alien-eye-spins.gif",
        soundId: "wrong_alienEyeSpins.mp3",
        l10nKey: kLabelKeyPrefix + "Alien",
        englishLabel: "Alien",
    },
    {
        kind: "wrong",
        gifFileName: "bee-bumps-window.gif",
        soundId: "wrong_beeBumpsWindow.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Bee",
        englishLabel: "Bee",
    },
    {
        kind: "wrong",
        gifFileName: "cat-yarn-tangle.gif",
        soundId: "wrong_catYarnTangle.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Cat",
        englishLabel: "Cat",
    },
    {
        kind: "wrong",
        gifFileName: "caterpillar-dangles.gif",
        soundId: "wrong_caterpillarDangles.mp3",
        l10nKey: kLabelKeyPrefix + "Caterpillar",
        englishLabel: "Caterpillar",
    },
    {
        kind: "wrong",
        gifFileName: "dandelion-sneeze.gif",
        soundId: "wrong_dandelionSneeze.mp3",
        l10nKey: kLabelKeyPrefix + "Dandelion",
        englishLabel: "Dandelion",
    },
    {
        kind: "wrong",
        gifFileName: "monster-blocks-fall.gif",
        soundId: "wrong_monsterBlocksFall.mp3",
        l10nKey: kLabelKeyPrefix + "Monster",
        englishLabel: "Monster",
    },
    {
        kind: "wrong",
        gifFileName: "owl-falls.gif",
        soundId: "wrong_owlFalls.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Owl",
        englishLabel: "Owl",
    },
    {
        kind: "wrong",
        gifFileName: "penguin-slips.gif",
        soundId: "wrong_penguinSlips.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Penguin",
        englishLabel: "Penguin",
    },
    {
        kind: "wrong",
        gifFileName: "puppy-dizzy.gif",
        soundId: "wrong_puppyDizzy.mp3",
        l10nKey: kLabelKeyPrefix + "Puppy",
        englishLabel: "Puppy",
    },
    {
        kind: "wrong",
        gifFileName: "turtle-hides-in-shell.gif",
        soundId: "wrong_turtleHidesInShell.mp3",
        placeholderSound: true,
        l10nKey: kLabelKeyPrefix + "Turtle",
        englishLabel: "Turtle",
    },
];

// The animations the Game tool offers for one kind of answer, in the order it shows them.
export function getAnswerAnimations(kind: SoundType): IAnswerAnimation[] {
    return kAnswerAnimations.filter((a) => a.kind === kind);
}

// The URL the toolbox can show a stock animation from.
export function getAnswerAnimationUrl(animation: IAnswerAnimation): string {
    return (
        "/bloom/templates/template%20books/Games/" +
        encodeURIComponent(animation.gifFileName)
    );
}

// The img of the GIF that the page shows for this kind of answer (the first, if there are
// several), or undefined if it has none.
export function getAnswerGifImg(
    page: HTMLElement,
    kind: SoundType,
): HTMLImageElement | undefined {
    return (
        page.querySelector<HTMLImageElement>(
            `.bloom-canvas-element.bloom-gif.drag-item-${kind} .bloom-imageContainer img`,
        ) ?? undefined
    );
}

// Which of the stock animations the page's GIF for this kind of answer shows, if any.
export function getCurrentAnswerAnimation(
    page: HTMLElement,
    kind: SoundType,
): IAnswerAnimation | undefined {
    const src = getAnswerGifImg(page, kind)?.getAttribute("src");
    if (!src) {
        return undefined;
    }
    // The src is URL-encoded, and may have a query (such as the transparency parameter).
    const fileName = decodeURIComponent(src.split("?")[0].split("/").pop()!);
    // When the book already had a different file under the stock name, Bloom gave its copy a
    // number (alien-sparklers1.gif; see ImageApi.AddGamesTemplateGifToBookFolder).
    const stockName = fileName.replace(/\d+(\.gif)$/i, "$1");
    return getAnswerAnimations(kind).find((a) => a.gifFileName === stockName);
}

// True if the sound belongs to one of the animations alone: an author can get it only by
// choosing that animation, so the sound menus do not offer it.
export function isSoundOnlyOfAnAnimation(soundId: string): boolean {
    return kAnswerAnimations.some(
        (a) => a.soundId === soundId && !a.soundAlsoOfferedInMenus,
    );
}

// On a drag game page, an answer whose GIF is one of the stock animations plays that animation's
// sound, whatever sound the page named before. An answer with any other picture, or none, keeps the
// sound the author chose in its sound menu, unless that sound belongs to an animation alone, which
// means the animation was there and has gone: then it goes back to Bloom's default sound (no
// attribute). Returns the sounds the page names now that it did not name before, which the book
// needs copies of.
export function matchAnswerSoundsToGifs(page: HTMLElement): string[] {
    const newlyNamed: string[] = [];
    for (const kind of ["correct", "wrong"] as SoundType[]) {
        const attribute = `data-${kind}-sound`;
        const current = page.getAttribute(attribute);
        const soundId = getCurrentAnswerAnimation(page, kind)?.soundId;
        if (soundId) {
            if (current !== soundId) {
                page.setAttribute(attribute, soundId);
                newlyNamed.push(soundId);
            }
        } else if (current && isSoundOnlyOfAnAnimation(current)) {
            page.removeAttribute(attribute);
        }
    }
    return newlyNamed;
}

// Make the page show `animation` for its kind of answer, and play its sound.
// If the page has a GIF for that answer, its picture changes, and the new one is as big as the
// old one's longer side; otherwise a new GIF for that answer goes in the middle of the page.
// setBuiltInSound is the Game tool's way of setting the sound for an answer to one of Bloom's own,
// which also copies the sound into the book and plays it.
export async function applyAnswerAnimation(
    page: HTMLElement,
    animation: IAnswerAnimation,
    setBuiltInSound: (kind: SoundType, soundId: string) => void,
): Promise<void> {
    const pageExports = getEditablePageBundleExports()!;
    await pageExports.wrapWithRequestPageContentDelay(async () => {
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
        let img = getAnswerGifImg(page, animation.kind);
        if (img) {
            makeSquareAroundCenter(
                img.closest<HTMLElement>(kCanvasElementSelector)!,
            );
        } else {
            img = addAnswerGif(page, animation.kind);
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
        setBuiltInSound(animation.kind, animation.soundId);
    }, "applyAnswerAnimation");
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

// Add a GIF for this kind of answer, square and half as big as the page's canvas's shorter side,
// in the middle of the canvas, and return its img. (The picture that goes in it then sets its
// shape.)
function addAnswerGif(page: HTMLElement, kind: SoundType): HTMLImageElement {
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
    canvasElement.classList.add("bloom-gif", `drag-item-${kind}`);
    return canvasElement.querySelector<HTMLImageElement>(
        ".bloom-imageContainer img",
    )!;
}
