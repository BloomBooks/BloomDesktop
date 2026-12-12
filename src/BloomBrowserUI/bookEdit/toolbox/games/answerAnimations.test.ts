import * as fs from "node:fs";
import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    getActiveDelayIds,
    wrapWithRequestPageContentDelay,
} from "../../js/pageContentDelays";

// The Correct tab's right-answer animations: telling which one a page shows, and choosing one,
// which must put its GIF on the page and set the sound that goes with it.

const mocks = vi.hoisted(() => ({
    postString: vi.fn(),
    changeImageByElement: vi.fn(),
    forgetAllImageOperationUndoFor: vi.fn(),
    addPictureCanvasElementToCanvas: vi.fn(),
}));

vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../utils/bloomApi")>()),
    postString: mocks.postString,
}));

vi.mock("../../js/workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../js/workspaceFrames")>()),
    getEditablePageBundleExports: () => ({
        changeImageByElement: mocks.changeImageByElement,
        wrapWithRequestPageContentDelay,
        forgetAllImageOperationUndoFor: mocks.forgetAllImageOperationUndoFor,
    }),
}));

vi.mock("../canvas/canvasElementPageBridge", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../canvas/canvasElementPageBridge")
    >()),
    getCanvasElementManager: () => ({
        addPictureCanvasElementToCanvas: mocks.addPictureCanvasElementToCanvas,
    }),
}));

import {
    applyAnswerAnimation,
    getAnswerAnimations,
    getAnswerGifImg,
    getCurrentAnswerAnimation,
    IAnswerAnimation,
    kAnswerAnimations,
    makeSquareAroundCenter,
    matchAnswerSoundsToGifs,
} from "./answerAnimations";

function stock(gifFileName: string): IAnswerAnimation {
    return kAnswerAnimations.find((a) => a.gifFileName === gifFileName)!;
}
const flowers = stock("smiling-flowers.gif");
const alien = stock("alien-sparklers.gif");
const sadFace = stock("sad-face.gif");
const dizzyAlien = stock("alien-eye-spins.gif");

// As the Games template places its right-answer GIF.
const kGifStyle = "left: 221px; top: 75px; width: 230px; height: 220px;";

// Give the page's canvas the size a page would have (jsdom does no layout), and make adding a
// picture canvas element to it add an empty one, as Bloom does. Returns the canvas.
function stubAddingACanvasElement(page: HTMLElement): HTMLElement {
    const bloomCanvas = page.querySelector<HTMLElement>(".bloom-canvas")!;
    Object.defineProperty(bloomCanvas, "offsetWidth", { value: 600 });
    Object.defineProperty(bloomCanvas, "offsetHeight", { value: 400 });
    mocks.addPictureCanvasElementToCanvas.mockImplementation(() => {
        const holder = document.createElement("div");
        holder.innerHTML = `<div class="bloom-canvas-element"><div class="bloom-imageContainer"><img src="placeHolder.png"></div></div>`;
        const canvasElement = holder.firstElementChild as HTMLElement;
        bloomCanvas.appendChild(canvasElement);
        return canvasElement;
    });
    return bloomCanvas;
}

function gifCanvasElement(src: string, answerClass: string): string {
    return `<div class="bloom-canvas-element bloom-gif ${answerClass}" style="${kGifStyle}">
        <div class="bloom-imageContainer"><img src="${src}"></div>
    </div>`;
}

// A game page whose canvas holds the given canvas elements.
function makePage(canvasElements: string): HTMLElement {
    document.body.innerHTML = `<div class="bloom-page"><div class="bloom-canvas">${canvasElements}</div></div>`;
    return document.body.querySelector(".bloom-page") as HTMLElement;
}

