import * as fs from "node:fs";
import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Correct tab's right-answer animations: telling which one a page shows, and choosing one,
// which must put its GIF on the page and set the sound that goes with it.

const mocks = vi.hoisted(() => ({
    postString: vi.fn(),
    changeImageByElement: vi.fn(),
    addRequestPageContentDelay: vi.fn(),
    removeRequestPageContentDelay: vi.fn(),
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
        addRequestPageContentDelay: mocks.addRequestPageContentDelay,
        removeRequestPageContentDelay: mocks.removeRequestPageContentDelay,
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
    applyRightAnswerAnimation,
    getCurrentRightAnswerAnimation,
    getRightAnswerGifImg,
    kRightAnswerAnimations,
    makeSquareAroundCenter,
} from "./rightAnswerAnimations";

const flowers = kRightAnswerAnimations.find(
    (a) => a.gifFileName === "smiling-flowers.gif",
)!;
const alien = kRightAnswerAnimations.find(
    (a) => a.gifFileName === "alien-sparklers.gif",
)!;

// As the Games template places its right-answer GIF.
const kGifStyle = "left: 221px; top: 75px; width: 230px; height: 220px;";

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

describe("getCurrentRightAnswerAnimation", () => {
    it("names the stock animation that the right-answer GIF shows", () => {
        const page = makePage(
            gifCanvasElement("sad-face.gif", "drag-item-wrong") +
                gifCanvasElement("smiling-flowers.gif", "drag-item-correct"),
        );
        expect(getCurrentRightAnswerAnimation(page)).toBe(flowers);
    });

    it("ignores a query on the src", () => {
        const page = makePage(
            gifCanvasElement(
                "alien-sparklers.gif?optional=true",
                "drag-item-correct",
            ),
        );
        expect(getCurrentRightAnswerAnimation(page)).toBe(alien);
    });

    it("names the animation of a numbered copy of its GIF", () => {
        const page = makePage(
            gifCanvasElement("alien-sparklers1.gif", "drag-item-correct"),
        );
        expect(getCurrentRightAnswerAnimation(page)).toBe(alien);
    });

    it("names none when the right-answer GIF is the author's own", () => {
        const page = makePage(
            gifCanvasElement("my%20dancing%20goat.gif", "drag-item-correct"),
        );
        expect(getRightAnswerGifImg(page)).toBeDefined();
        expect(getCurrentRightAnswerAnimation(page)).toBeUndefined();
    });

    it("names none when only the wrong-answer GIF is a stock one", () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-wrong"),
        );
        expect(getRightAnswerGifImg(page)).toBeUndefined();
        expect(getCurrentRightAnswerAnimation(page)).toBeUndefined();
    });
});

describe("applyRightAnswerAnimation", () => {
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
        const rightAnswerImg = getRightAnswerGifImg(page)!;
        expect(rightAnswerImg.getAttribute("src")).toBe("smiling-flowers.gif");
        const box = rightAnswerImg.closest<HTMLElement>(
            ".bloom-canvas-element",
        )!;
        let boxWhenPictureChanged = "";
        mocks.changeImageByElement.mockImplementation(() => {
            boxWhenPictureChanged = box.getAttribute("style")!;
        });
        const setCorrectSound = vi.fn();

        await applyRightAnswerAnimation(page, alien, setCorrectSound);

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
        expect(setCorrectSound).toHaveBeenCalledWith(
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
        expect(mocks.addRequestPageContentDelay).toHaveBeenCalledTimes(1);
        expect(mocks.removeRequestPageContentDelay).toHaveBeenCalledWith(
            mocks.addRequestPageContentDelay.mock.calls[0][0],
        );
    });

    it("restores the Games template's sound with the flowers", async () => {
        const page = makePage(
            gifCanvasElement("alien-sparklers.gif", "drag-item-correct"),
        );
        const setCorrectSound = vi.fn();

        await applyRightAnswerAnimation(page, flowers, setCorrectSound);

        expect(setCorrectSound).toHaveBeenCalledWith(
            "correct_tada-fanfare-a_pixabay.webm",
        );
    });

    it("adds a right-answer GIF when the page has none", async () => {
        const page = makePage(
            gifCanvasElement("sad-face.gif", "drag-item-wrong"),
        );
        expect(getRightAnswerGifImg(page)).toBeUndefined();
        const bloomCanvas = page.querySelector<HTMLElement>(".bloom-canvas")!;
        // jsdom does no layout, so give the canvas the size a page would.
        Object.defineProperty(bloomCanvas, "offsetWidth", { value: 600 });
        Object.defineProperty(bloomCanvas, "offsetHeight", { value: 400 });
        mocks.addPictureCanvasElementToCanvas.mockImplementation(() => {
            const holder = document.createElement("div");
            holder.innerHTML = `<div class="bloom-canvas-element"><div class="bloom-imageContainer"><img src="placeHolder.png"></div></div>`;
            const canvasElement = holder.firstElementChild as HTMLElement;
            page.querySelector(".bloom-canvas")!.appendChild(canvasElement);
            return canvasElement;
        });

        await applyRightAnswerAnimation(page, alien, vi.fn());

        // A square half as big as the canvas's shorter side, in its middle, whether or not that
        // middle is scrolled into view.
        expect(mocks.addPictureCanvasElementToCanvas).toHaveBeenCalledWith(
            bloomCanvas,
            200,
            100,
            { width: 200, height: 200 },
        );
        const added = getRightAnswerGifImg(page);
        expect(added).toBeDefined();
        expect(mocks.changeImageByElement.mock.calls[0][0]).toBe(added);
    });

    it("ends the delay on saving even when Bloom refuses the GIF", async () => {
        const page = makePage(
            gifCanvasElement("smiling-flowers.gif", "drag-item-correct"),
        );
        mocks.postString.mockRejectedValue(new Error("400"));
        const setCorrectSound = vi.fn();

        await expect(
            applyRightAnswerAnimation(page, alien, setCorrectSound),
        ).rejects.toThrow("400");

        expect(mocks.changeImageByElement).not.toHaveBeenCalled();
        expect(setCorrectSound).not.toHaveBeenCalled();
        expect(mocks.removeRequestPageContentDelay).toHaveBeenCalledTimes(1);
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

describe("kRightAnswerAnimations", () => {
    // Choosing an animation copies its GIF from the Games template and its sound from the sounds
    // folder (FileIOApi.CopyFile), so a missing file breaks the choice only when an author makes it.
    it("names a GIF and a sound that Bloom ships", () => {
        const browserUi = path.resolve(__dirname, "../../..");
        const gamesTemplate = path.resolve(
            browserUi,
            "../content/templates/template books/Games",
        );
        expect(kRightAnswerAnimations.length).toBeGreaterThan(1);
        for (const animation of kRightAnswerAnimations) {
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
});
