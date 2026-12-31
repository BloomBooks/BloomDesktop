// Links that take a reader somewhere else, followed in Bloom's BloomPUB preview, which is Bloom
// Player itself, as Bloom Reader shows the book: a hyperlink in the text, the book buttons of a
// Book Grid Page, and navigation buttons on a Canvas page, each made through Bloom's own UI.
//
// Automates the BloomPUB part of the manual test "Navigation Buttons and Hyperlinks" (Test Case ID
// 832). Its Bloom Library parts (READ on a harvested book) are BloomLibrary2's
// e2e/readViewLinks.e2e.ts.
//
// The case's links to web addresses are clicked in the preview too. Bloom Player opens such a link
// with window.open, and Bloom's WebView2 shows that in a window of its own, which Playwright sees
// as a popup; the test checks that the window goes to the link's address, and answers for the
// website itself so that the test needs no network.

import { expect, test } from "../fixtures/bloomTest";
import {
    followPreviewLink,
    followPreviewWebLink,
    getActivePreviewPageId,
    goToPreviewPage,
    previewLink,
} from "../helpers/bloomPlayer";
import { readPagesOnDisk } from "../helpers/bookHtml";
import {
    addPageAndGetId,
    goToPage,
    groupTextBox,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    chooseBooksForBookGrid,
    dragPaletteItemOntoCanvas,
    openCanvasToolNavigationSection,
    selectCanvasElement,
    setCanvasElementDestination,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { findBookFolderById, readBookId } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    refreshBloomPubPreview,
    selectPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    selectTextIn,
    setUpHyperlinkOnSelection,
} from "../helpers/selectionToolbar";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "navigation-links",
        languages: ["en"],
        // The Canvas page, its navigation buttons and Set Destination need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The web address that the text hyperlink pastes, as if copied from a browser. */
const PASTED_ADDRESS = "https://bloomlibrary.org/about";
/** The web address that a navigation button has, typed into the dialog. */
const TYPED_ADDRESS = "https://bloomlibrary.org/";
/** The text of the page with the hyperlinks. */
const LINK_PAGE_TEXT = "Read about Bloom or turn to the last page";
/** The words of LINK_PAGE_TEXT that link to a web address, and to a page of the book. */
const WEB_LINK_WORDS = "about Bloom";
const PAGE_LINK_WORDS = "the last page";