describe("getCurrentAnswerAnimation", () => {
    it("names the stock animation that the right-answer GIF shows", () => {
        const page = makePage(
            gifCanvasElement("sad-face.gif", "drag-item-wrong") +
                gifCanvasElement("smiling-flowers.gif", "drag-item-correct"),
        );
        expect(getCurrentAnswerAnimation(page, "correct")).toBe(flowers);
    });

    it("ignores a query on the src", () => {
        const page = makePage(
            gifCanvasElement(
                "alien-sparklers.gif?optional=true",
                "drag-item-correct",
            ),
        );
        expect(getCurrentAnswerAnimation(page, "correct")).toBe(alien);
    });

    it("names the animation of a numbered copy of its GIF", () => {
        const page = makePage(
            gifCanvasElement("alien-sparklers1.gif", "drag-item-correct"),
        );
        expect(getCurrentAnswerAnimation(page, "correct")).toBe(alien);
    });

    it("names none when the right-answer GIF is the author's own", () => {
        const page = makePage(
            gifCanvasElement("my%20dancing%20goat.gif", "drag-item-correct"),
        );
        expect(getAnswerGifImg(page, "correct")).toBeDefined();
        expect(getCurrentAnswerAnimation(page, "correct")).toBeUndefined();
    });

    it("names the wrong-answer animation from the wrong-answer GIF", () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-correct") +
                gifCanvasElement("alien-eye-spins.gif", "drag-item-wrong"),
        );
        expect(getCurrentAnswerAnimation(page, "wrong")).toBe(dizzyAlien);
        expect(getCurrentAnswerAnimation(page, "correct")).toBe(flowers);
    });

    it("names none when the wrong-answer GIF shows a right-answer animation", () => {
        const page = makePage(
            gifCanvasElement("alien-sparklers.gif", "drag-item-wrong"),
        );
        expect(getAnswerGifImg(page, "wrong")).toBeDefined();
        expect(getCurrentAnswerAnimation(page, "wrong")).toBeUndefined();
    });

    it("names none when only the wrong-answer GIF is a stock one", () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-wrong"),
        );
        expect(getAnswerGifImg(page, "correct")).toBeUndefined();
        expect(getCurrentAnswerAnimation(page, "correct")).toBeUndefined();
    });
});

