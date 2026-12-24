import { afterEach, describe, expect, it, vi } from "vitest";

// The toolbar is a React component whose hooks ask Bloom's server for things, and nothing here
// opens it.
vi.mock("./CanvasElementContextControls", () => ({
    renderCanvasElementContextControls: vi.fn(),
    CanvasElementContextControls: () => null,
}));

// These imports deliberately come after the vi.mock call above.
import {
    adjustBackgroundImageSize,
    handleResizeAdjustments,
    refitBackgroundImagesFittedToAnotherSize,
} from "./CanvasElementBackgroundImageManager";
import type { BackgroundImageManagerState } from "./CanvasElementBackgroundImageManager";
import { adjustCanvasElementChildrenIfSizeChanged } from "./CanvasElementResizeAdjustments";
import { getBackgroundCanvasElementFromBloomCanvas } from "../bloomImages";
import { whenNoActiveDelays } from "../pageContentDelays";
import { getExactClientSize } from "../../../utils/elementUtils";
import { kCanvasElementTestCss } from "../testPageCss";

// When Bloom first edits a page whose pictures still have the markup of Bloom 6.1 and older (an
// img straight inside the bloom-canvas), it converts each picture into a background canvas
// element, fitted to its bloom-canvas once the picture has loaded, and then takes the old img
// out. On a "Choose Image from Word" game page the three bloom-canvases share a row, and each
// button is as wide as its content needs, so taking one old img out makes the other frames
// change size. A picture fitted before that sat in a frame of another size, off centre and cut
// off (BL-17640). Bloom centres a background picture in the frame that it was fitted to, so the
// frame that a picture was fitted to is its width plus twice its left offset; these tests check
// that against the frame each picture ends up in.
//
// This needs real layout, so it runs in the "browser" vitest project rather than jsdom.

let page: HTMLElement | undefined;

afterEach(() => {
    page?.remove();
    page = undefined;
});

// A PNG of the given size, so that each picture has its own shape and its own natural width,
// which is what the buttons' widths start from.
function pictureOfSize(width: number, height: number): string {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3a7";
    context.fillRect(0, 0, width, height);
    return canvas.toDataURL("image/png");
}

// The parts of the game's stylesheet (simple-dom-choice-activities.less) that lay out the row of
// picture buttons on a landscape page.
const kGameRowCss = `
    .test-game .wordThenChoices { display: flex; flex-direction: column; height: 100%; }
    .test-game .choices { display: flex; flex-direction: row; justify-content: space-between;
        height: 100%; width: 100%; }
    .test-game .player-button { flex-grow: 1; height: 80%; margin: 1rem; padding: 6px; }
    .test-game .player-button .bloom-canvas { height: 100%; margin-left: auto; margin-right: auto; }
`;

function makeGamePage(pictures: string[]): HTMLElement[] {
    page = document.createElement("div");
    page.innerHTML = `
        <style>${kCanvasElementTestCss}\n${kGameRowCss}</style>
        <div class="bloom-page test-game" style="position: relative; width: 640px; height: 360px;">
            <div class="marginBox" style="position: absolute; inset: 0;">
                <div class="wordThenChoices">
                    <div class="choices">
                        ${pictures
                            .map(
                                (src) => `<div class="player-button">
                                    <div class="bloom-canvas"><img src="${src}" /></div>
                                </div>`,
                            )
                            .join("")}
                    </div>
                </div>
            </div>
        </div>`;
    document.body.appendChild(page);
    return Array.from(page.querySelectorAll<HTMLElement>(".bloom-canvas"));
}

function makeState(): BackgroundImageManagerState {
    return {
        bgImageLoadListeners: new Map(),
    } as unknown as BackgroundImageManagerState;
}

// What Bloom does to the pictures of a page when the page opens (CanvasElementManager's
// handleResizeAdjustments), without the rest of the canvas element manager.
function convertPicturesAsThePageOpens(bloomCanvases: HTMLElement[]): void {
    const state = makeState();
    const adjust = (
        bloomCanvas: HTMLElement,
        bgCanvasElement: HTMLElement,
        useSizeOfNewImage: boolean,
    ) =>
        adjustBackgroundImageSize(
            state,
            bloomCanvas,
            bgCanvasElement,
            useSizeOfNewImage,
            () => undefined,
            () => {},
        );
    handleResizeAdjustments(
        state,
        bloomCanvases,
        (bloomCanvas) =>
            adjustCanvasElementChildrenIfSizeChanged(bloomCanvas, adjust),
        () => undefined,
        () => {},
    );
}

