import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame, getPages, goToPage } from "../helpers/bookMaking";
import { dragPaletteItemOntoCanvas } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import { pageListFrame } from "../helpers/pageList";
import {
    cell,
    dragBoundary,
    makeBookWithTableOnCanvasPage,
    setCellContentType,
} from "../helpers/tables";

// BL-17628: a caption on the picture in a table cell loses its background when the cell grows.
// Comical draws every bubble's background on a drawing surface that it sizes to the picture when
// it starts editing, and a table row or column resize changes the picture's size without
// restarting it. So the bubbles that the resize moves past the old size are cut off, on screen
// and in the drawing that the page saves.

test.use({
    collectionSpec: {
        name: "tables-cell-picture-caption-resize",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

const IMAGE_FILE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

interface ICellPicture {
    // The picture's size: the bloom-canvas's clientWidth and clientHeight.
    picture: [number, number];
    // The size that Comical's live drawing surface is drawn at, or null when there is none.
    drawing: [number, number] | null;
    // How far down the picture the lowest bubble reaches.
    lowestBubbleBottom: number;
}

async function measureCellPicture(
    page: import("@playwright/test").Page,
): Promise<ICellPicture> {
    return editablePageFrame(page)
        .locator(".bloom-cell > .bloom-canvas")
        .first()
        .evaluate((bloomCanvas: HTMLElement) => {
            const drawing = bloomCanvas.querySelector<HTMLCanvasElement>(
                ":scope > canvas.comical-generated",
            );
            const bubbles = Array.from(
                bloomCanvas.querySelectorAll<HTMLElement>(
                    ":scope > .bloom-canvas-element:not(.bloom-backgroundImage)",
                ),
            );
            return {
                picture: [bloomCanvas.clientWidth, bloomCanvas.clientHeight],
                drawing: drawing
                    ? [drawing.clientWidth, drawing.clientHeight]
                    : null,
                lowestBubbleBottom: Math.max(
                    ...bubbles.map((b) => b.offsetTop + b.offsetHeight),
                ),
            } as ICellPicture;
        });
}

test("a caption on a table cell's picture keeps its background when the row grows", async ({
    page,
    step,
}) => {
    await step(
        "Put a picture in a table cell, with a caption low on it",
        async () => {
            await makeBookWithTableOnCanvasPage(page, ["en"]);
            await setCellContentType(page, 1, 0, "image");
            await chooseImageFile(page, IMAGE_FILE, await cell(page, 1, 0));
            await dragPaletteItemOntoCanvas(
                page,
                "caption",
                { xFraction: 0.75, yFraction: 0.8 },
                ".bloom-cell > .bloom-canvas",
            );
        },
    );

    const before = await measureCellPicture(page);

    await step("Make the picture's row taller", async () => {
        // On a canvas page the table keeps its height, so moving the boundary above the
        // picture's row up is what makes that row taller.
        await dragBoundary(page, "row", 0, -30);
    });

    await step("Check Comical draws over the whole picture", async () => {
        await expect
            .poll(async () => (await measureCellPicture(page)).picture[1], {
                message:
                    "Dragging the row boundary did not make the picture taller.",
            })
            .toBeGreaterThan(before.picture[1] + 20);
        const after = await measureCellPicture(page);
        expect(
            after.drawing,
            "Comical has no drawing surface on the picture.",
        ).not.toBeNull();
        expect(
            after.drawing![1],
            `The picture is now ${after.picture[1]}px tall and its caption reaches ` +
                `${after.lowestBubbleBottom}px down it, but Comical still draws on a surface ` +
                `${after.drawing![1]}px tall, the picture's height before the resize, so the ` +
                `caption's background below that is not drawn.`,
        ).toBe(after.picture[1]);
    });

    await step(
        "Check the saved page's drawing covers the whole picture",
        async () => {
            const tablePageId = (await editablePageFrame(page)
                .locator(".bloom-page")
                .first()
                .getAttribute("id"))!;
            const other = (await getPages(page)).find(
                (p) => p.id !== tablePageId,
            )!;
            await goToPage(page, other.id);
            // The page list shows the page as Bloom saved it.
            const savedSvg = pageListFrame(page)
                .locator(
                    `[id="${tablePageId}"] .bloom-cell > .bloom-canvas svg.comical-generated`,
                )
                .first();
            await expect
                .poll(
                    async () =>
                        savedSvg.evaluate((svg) => {
                            const svgHeight = svg.getAttribute("height");
                            const pictureHeight = (
                                svg.parentElement as HTMLElement
                            )
                                .getAttribute("data-imgsizebasedon")
                                ?.split(",")[1];
                            return svgHeight === pictureHeight
                                ? "the picture's height"
                                : `${svgHeight}px for a picture ${pictureHeight}px tall`;
                        }),
                    {
                        message:
                            "The saved drawing of the bubbles is not the picture's height, so the " +
                            "book that Bloom publishes from it would show the caption cut off too.",
                    },
                )
                .toBe("the picture's height");
        },
    );
});
