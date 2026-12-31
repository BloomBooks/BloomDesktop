// What the Little Zebra branding puts on a book, followed from the Edit tab to the BloomPUB and the
// ePUB. Automates the manual test "Branding Logos Across Formats" [Test Case ID 120]: choose one
// branding (the case picks Little Zebra), make a book with it, and see its logos in the Edit tab,
// on the back cover's thumbnail in the page list, in the BloomPUB and in the ePUB.
//
// A person gets a branding by entering its subscription code in the Settings dialog. A test cannot
// (a real code carries a checksum), so it uses the e2e/setBranding hook, as setBranding says.
//
// What the case asks a person to judge, that the logos "appear correctly", is checked here as what
// a reader would miss: each slot that src/content/branding/Little-Zebra/branding.json fills shows
// its pictures, each picture loads, and its words are there. Whether the pages look right stays
// with a person, and so does the case's first part, which looks at the branding in the separate
// Branding Viewer app (bloom-branding-viewer).
//
// The tests are serial because they share one book, built by the first test.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Frame, Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    activePreviewPage,
    goToPreviewXmatterPage,
} from "../helpers/bloomPlayer";
import {
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    getBrandingSlot,
    goToXmatterPage,
    type IBrandingSlot,
} from "../helpers/branding";
import { bookHtmlPath } from "../helpers/bookHtml";
import { selectBook } from "../helpers/collection";
import { setBranding } from "../helpers/collectionSettings";
import { attribute } from "../helpers/epub";
import {
    getEpubPreviewContentFolder,
    openEpubPublishScreen,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import { getPicturesShownIn } from "../helpers/images";
import { pageListFrame } from "../helpers/pageList";
import {
    openPublishDestinationScreen,
    showBloomPubPreview,
} from "../helpers/publish";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "branding-little-zebra", languages: ["en"] },
});

test.describe.configure({ mode: "serial" });

const BOOK_TITLE = "Little Zebra Branding Test";
const BRANDING = "Little-Zebra";

// The zebra, and the zebra with the words "Little Zebra Books" (both in
// src/content/branding/Little-Zebra).
const kZebra = "Little-Zebra.png";
const kZebraWithWords = "Little-Zebra-Text.png";

/** A slot that the Little Zebra branding fills, the page it is on, and what it puts there. */
interface IExpectedSlot {
    xmatterPage: string;
    slot: string;
    /** Words that the slot's text must include, each in turn; empty for a slot of only pictures. */
    words: string[];
    /** The branding's picture files that the slot shows. */
    pictures: string[];
}

// What src/content/branding/Little-Zebra/branding.json puts in each slot, apart from the "Made with
// Bloom" badge that it puts at the bottom of the outside back cover (branding-slots.spec.ts checks
// the badge).
const LITTLE_ZEBRA_SLOTS: IExpectedSlot[] = [
    {
        xmatterPage: "frontCover",
        slot: "cover-branding-bottom-html",
        words: [],
        pictures: [kZebra],
    },
    {
        xmatterPage: "titlePage",
        slot: "title-page-branding-bottom-html",
        words: ["Beautiful books for children", "in African languages"],
        pictures: [kZebraWithWords],
    },
    {
        xmatterPage: "outsideBackCover",
        slot: "outside-back-cover-branding-top-html",
        words: [
            "Little Zebra Books",
            "www.littlezebrabooks.com",
            "info@littlezebrabooks.com",
        ],
        pictures: [kZebra],
    },
];

/** A slot as a reader sees it in a publication: its words, and the pictures it shows. */
interface IShownSlot {
    text: string;
    pictures: { file: string; width: number; height: number }[];
}

/**
 * The slot `slot` inside `bookPage` (a page of a publication's preview), as a reader sees it.
 * Throws unless the page has exactly one such slot.
 */
