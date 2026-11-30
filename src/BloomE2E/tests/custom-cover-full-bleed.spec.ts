// Giving a full bleed cover a custom layout (BL-17131). Choosing "Custom Layout" turns everything on
// the cover into canvas elements, each placed where the thing it holds was (customXmatterPage.tsx),
// so the cover should look the same straight after the switch. On an A5 Edge to Edge book with full
// bleed, the title and picture were reported to jump to the right, and the page's thumbnail to show
// the overflow mark.
//
// Full bleed and a custom layout both need an Enterprise subscription, so the collection has one.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    isPageDrawnWithFullBleed,
    setBookAppearance,
} from "../helpers/bookSettings";
import { getRect } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { expectSameRect, type IRect } from "../helpers/geometry";
import { chooseImageFile } from "../helpers/images";
import {
    expectNoOverflowMarks,
    getThumbnailOverflow,
} from "../helpers/overflowMarks";
import { setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "custom-cover-full-bleed",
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

/** Where the cover's picture and English title are, relative to the top left of the page. */
async function getCoverPlaces(
    page: Page,
): Promise<{ picture: IRect; title: IRect }> {
    const frame = editablePageFrame(page);
    const pageRect = await getRect(frame.locator(".bloom-page"), "the cover");
    const placeOf = async (selector: string, what: string): Promise<IRect> => {
        const r = await getRect(frame.locator(selector), what);
        return { ...r, x: r.x - pageRect.x, y: r.y - pageRect.y };
    };
    return {
        // By its file: a custom cover also has an empty background image slot.
        picture: await placeOf(
            ".marginBox img[src*='house-landscape']",
            "the cover picture",
        ),
        title: await placeOf(
            ".bookTitle .bloom-editable[lang='en']",
            "the cover title",
        ),
    };
}

for (const size of ["A5Landscape", "A5Portrait"]) {
    test(`a full bleed ${size} Edge to Edge cover keeps its title and picture in place when it becomes custom (BL-17131)`, async ({
        page,
        step,
    }) => {
        test.setTimeout(420000);

        await step(
            `Make an ${size} Edge to Edge book with full bleed`,
            async () => {
                await makeBookFromTemplate(page, "Basic Book");
                await setPageSize(page, size);
                await setBookAppearance(page, {
                    cssThemeName: "edge-to-edge",
                    fullBleed: true,
                });
                expect(
                    await isPageDrawnWithFullBleed(page),
                    "Bloom is not drawing the book's pages with full bleed.",
                ).toBe(true);
            },
        );

        const cover = (await getPages(page))[0];
        await step("Give the cover a title and a picture", async () => {
            await goToPage(page, cover.id);
            await typeInGroup(page, ".bookTitle", "en", "Cover Title");
            await chooseImageFile(page, kCoverPicture);
        });

        const before = await getCoverPlaces(page);

        // THE ACTION UNDER TEST
        await step("Choose Custom Layout", async () => {
            await choosePageLayout(page, "Custom");
        });

        const after = await getCoverPlaces(page);
        expectSameRect(after.picture, before.picture, "The cover picture");
        // Not the title's height: its new canvas element has a fixed height, and the box inside it
        // is a few pixels taller than in the standard layout, with or without full bleed.
        expectSameRect(
            { ...after.title, height: before.title.height },
            before.title,
            "The cover title",
        );
        await expectNoOverflowMarks(
            page,
            "The custom cover is marked as overflowing.",
        );
        expect(
            await getThumbnailOverflow(page, cover.id),
            "The cover's thumbnail shows an overflow mark.",
        ).toEqual({ zigzag: false, triangle: false });
    });
}