describe("applyAnswerAnimation", () => {
    beforeEach(() => {
        Object.values(mocks).forEach((m) => m.mockReset());
        mocks.postString.mockResolvedValue({
            data: {
                src: "alien-sparklers.gif",
                copyright: "",
                creator: "",
                license: "",
            },
        });
    });

    it("puts the GIF in the page's right-answer GIF and sets its sound", async () => {
        const page = makePage(
            gifCanvasElement("sad-face.gif", "drag-item-wrong") +
                gifCanvasElement("smiling-flowers.gif", "drag-item-correct"),
        );
        const rightAnswerImg = getAnswerGifImg(page, "correct")!;
        expect(rightAnswerImg.getAttribute("src")).toBe("smiling-flowers.gif");
        const box = rightAnswerImg.closest<HTMLElement>(
            ".bloom-canvas-element",
        )!;
        let boxWhenPictureChanged = "";
        let delaysWhenPictureChanged: string[] = [];
        mocks.changeImageByElement.mockImplementation(() => {
            boxWhenPictureChanged = box.getAttribute("style")!;
            delaysWhenPictureChanged = getActiveDelayIds();
        });
        const setBuiltInSound = vi.fn();

        await applyAnswerAnimation(page, alien, setBuiltInSound);

        expect(mocks.postString).toHaveBeenCalledWith(
            "image/addGamesTemplateGif",
            "alien-sparklers.gif",
        );
        expect(mocks.changeImageByElement).toHaveBeenCalledTimes(1);
        expect(mocks.changeImageByElement).toHaveBeenCalledWith(
            rightAnswerImg,
            {
                src: "alien-sparklers.gif",
                copyright: "",
                creator: "",
                license: "",
                undoable: "true",
            },
        );
        expect(setBuiltInSound).toHaveBeenCalledWith(
            "correct",
            "correct_alienSparklers.mp3",
        );
        // Undo could not put back the old sound, so it must not reach this GIF's picture.
        expect(mocks.forgetAllImageOperationUndoFor).toHaveBeenCalledWith(box);
        expect(
            mocks.forgetAllImageOperationUndoFor.mock.invocationCallOrder[0],
        ).toBeGreaterThan(
            mocks.changeImageByElement.mock.invocationCallOrder[0],
        );
        // Bloom fits the new picture inside this box, so it must already be the square.
        expect(boxWhenPictureChanged).toBe(
            "left: 221px; top: 70px; width: 230px; height: 230px;",
        );
        expect(mocks.addPictureCanvasElementToCanvas).not.toHaveBeenCalled();
        // A save must wait while the change is under way, and not after.
        expect(delaysWhenPictureChanged).toEqual(["applyAnswerAnimation"]);
        expect(getActiveDelayIds()).toEqual([]);
    });

    it("restores the Games template's sound with the flowers", async () => {
        const page = makePage(
            gifCanvasElement("alien-sparklers.gif", "drag-item-correct"),
        );
        const setBuiltInSound = vi.fn();

        await applyAnswerAnimation(page, flowers, setBuiltInSound);

        expect(setBuiltInSound).toHaveBeenCalledWith(
            "correct",
            "correct_tada-fanfare-a_pixabay.webm",
        );
    });

    it("changes only the wrong-answer GIF for a wrong-answer animation, and sets its sound", async () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-correct") +
                gifCanvasElement("sad-face.gif", "drag-item-wrong"),
        );
        const wrongImg = getAnswerGifImg(page, "wrong")!;
        expect(wrongImg.getAttribute("src")).toBe("sad-face.gif");
        const setBuiltInSound = vi.fn();

        await applyAnswerAnimation(page, dizzyAlien, setBuiltInSound);

        expect(mocks.postString).toHaveBeenCalledWith(
            "image/addGamesTemplateGif",
            "alien-eye-spins.gif",
        );
        expect(mocks.changeImageByElement).toHaveBeenCalledTimes(1);
        expect(mocks.changeImageByElement.mock.calls[0][0]).toBe(wrongImg);
        expect(setBuiltInSound).toHaveBeenCalledWith(
            "wrong",
            "wrong_alienEyeSpins.mp3",
        );
        expect(mocks.forgetAllImageOperationUndoFor).toHaveBeenCalledWith(
            wrongImg.closest(".bloom-canvas-element"),
        );
    });

    it("adds a wrong-answer GIF when the page has none", async () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-correct"),
        );
        expect(getAnswerGifImg(page, "wrong")).toBeUndefined();
        stubAddingACanvasElement(page);

        await applyAnswerAnimation(page, sadFace, vi.fn());

        const added = getAnswerGifImg(page, "wrong");
        expect(added).toBeDefined();
        expect(mocks.changeImageByElement.mock.calls[0][0]).toBe(added);
        // The right-answer GIF is still the flowers.
        expect(getCurrentAnswerAnimation(page, "correct")).toBe(flowers);
    });

    it("adds a right-answer GIF when the page has none", async () => {
        const page = makePage(
            gifCanvasElement("sad-face.gif", "drag-item-wrong"),
        );
        expect(getAnswerGifImg(page, "correct")).toBeUndefined();
        const bloomCanvas = stubAddingACanvasElement(page);

        await applyAnswerAnimation(page, alien, vi.fn());

        // A square half as big as the canvas's shorter side, in its middle, whether or not that
        // middle is scrolled into view.
        expect(mocks.addPictureCanvasElementToCanvas).toHaveBeenCalledWith(
            bloomCanvas,
            200,
            100,
            { width: 200, height: 200 },
        );
        const added = getAnswerGifImg(page, "correct");
        expect(added).toBeDefined();
        expect(mocks.changeImageByElement.mock.calls[0][0]).toBe(added);
    });

    it("ends the delay on saving even when Bloom refuses the GIF", async () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-correct"),
        );
        mocks.postString.mockRejectedValue(new Error("400"));
        const setBuiltInSound = vi.fn();

        await expect(
            applyAnswerAnimation(page, alien, setBuiltInSound),
        ).rejects.toThrow("400");

        expect(mocks.changeImageByElement).not.toHaveBeenCalled();
        expect(setBuiltInSound).not.toHaveBeenCalled();
        expect(getActiveDelayIds()).toEqual([]);
    });
});