// How far, in px, the frame each picture was fitted to is from the frame it is in now.
function fitErrors(bloomCanvases: HTMLElement[]) {
    return bloomCanvases.map((bloomCanvas) => {
        const bg = getBackgroundCanvasElementFromBloomCanvas(bloomCanvas)!;
        const frame = getExactClientSize(bloomCanvas);
        const fittedToWidth =
            parseFloat(bg.style.width) + 2 * parseFloat(bg.style.left);
        const fittedToHeight =
            parseFloat(bg.style.height) + 2 * parseFloat(bg.style.top);
        return {
            width: Math.round(Math.abs(fittedToWidth - frame.width) * 10) / 10,
            height:
                Math.round(Math.abs(fittedToHeight - frame.height) * 10) / 10,
        };
    });
}

describe("converting the pictures of a page with old picture markup", () => {
    it("fits every picture of a row of game buttons to the frame that it ends up in", async () => {
        const bloomCanvases = makeGamePage([
            pictureOfSize(400, 300),
            pictureOfSize(600, 200),
            pictureOfSize(500, 500),
        ]);
        // In Bloom the page has loaded, old pictures and all, before its pictures are converted.
        await Promise.all(
            Array.from(page!.getElementsByTagName("img")).map((img) =>
                img.decode(),
            ),
        );
        // The frames really do change size when the old pictures go, or this test shows nothing.
        const widthsBefore = bloomCanvases.map((c) => c.clientWidth);

        convertPicturesAsThePageOpens(bloomCanvases);
        await whenNoActiveDelays(10000);

        const widthsAfter = bloomCanvases.map((c) => c.clientWidth);
        expect(widthsAfter).not.toEqual(widthsBefore);
        // Within the half pixel that the browser's rounding of what Bloom wrote can explain.
        expect(
            fitErrors(bloomCanvases).filter(
                (error) => error.width > 0.5 || error.height > 0.5,
            ),
        ).toEqual([]);
    });
});

// A 300 x 200 bloom-canvas holding a converted background picture placed as if it had been
// fitted to a 400 x 200 one, and optionally a text box on the picture.
async function makeMisfittedCanvas(
    src: string,
    withTextBox: boolean,
): Promise<{ bloomCanvas: HTMLElement; bg: HTMLElement }> {
    page = document.createElement("div");
    page.innerHTML = `
        <style>${kCanvasElementTestCss}</style>
        <div class="bloom-page">
            <div class="bloom-canvas bloom-has-canvas-element" data-imgsizebasedon="400,200"
                style="position: relative; width: 300px; height: 200px;">
                <div class="bloom-canvas-element bloom-backgroundImage"
                    style="left: 50px; top: -1px; width: 300px; height: 202px;">
                    <div class="bloom-imageContainer"><img src="${src}" /></div>
                </div>
                ${
                    withTextBox
                        ? `<div class="bloom-canvas-element" style="left: 10px; top: 10px; width: 80px; height: 40px;"></div>`
                        : ""
                }
            </div>
        </div>`;
    document.body.appendChild(page);
    const img = page.getElementsByTagName("img")[0];
    // A picture that cannot load is the case to wait for; the others must have loaded.
    await img.decode().catch(() => undefined);
    const bloomCanvas = page.querySelector<HTMLElement>(".bloom-canvas")!;
    return {
        bloomCanvas,
        bg: getBackgroundCanvasElementFromBloomCanvas(bloomCanvas)!,
    };
}

function refitPage(): Promise<void> {
    return refitBackgroundImagesFittedToAnotherSize(
        makeState(),
        page!,
        () => undefined,
        () => {},
    );
}

describe("refitBackgroundImagesFittedToAnotherSize", () => {
    it("fits a lone picture to its bloom-canvas and records that size", async () => {
        const { bloomCanvas } = await makeMisfittedCanvas(
            pictureOfSize(300, 200),
            false,
        );
        await refitPage();
        expect(fitErrors([bloomCanvas])).toEqual([{ width: 0, height: 0 }]);
        expect(bloomCanvas.getAttribute("data-imgsizebasedon")).toBe("300,200");
    });

    it("leaves a picture that has a text box on it where it is", async () => {
        const { bloomCanvas, bg } = await makeMisfittedCanvas(
            pictureOfSize(300, 200),
            true,
        );
        const before = bg.getAttribute("style");
        await refitPage();
        expect(bg.getAttribute("style")).toBe(before);
        expect(bloomCanvas.getAttribute("data-imgsizebasedon")).toBe("400,200");
    });

    it("does not wait for a picture that never loads", async () => {
        const { bg } = await makeMisfittedCanvas("no-such-picture.png", false);
        const before = bg.getAttribute("style");
        await refitPage();
        expect(bg.getAttribute("style")).toBe(before);
    });
});
