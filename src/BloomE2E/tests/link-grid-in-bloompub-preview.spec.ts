// A book grid's buttons open the books they link to in Bloom Player, as the BloomPUB preview shows
// it. Automates the BloomPUB preview part of the manual test "Grid Link Buttons" (Test Case ID 784).
// Bloom Reader for Windows and Reading App Builder, the other places the card names, are not
// reached from here.
//
// The grid is the "Page with Simple Book Grid" page of the Special template, a canvas page, so the
// collection has a Pro subscription: below Pro, Bloom blocks publishing a book with canvas
// elements. The page has nothing on it but the grid, as a page made from that template does.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    clickPreviewBookLink,
    getActivePreviewPageId,
    getPreviewBookLinks,
} from "../helpers/bloomPlayer";
import { readPagesOnDisk } from "../helpers/bookHtml";
import {
    addPage,
    findBookFolder,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { readBookId } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseBooksForLinkGrid,
    getLinkGridButtons,
} from "../helpers/linkGrid";
import {
    refreshBloomPubPreview,
    selectPublishDestination,
    showBloomPubPreview,
    showPreviewPage,
} from "../helpers/publish";
import { switchTab } from "../helpers/workspace";
import type { Frame, Page } from "@playwright/test";

test.use({
    collectionSpec: {
        name: "link-grid-in-bloompub-preview",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const TARGET_TITLES = ["Grid Target Alpha", "Grid Target Beta"];
const GRID_BOOK_TITLE = "Grid Of Books";

/** A book the grid links to: its title, its id, and the ids of its pages in the order of its file. */
interface ITargetBook {
    title: string;
    id: string;
    pageIds: string[];
}

/** Make a Basic Book with this title, leave it saved, and return it. */
async function makeTargetBook(page: Page, title: string): Promise<ITargetBook> {
    await switchTab(page, "collection");
    await makeBookFromTemplate(page, "Basic Book"); // lands on the cover in the Edit tab
    await typeInGroup(page, ".bookTitle", "en", title);
    // Adding a page leaves the cover, so Bloom saves the title.
    await addPage(page, "Just Text");
    const folder = await findBookFolder(page, title);
    return {
        title,
        id: readBookId(folder),
        pageIds: (await readPagesOnDisk(page, folder)).map((p) => p.id),
    };
}

test("a book grid's buttons open the books they link to in the BloomPUB preview [Test Case ID 784]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));
    const targets: ITargetBook[] = [];
    await step("Make the two books the grid will link to", async () => {
        for (const title of TARGET_TITLES)
            targets.push(await makeTargetBook(page, title));
    });

    const gridPageId = await step(
        "Make a book with a book grid page, and choose the two books for its grid",
        async () => {
            await switchTab(page, "collection");
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", GRID_BOOK_TITLE);
            await addPage(page, "Page with Simple Book Grid", 1, "Special");
            const [gridPage] = await getContentPages(page);
            await goToPage(page, gridPage.id);
            await chooseBooksForLinkGrid(
                page,
                targets.map((t) => t.id),
            );
            expect(await getLinkGridButtons(page)).toEqual(
                targets.map((t) => ({
                    bookId: t.id,
                    href: `/book/${t.id}`,
                    label: t.title,
                })),
            );
            return gridPage.id;
        },
    );

    let player!: Frame;
    await step("Show the BloomPUB preview", async () => {
        await selectPublishDestination(page, "BloomPUB");
        player = await showBloomPubPreview(page);
    });

    await step(
        "Turn to the grid page and check each book has its button, with its title and cover",
        async () => {
            await showPreviewPage(player, gridPageId!);
            await expect
                .poll(() => getPreviewBookLinks(player), {
                    timeout: slowed(30000),
                    message:
                        "The grid page in the preview does not show a button, title and cover picture for each book.",
                })
                .toEqual(
                    targets.map((t) => ({
                        bookId: t.id,
                        label: t.title,
                        pictureShown: true,
                    })),
                );
        },
    );

    for (const target of targets) {
        await step(`Tap the button for "${target.title}"`, async () => {
            // Each tap starts from the grid book's own preview, so the first tap's book is not
            // where the second one starts.
            player = await refreshBloomPubPreview(page, player);
            await showPreviewPage(player, gridPageId!);
            await clickPreviewBookLink(player, target.id);
            await expect
                .poll(() => getActivePreviewPageId(player), {
                    timeout: slowed(60000),
                    message: `The preview did not open "${target.title}" at its first page.`,
                })
                .toBe(target.pageIds[0]);
        });
    }
});