describe("matchAnswerSoundsToGifs", () => {
    it("gives each answer the sound of its stock animation, forgetting the sound chosen before", () => {
        const page = makePage(
            gifCanvasElement("alien-sparklers.gif", "drag-item-correct") +
                gifCanvasElement("owl-falls1.gif", "drag-item-wrong"),
        );
        page.setAttribute("data-correct-sound", "correct_yay_pixabay.webm");
        page.setAttribute("data-wrong-sound", "my own sound.mp3");

        const newlyNamed = matchAnswerSoundsToGifs(page);

        expect(page.getAttribute("data-correct-sound")).toBe(
            "correct_alienSparklers.mp3",
        );
        expect(page.getAttribute("data-wrong-sound")).toBe(
            "wrong_owlFalls.mp3",
        );
        expect(newlyNamed).toEqual([
            "correct_alienSparklers.mp3",
            "wrong_owlFalls.mp3",
        ]);
    });

    it("keeps the sound an author chose for their own GIF, and forgets an animation's sound once the animation is gone", () => {
        const page = makePage(
            gifCanvasElement("my%20dancing%20goat.gif", "drag-item-correct"),
        );
        page.setAttribute("data-correct-sound", "my own cheer.mp3");
        // The owl's own sound, though the page no longer shows the owl.
        page.setAttribute("data-wrong-sound", "wrong_owlFalls.mp3");
        expect(getAnswerGifImg(page, "wrong")).toBeUndefined();

        const newlyNamed = matchAnswerSoundsToGifs(page);

        expect(page.getAttribute("data-correct-sound")).toBe(
            "my own cheer.mp3",
        );
        expect(page.hasAttribute("data-wrong-sound")).toBe(false);
        expect(newlyNamed).toEqual([]);
    });

    it("keeps one of the menus' long-standing sounds chosen for the author's own GIF", () => {
        const page = makePage(
            gifCanvasElement("my%20dancing%20goat.gif", "drag-item-correct"),
        );
        // The flowers' sound, which the sound menus have always offered.
        page.setAttribute(
            "data-correct-sound",
            "correct_tada-fanfare-a_pixabay.webm",
        );

        matchAnswerSoundsToGifs(page);

        expect(page.getAttribute("data-correct-sound")).toBe(
            "correct_tada-fanfare-a_pixabay.webm",
        );
    });

    it("names nothing new when the sounds already match the GIFs", () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-correct"),
        );
        page.setAttribute(
            "data-correct-sound",
            "correct_tada-fanfare-a_pixabay.webm",
        );

        expect(matchAnswerSoundsToGifs(page)).toEqual([]);
        expect(page.getAttribute("data-correct-sound")).toBe(
            "correct_tada-fanfare-a_pixabay.webm",
        );
        expect(page.hasAttribute("data-wrong-sound")).toBe(false);
    });
});

describe("makeSquareAroundCenter", () => {
    it("makes a tall box a square as wide as it is tall, with the same center", () => {
        const box = document.createElement("div");
        box.setAttribute(
            "style",
            "left: 123px; top: 215px; width: 132px; height: 220px;",
        );
        makeSquareAroundCenter(box);
        expect(box.getAttribute("style")).toBe(
            "left: 79px; top: 215px; width: 220px; height: 220px;",
        );
    });

    it("keeps a square as it is", () => {
        const box = document.createElement("div");
        box.setAttribute(
            "style",
            "left: 10px; top: 20px; width: 50px; height: 50px;",
        );
        makeSquareAroundCenter(box);
        expect(box.getAttribute("style")).toBe(
            "left: 10px; top: 20px; width: 50px; height: 50px;",
        );
    });
});

describe("kAnswerAnimations", () => {
    // Choosing an animation copies its GIF from the Games template and its sound from the sounds
    // folder (FileIOApi.CopyFile), so a missing file breaks the choice only when an author makes it.
    it("names a GIF and a sound that Bloom ships", () => {
        const browserUi = path.resolve(__dirname, "../../..");
        const gamesTemplate = path.resolve(
            browserUi,
            "../content/templates/template books/Games",
        );
        for (const animation of kAnswerAnimations) {
            expect(
                fs.existsSync(path.join(gamesTemplate, animation.gifFileName)),
                animation.gifFileName,
            ).toBe(true);
            expect(
                fs.existsSync(
                    path.join(browserUi, "sounds", animation.soundId),
                ),
                animation.soundId,
            ).toBe(true);
        }
    });

    it("offers each GIF on one tab only, the Games template's own GIF first", () => {
        expect(getAnswerAnimations("correct")[0]).toBe(flowers);
        expect(getAnswerAnimations("wrong")[0]).toBe(sadFace);
        const gifs = kAnswerAnimations.map((a) => a.gifFileName);
        expect(new Set(gifs).size).toBe(gifs.length);
    });
});
