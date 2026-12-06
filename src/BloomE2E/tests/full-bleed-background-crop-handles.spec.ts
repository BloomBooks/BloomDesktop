// The crop handles of a picture that fills a full bleed page (BL-15597). On a paper-sized page with
// full bleed, a background picture reaches past the cut line into the 3mm bleed. Edit mode shows
// only the part inside the cut line until the pointer is over the page, and then darkens the bleed.
// A crop handle at the picture's edge sits out in the bleed, where a person can neither see it nor
// grab it. Each handle should instead sit where a person can see and press it: inside the cut line.
//
// Full bleed and a custom cover both need an Enterprise subscription, so the collection has one.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    isPageDrawnWithFullBleed,
    setBookAppearance,
} from "../helpers/bookSettings";
import { expectCanvasElementSelected } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { chooseImageFile } from "../helpers/images";
import { setPageSize } from "../helpers/pageSize";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "full-bleed-background-crop-handles",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kCoverPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "house-landscape.png",
);

/** One crop handle of the selected picture, as a person meets it. */
interface IHandleReach {
    side: string;
    /** Whether the handle's centre is inside the cut line, where edit mode shows the page. */
    insideCutLine: boolean;
    /** Whether a press at the handle's centre lands on the handle itself. */
    pressable: boolean;
}

/** Where each shown crop handle of the selected picture is, against the page's cut line. */
async function getCropHandleReach(page: Page): Promise<IHandleReach[]> {
    return editablePageFrame(page)
        .locator("body")
        .evaluate(() => {
            const media = document.querySelector(
                ".bloom-mediaBox",
            ) as HTMLElement;
            const m = media.getBoundingClientRect();
            const ruler = document.createElement("div");
            ruler.style.position = "absolute";
            ruler.style.width = "3mm";
            document.body.appendChild(ruler);
            const bleed = ruler.offsetWidth * (m.width / media.offsetWidth);
            ruler.remove();
            const result: IHandleReach[] = [];
            for (const side of ["n", "e", "s", "w"]) {
                const handle = document.querySelector(
                    `#canvas-element-control-frame .bloom-ui-canvas-element-side-handle-${side}`,
                ) as HTMLElement | null;
                if (!handle || getComputedStyle(handle).display === "none")
                    continue;
                const r = handle.getBoundingClientRect();
                const x = r.left + r.width / 2;
                const y = r.top + r.height / 2;
                result.push({
                    side,
                    insideCutLine:
                        x >= m.left + bleed &&
                        x <= m.right - bleed &&
                        y >= m.top + bleed &&
                        y <= m.bottom - bleed,
                    pressable: document.elementFromPoint(x, y) === handle,
                });
            }
            return result;
        });
}

test("a full bleed cover's background picture shows every crop handle inside the cut line (BL-15597)", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(420000));

    await step(
        "Make an A5 Landscape Edge to Edge book with full bleed",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await setPageSize(page, "A5Landscape");
            await setBookAppearance(page, {
                cssThemeName: "edge-to-edge",
                fullBleed: true,
            });
            expect(
                await isPageDrawnWithFullBleed(page),
                "test setup: Bloom is not drawing the book's pages with full bleed.",
            ).toBe(true);
        },
    );

    const frame = editablePageFrame(page);
    const background = frame
        .locator(".bloom-canvas-element.bloom-backgroundImage")
        .first();
    await step(
        "Give the cover a custom layout and a background picture",
        async () => {
            await goToPage(page, (await getPages(page))[0].id);
            await choosePageLayout(page, "Custom");
            await chooseImageFile(page, kCoverPicture);
        },
    );

    await step("Select the background picture", async () => {
        await background.waitFor({ state: "visible", timeout: slowed(30000) });
        const box = await background.boundingBox();
        if (!box)
            throw new Error("The background picture has no on-screen box.");
        // Near its lower left, away from the title and the other boxes that lie over it.
        await page.mouse.click(
            box.x + box.width * 0.1,
            box.y + box.height * 0.85,
        );
        await expectCanvasElementSelected(
            background,
            "Clicking the background picture did not select it.",
        );
        // With the pointer over the page, edit mode draws the bleed as well as the trimmed page.
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    });

    const handles = await getCropHandleReach(page);
    expect(
        handles.length,
        "test setup: the selected background picture shows no crop handles.",
    ).toBeGreaterThan(0);
    for (const handle of handles) {
        expect(
            handle,
            `The ${handle.side} crop handle of the background picture is out in the bleed, where a person cannot see or press it.`,
        ).toEqual({ side: handle.side, insideCutLine: true, pressable: true });
    }
});