test("hyperlinks, a Book Grid Page and navigation buttons go where they say in the BloomPUB preview [Test Case ID 832]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(900000));

    const otherBooks = await step(
        "Make two other books in the collection",
        async () => {
            const first = readBookId(
                await makeBookFromTemplate(page, "Basic Book"),
            );
            const second = readBookId(
                await makeBookFromTemplate(page, "Basic Book"),
            );
            return { first, second };
        },
    );
    if (!otherBooks) throw new Error("The other books were never made.");

    const pages = await step(
        "Make the book with a page of text, a Book Grid Page, a Canvas page and a last page",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            const text = await addPageAndGetId(page, "Just Text");
            const grid = await addPageAndGetId(
                page,
                "Page with Simple Book Grid",
            );
            const canvas = await addPageAndGetId(page, "Canvas");
            const last = await addPageAndGetId(page, "Just Text");
            await goToPage(page, last);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                "The last page",
            );
            return { text, grid, canvas, last };
        },
    );
    if (!pages) throw new Error("The book was never made.");

    await step(
        "Paste a web address as a hyperlink, and link other words to the last page",
        async () => {
            await goToPage(page, pages.text);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                LINK_PAGE_TEXT,
            );
            const box = groupTextBox(page, ".bloom-translationGroup", "en");
            await selectTextIn(page, box, WEB_LINK_WORDS);
            await setUpHyperlinkOnSelection(page, box, {
                pasteUrl: PASTED_ADDRESS,
            });
            await selectTextIn(page, box, PAGE_LINK_WORDS);
            await setUpHyperlinkOnSelection(page, box, {
                pageIdInThisBook: pages.last,
            });
        },
    );

    await step("Link the Book Grid Page to the two other books", async () => {
        await goToPage(page, pages.grid);
        await chooseBooksForBookGrid(page, 0, [
            otherBooks.first,
            otherBooks.second,
        ]);
    });

    const buttons = await step(
        "Put three navigation buttons on the Canvas page: to the last page, to another book, and to a web address",
        async () => {
            await goToPage(page, pages.canvas);
            await openCanvasToolNavigationSection(page);
            // A button with no label is empty, and the BloomPUB leaves out a page with nothing
            // on it, so each button gets the label a person would give it.
            const addButton = async (yFraction: number, label: string) => {
                const index = await dragPaletteItemOntoCanvas(
                    page,
                    "navigation-label-button",
                    { xFraction: 0.5, yFraction },
                );
                await selectCanvasElement(page, index);
                await typeInCanvasElement(page, label);
                return index;
            };
            const toPage = await addButton(0.2, "Last page");
            const toBook = await addButton(0.5, "Another book");
            const toWeb = await addButton(0.8, "Bloom Library");
            return {
                toPage: await setCanvasElementDestination(page, toPage, {
                    pageIdInThisBook: pages.last,
                }),
                toBook: await setCanvasElementDestination(page, toBook, {
                    bookId: otherBooks.first,
                }),
                toWeb: await setCanvasElementDestination(page, toWeb, {
                    typeUrl: TYPED_ADDRESS,
                }),
            };
        },
    );
    if (!buttons) throw new Error("The navigation buttons were never made.");
    expect(buttons.toPage).toBe(`#${pages.last}`);
    expect(buttons.toBook).toBe(`/book/${otherBooks.first}`);

    // Leaving the page saves it.
    await goToPage(page, pages.text);
    await switchTab(page, "publish");
    await selectPublishDestination(page, "BloomPUB");
    let player = await showBloomPubPreview(page);

    /** The ids of every page of the book with this id, from its HTML file. */
    const pageIdsOfBook = async (bookId: string) =>
        (
            await readPagesOnDisk(
                page,
                findBookFolderById(bloomApp.collectionDir, bookId),
            )
        ).map((p) => p.id);

    await step("Follow the text hyperlink to a web address", async () => {
        await goToPreviewPage(page, player, pages.text);
        await expect(
            previewLink(player, PASTED_ADDRESS),
            "The hyperlink to a web address should reach the BloomPUB with its address.",
        ).toHaveText(WEB_LINK_WORDS);
        expect(
            await followPreviewWebLink(page, player, PASTED_ADDRESS),
            "The text hyperlink should open its web address.",
        ).toBe(PASTED_ADDRESS);
    });

    await step("Follow the text hyperlink to the last page", async () => {
        const link = previewLink(player, `#${pages.last}`);
        await expect(link).toHaveText(PAGE_LINK_WORDS);
        expect(
            await followPreviewLink(player, link),
            "The text hyperlink should take the reader to the last page.",
        ).toBe(pages.last);
    });

    await step(
        "Follow the Book Grid Page's second book to that book",
        async () => {
            player = await refreshBloomPubPreview(page, player);
            await goToPreviewPage(page, player, pages.grid);
            await expect(
                previewLink(player, `/book/${otherBooks.first}`),
                "The Book Grid Page should show a button for the first other book.",
            ).toHaveCount(1);
            const shown = await followPreviewLink(
                player,
                previewLink(player, `/book/${otherBooks.second}`),
            );
            expect(
                await pageIdsOfBook(otherBooks.second),
                "The Book Grid Page's button should open the book it names.",
            ).toContain(shown);
        },
    );

    await step(
        "Follow the navigation button to the last page of this book",
        async () => {
            player = await refreshBloomPubPreview(page, player);
            await goToPreviewPage(page, player, pages.canvas);
            await expect(
                previewLink(player, TYPED_ADDRESS),
                "The navigation button to a web address should reach the BloomPUB with its address.",
            ).toHaveCount(1);
            expect(
                await followPreviewWebLink(page, player, TYPED_ADDRESS),
                "The navigation button should open its web address.",
            ).toBe(TYPED_ADDRESS);
            expect(
                await followPreviewLink(
                    player,
                    previewLink(player, buttons.toPage),
                ),
                "The navigation button should take the reader to the last page.",
            ).toBe(pages.last);
        },
    );

    await step("Follow the navigation button to the other book", async () => {
        await goToPreviewPage(page, player, pages.canvas);
        expect(await getActivePreviewPageId(player)).toBe(pages.canvas);
        const shown = await followPreviewLink(
            player,
            previewLink(player, buttons.toBook),
        );
        expect(
            await pageIdsOfBook(otherBooks.first),
            "The navigation button should open the book it names.",
        ).toContain(shown);
    });
});