async function readSlotIn(
    bookPage: Locator,
    slot: string,
    where: string,
): Promise<IShownSlot> {
    const slotElement = bookPage.locator(`[data-book="${slot}"]`);
    const count = await slotElement.count();
    if (count !== 1)
        throw new Error(
            `${where} has ${count} "${slot}" slots; expected exactly one.`,
        );
    const pictures = (await getPicturesShownIn(slotElement)).map((p) => ({
        file: decodeURIComponent(
            new URL(p.url).pathname.split("/").pop() ?? "",
        ),
        width: p.width,
        height: p.height,
    }));
    const text = (await slotElement.innerText()).replace(/\s+/g, " ").trim();
    return { text, pictures };
}

/** Check that a slot shows the expected pictures, each loaded, and the expected words. */
function expectSlotShows(
    shown: IShownSlot | IBrandingSlot,
    expected: IExpectedSlot,
    where: string,
): void {
    expect(
        shown.pictures.map((p) => p.file),
        `${where} should show the branding's pictures`,
    ).toEqual(expected.pictures);
    for (const picture of shown.pictures)
        expect(
            picture.width * picture.height,
            `${where}: the picture ${picture.file} did not load`,
        ).toBeGreaterThan(0);
    for (const words of expected.words)
        expect(shown.text, `${where} lost its words`).toContain(words);
}

/**
 * The id of each front and back matter page of the book, by the name that the pack gives the page
 * (its data-xmatter-page, e.g. "titlePage"), read from the saved book.
 */
async function readXmatterPageIds(page: Page): Promise<Map<string, string>> {
    const html = fs.readFileSync(
        bookHtmlPath(await findBookFolder(page, BOOK_TITLE)),
        "utf8",
    );
    const pairs = await page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return Array.from(
            dom.querySelectorAll(".bloom-page[id][data-xmatter-page]"),
        ).map((p) => [p.getAttribute("data-xmatter-page")!, p.id] as const);
    }, html);
    return new Map(pairs);
}

/** Put the collection under the Little Zebra branding and show the book in the Edit tab. */
async function editUnderLittleZebra(page: Page): Promise<void> {
    await switchTab(page, "collection");
    await selectBook(page, await findBookFolder(page, BOOK_TITLE));
    await setBranding(page, BRANDING);
    await switchTab(page, "edit");
}

test.describe("the Little Zebra branding in the Edit tab, the BloomPUB and the ePUB", () => {
    test("builds a book to brand [Test Case ID 120]", async ({ page }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
        // Leave the title box, so the title reaches the file before the book is selected again.
        const cover = (await getPages(page)).find((p) => !p.isContentPage);
        await goToPage(page, cover!.id);
        await findBookFolder(page, BOOK_TITLE);
    });

    test("the Edit tab shows the zebra on the covers and the title page [Test Case ID 120]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await editUnderLittleZebra(page);

        for (const expected of LITTLE_ZEBRA_SLOTS) {
            await goToXmatterPage(page, expected.xmatterPage);
            const where = `In the Edit tab, the ${expected.xmatterPage} page's ${expected.slot} slot`;
            const shown = await getBrandingSlot(page, expected.slot);
            expectSlotShows(shown, expected, where);
            expect(
                shown.offThePage,
                `${where} goes past the edge of the page`,
            ).toEqual([]);
        }
    });

    test("the back cover's thumbnail in the page list shows the zebra [Test Case ID 120]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await editUnderLittleZebra(page);
        await goToXmatterPage(page, "outsideBackCover");
        const backCoverId = (await readXmatterPageIds(page)).get(
            "outsideBackCover",
        );

        const thumbnail = pageListFrame(page).locator(
            `#pageGridWrapper .gridItem[id="${backCoverId}"]`,
        );
        await thumbnail.scrollIntoViewIfNeeded({ timeout: slowed(30000) });
        // The thumbnail draws the page anew, so its pictures load after it appears.
        await expect
            .poll(
                async () =>
                    (await getPicturesShownIn(thumbnail))
                        .filter((p) => p.width * p.height > 0)
                        .map((p) =>
                            decodeURIComponent(
                                new URL(p.url).pathname.split("/").pop() ?? "",
                            ),
                        ),
                {
                    timeout: slowed(30000),
                    message:
                        "The outside back cover's thumbnail in the page list should show the zebra, loaded",
                },
            )
            .toContain(kZebra);
    });

    test("the BloomPUB shows the zebra on the covers and the title page [Test Case ID 120]", async ({
        page,
    }) => {
        test.setTimeout(slowed(600000));
        await editUnderLittleZebra(page);
        await openPublishDestinationScreen(page, "BloomPUB");
        const player = await showBloomPubPreview(page);

        for (const expected of LITTLE_ZEBRA_SLOTS) {
            await goToPreviewXmatterPage(player, expected.xmatterPage);
            const where = `In the BloomPUB, the ${expected.xmatterPage} page's ${expected.slot} slot`;
            expectSlotShows(
                await readSlotIn(
                    activePreviewPage(player),
                    expected.slot,
                    where,
                ),
                expected,
                where,
            );
        }
    });

    test("the ePUB shows the zebra on the covers and the title page [Test Case ID 120]", async ({
        page,
    }) => {
        test.setTimeout(slowed(600000));
        await editUnderLittleZebra(page);
        await switchTab(page, "publish");
        await openEpubPublishScreen(page);
        await showEpubPreview(page);

        // The preview turns only forward, so visit the pages in the ePUB's order.
        const epubPages = readEpubXmatterPages(
            getEpubPreviewContentFolder(page),
        );
        const inEpubOrder = LITTLE_ZEBRA_SLOTS.map((expected) => {
            const index = epubPages.findIndex(
                (p) => p.xmatterPage === expected.xmatterPage,
            );
            expect(
                index,
                `The ePUB should have a "${expected.xmatterPage}" page. It has: ${epubPages.map((p) => p.xmatterPage).join(", ")}`,
            ).toBeGreaterThanOrEqual(0);
            return { expected, index };
        }).sort((a, b) => a.index - b.index);

        for (const { expected, index } of inEpubOrder) {
            const { frame } = await showEpubPreviewPage(
                page,
                epubPages[index].id,
            );
            const where = `In the ePUB, the ${expected.xmatterPage} page's ${expected.slot} slot`;
            expectSlotShows(
                await readSlotIn(epubBookPage(frame), expected.slot, where),
                expected,
                where,
            );
        }
    });
});

/**
 * The front and back matter pages of the ePUB staged in `contentFolder` (getEpubPreviewContentFolder),
 * in the ePUB's order, each with the name that the pack gives it (its data-xmatter-page) and the id
 * it has in the ePUB. Bloom does not keep the book's ids on these pages: in a book with the Paper
 * Saver pack, the ePUB's credits page has the id of the book's title page.
 */
function readEpubXmatterPages(
    contentFolder: string,
): { xmatterPage: string; id: string }[] {
    const pageFiles = fs
        .readdirSync(contentFolder)
        .filter((name) => /^\d+\.xhtml$/.test(name))
        .sort((a, b) => parseInt(a) - parseInt(b));
    const pages: { xmatterPage: string; id: string }[] = [];
    for (const name of pageFiles) {
        const html = fs.readFileSync(Path.join(contentFolder, name), "utf8");
        const tag = html.match(/<div [^>]*class="bloom-page[^>]*>/)?.[0];
        const xmatterPage = tag && attribute(tag, "data-xmatter-page");
        const id = tag && attribute(tag, "id");
        if (xmatterPage && id) pages.push({ xmatterPage, id });
    }
    return pages;
}

/** The book page in a page of the ePUB preview (a frame showEpubPreviewPage returned). */
function epubBookPage(frame: Frame): Locator {
    return frame.locator(".bloom-page").first();
}
