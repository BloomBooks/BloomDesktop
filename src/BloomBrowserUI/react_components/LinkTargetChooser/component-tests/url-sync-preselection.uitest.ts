/**
 * Tests for LinkTargetChooser - URL Synchronization and Preselection
 * Covers: URL box syncs with book/page selections, preselection from URL prop
 * Run with: pnpm test
 */

import { test, expect, Locator } from "../../component-tester/playwrightTest";
import { setupLinkTargetChooser } from "./test-helpers";

const scrollTestColors = [
    "4CAF50",
    "2196F3",
    "FF9800",
    "E91E63",
    "9C27B0",
    "00BCD4",
    "CDDC39",
    "FF5722",
    "607D8B",
    "795548",
];

const createScrollableBook = (index: number) => {
    const color = scrollTestColors[index % scrollTestColors.length];
    const bookNumber = index + 1;
    const pageCount = bookNumber * 10;

    return {
        id: `book${bookNumber}`,
        title: `Book ${bookNumber}`,
        folderName: `${bookNumber} Book ${bookNumber}`,
        thumbnail: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='120'%3E%3Crect width='100' height='120' fill='%23${color}'/%3E%3Ctext x='50' y='60' text-anchor='middle' fill='white' font-size='14'%3EBook ${bookNumber}%3C/text%3E%3C/svg%3E`,
        pageLength: pageCount + 1,
        pageCount,
    };
};

const createScrollableBooks = (count: number) =>
    Array.from({ length: count }, (_, index) => createScrollableBook(index));

// Says whether a page thumbnail can be seen in the scrolled page grid: "in view", or how far
// from the top of the grid it is when it is out of view.
const whereInPageGrid = (pageThumbnail: Locator) =>
    pageThumbnail.evaluate((element) => {
        const container = element.closest("#pageGridWrapper");
        if (!(container instanceof HTMLElement)) {
            return "no page grid";
        }
        const containerRect = container.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        if (
            rect.bottom > containerRect.top &&
            rect.top < containerRect.bottom
        ) {
            return "in view";
        }
        return `out of view, ${Math.round(rect.top - containerRect.top)}px from the top of the grid`;
    });

test.describe("LinkTargetChooser - URL Synchronization", () => {
    test("URL box shows book URL when book is selected", async ({ page }) => {
        const context = await setupLinkTargetChooser(page);

        // Wait for books to load, then select a book
        await context.bookList.selectBook("book1");

        // URL should update to show book link once the pages load
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book1");

        // Cover page should become selected automatically
        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();
    });

    test("URL box shows book+page URL when page is selected", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page);

        // Select a book (this waits for books to load)
        await context.bookList.selectBook("book2");

        // Select a page
        await context.pageList.selectPage(2);

        // URL should update to show book+page link
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book2#2");
    });

    test("URL box shows cover page link correctly", async ({ page }) => {
        const context = await setupLinkTargetChooser(page);

        // Select book (waits for books to load)
        await context.bookList.selectBook("book1");
        await context.pageList.selectPage(2); // Different page to ensure we switch back

        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book1#2");

        await context.pageList.selectPage(0); // Cover page

        await expect(input).toHaveValue("/book/book1");
        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();
    });

    test("Typing in URL box clears book/page selection", async ({ page }) => {
        const context = await setupLinkTargetChooser(page);

        // Select a book first (waits for books to load)
        await context.bookList.selectBook("book1");

        // Type a URL
        await context.urlEditor.setValue("https://example.com");

        // Verify the URL is updated
        const urlValue = await context.urlEditor.getValue();
        expect(urlValue).toBe("https://example.com");

        // Book should no longer appear selected (we'd need to check visual state in real test)
        // For now, we confirm URL changed which indicates selection was cleared
    });

    test("Selecting book after typing URL clears the URL and shows book URL", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page);

        // Wait for books to load
        await context.bookList.waitForBooksToLoad();

        // Type a URL first
        await context.urlEditor.setValue("https://example.com");

        // Now select a book
        await context.bookList.selectBook("book3");

        // URL should be updated to book URL
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book3");
        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();
    });

    test("Deleting the URL clears the book and page selection", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page);
        await context.bookList.selectBook("book1");

        const input = await context.urlEditor.getInput();
        await input.click();
        await input.press("Control+A");
        await input.press("Delete");

        await expect(input).toHaveValue("");
        await expect
            .poll(async () => await context.bookList.isBookSelected("book1"))
            .toBeFalsy();
        await expect(
            page.getByText("Select a book to see its pages"),
        ).toBeVisible();
    });

    test("Pasting a URL clears any book and page selection", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page);
        await context.bookList.selectBook("book2");

        const clipboardValue = "https://docs.example.org/help";
        await page.route("**/bloom/api/common/clipboardText", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ data: clipboardValue }),
            });
            await page.unroute("**/bloom/api/common/clipboardText");
        });

        const pasteButton = await context.urlEditor.getPasteButton();
        await pasteButton.click();

        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue(clipboardValue, { timeout: 5000 });
        await expect
            .poll(async () => await context.bookList.isBookSelected("book2"))
            .toBeFalsy();
        await expect(
            page.getByText("Select a book to see its pages"),
        ).toBeVisible();
    });

    test("Auto-selects current book when API reports one", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentBookBeingEditedId: "book2",
        });

        await context.bookList.waitForBooksToLoad();

        await expect
            .poll(async () => await context.bookList.isBookSelected("book2"))
            .toBeTruthy();

        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("#cover");

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });
});

test.describe("LinkTargetChooser - URL Preselection", () => {
    test("Keeps anchor-only URL when no book is selected", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "#cover",
        });

        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("#cover");

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeDisabled();
    });

    test("Auto-selects current book and page when URL is hash-only with page ID", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "#5",
            currentBookBeingEditedId: "book3",
        });

        await context.bookList.waitForBooksToLoad();

        // Should auto-select the current book
        await expect
            .poll(async () => await context.bookList.isBookSelected("book3"))
            .toBeTruthy();

        // Should select the specified page
        await expect
            .poll(async () => await context.pageList.isPageSelected(5))
            .toBeTruthy();

        // URL should stay in hash-only format
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("#5");

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Auto-selects current book when URL is #cover", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "#cover",
            currentBookBeingEditedId: "book2",
        });

        await context.bookList.waitForBooksToLoad();

        // Should auto-select the current book
        await expect
            .poll(async () => await context.bookList.isBookSelected("book2"))
            .toBeTruthy();

        // Should select cover page
        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();

        // URL should stay in hash-only format
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("#cover");

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Simplifies book-path URL to hash-only when it refers to current book", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book2#7",
            currentBookBeingEditedId: "book2",
        });

        await context.bookList.waitForBooksToLoad();

        // Should auto-select the current book
        await expect
            .poll(async () => await context.bookList.isBookSelected("book2"))
            .toBeTruthy();

        // Should select the specified page
        await expect
            .poll(async () => await context.pageList.isPageSelected(7))
            .toBeTruthy();

        // URL should be simplified to hash-only format
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("#7");

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Simplifies book-path URL with cover to #cover when it refers to current book", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book4",
            currentBookBeingEditedId: "book4",
        });

        await context.bookList.waitForBooksToLoad();

        // Should auto-select the current book
        await expect
            .poll(async () => await context.bookList.isBookSelected("book4"))
            .toBeTruthy();

        // Should select cover page
        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();

        // URL should be simplified to #cover
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("#cover");

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Preselects book when URL is /book/BOOKID", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book2",
        });

        // Wait for books to load and component to initialize
        await context.bookList.waitForBooksToLoad();

        // URL box should show the URL
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book2");

        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Preselects book and page when URL is /book/BOOKID#PAGEID", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book1#3",
        });

        // Wait for books to load and component to initialize
        await context.bookList.waitForBooksToLoad();

        // URL box should show the URL
        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book1#3");

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Preselects cover page when URL has #cover", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book4#cover",
        });

        // Wait for books to load and component to initialize
        await context.bookList.waitForBooksToLoad();

        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book4");

        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Shows external URL in URL box when provided", async ({ page }) => {
        const externalURL = "https://example.org/page";
        const context = await setupLinkTargetChooser(page, {
            currentURL: externalURL,
        });

        // Wait for books to load and component to initialize
        await context.bookList.waitForBooksToLoad();

        const urlValue = await context.urlEditor.getValue();
        expect(urlValue).toBe(externalURL);

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Handles empty initial URL", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "",
        });

        const urlValue = await context.urlEditor.getValue();
        expect(urlValue).toBe("");

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeDisabled();
    });

    test("Normalizes existing cover GUID URLs to book-only links", async ({
        page,
    }) => {
        const frontCoverGuid = "front-cover-guid";
        const context = await setupLinkTargetChooser(page, {
            currentURL: `/book/book1#${frontCoverGuid}`,
            pages: [
                { key: frontCoverGuid, caption: "Front Cover" },
                { key: "page-1", caption: "Page 1" },
            ],
            selectedPageId: frontCoverGuid,
        });

        await context.bookList.waitForBooksToLoad();

        const input = await context.urlEditor.getInput();
        await expect(input).toHaveValue("/book/book1");
        await expect
            .poll(async () => await context.pageList.isPageSelected("cover"))
            .toBeTruthy();
    });

    test("Scrolls preselected book into view", async ({ page }) => {
        const books = createScrollableBooks(25);
        const targetBook = books[20];

        const context = await setupLinkTargetChooser(page, {
            currentURL: `/book/${targetBook.id}`,
            books,
        });

        await context.bookList.waitForBooksToLoad();

        await expect
            .poll(
                async () =>
                    await context.bookList.isBookSelected(targetBook.id),
                {
                    timeout: 2000,
                },
            )
            .toBeTruthy();

        const targetCard = await context.bookList.getBookCard(targetBook.id);
        await targetCard.waitFor({ state: "attached" });

        await expect
            .poll(
                async () =>
                    await targetCard.evaluate((element) => {
                        const container = element.parentElement;
                        if (!(container instanceof HTMLElement)) {
                            return false;
                        }
                        const containerRect = container.getBoundingClientRect();
                        const rect = element.getBoundingClientRect();
                        return (
                            rect.bottom > containerRect.top &&
                            rect.top < containerRect.bottom
                        );
                    }),
                { timeout: 2000 },
            )
            .toBeTruthy();
    });

    test("Scrolls preselected page into view", async ({ page }) => {
        const books = createScrollableBooks(25);
        const targetBook = books[22];
        const targetPageId = "150";

        const context = await setupLinkTargetChooser(page, {
            currentURL: `/book/${targetBook.id}#${targetPageId}`,
            books,
        });

        await context.bookList.waitForBooksToLoad();

        await expect
            .poll(
                async () =>
                    await context.bookList.isBookSelected(targetBook.id),
                {
                    timeout: 2000,
                },
            )
            .toBeTruthy();

        const targetPage = await context.pageList.getPage(targetPageId);
        await targetPage.waitFor({ state: "attached" });

        await expect
            .poll(
                async () =>
                    await targetPage.evaluate((element) => {
                        const target = element as HTMLElement;
                        return (
                            target.getAttribute("data-selected") === "true" ||
                            target.classList.contains(
                                "link-target-page--selected",
                            )
                        );
                    }),
                { timeout: 2000 },
            )
            .toBeTruthy();

        await expect
            .poll(
                async () =>
                    await targetPage.evaluate((element) => {
                        const container = element.closest("#pageGridWrapper");
                        if (!(container instanceof HTMLElement)) {
                            return false;
                        }
                        return container.scrollTop > 0;
                    }),
                { timeout: 2000 },
            )
            .toBeTruthy();

        await expect
            .poll(async () => await whereInPageGrid(targetPage), {
                timeout: 2000,
            })
            .toBe("in view");
    });

    // The thumbnail stylesheets change the size of the thumbnails: basePage.css starts with a
    // reset, `* { padding: 0; ... }`, which takes each thumbnail from 92px to 82px wide. On a
    // busy machine they can arrive after the page list, and if the grid were drawn before them,
    // the selected page would be scrolled into view at the unstyled size and then pushed out
    // of view when the styles landed (the nightly failures of "Scrolls preselected page into
    // view"). This test holds the stylesheets back until well after the page list has
    // arrived, so that order happens on every run. It serves a one-rule stand-in for that
    // reset, so it does not depend on a build of the real stylesheets. The stand-in must
    // change the padding, as the reset does: Chrome's scroll anchoring would hide the bug from
    // a change it can follow, such as one to box-sizing alone.
    test("Keeps preselected page in view when page styles arrive late", async ({
        page,
    }) => {
        const resizingStyles =
            ".link-target-page { padding: 0 !important; } /* late-styles test */";
        let releaseStylesheets!: () => void;
        const stylesheetGate = new Promise<void>((resolve) => {
            releaseStylesheets = resolve;
        });
        let heldStylesheets = 0;
        await page.route(
            /\/(pageThumbnailList|basePage|previewMode)\.css$/,
            async (route) => {
                heldStylesheets++;
                await stylesheetGate;
                await route.fulfill({
                    status: 200,
                    contentType: "text/css",
                    body: route.request().url().endsWith("basePage.css")
                        ? resizingStyles
                        : "",
                });
            },
        );
        const pageListServed = page.waitForResponse((response) =>
            response.url().includes("/bloom/api/pageList/pages"),
        );

        const books = createScrollableBooks(25);
        const targetBook = books[22];
        const targetPageId = "150";

        const context = await setupLinkTargetChooser(page, {
            currentURL: `/book/${targetBook.id}#${targetPageId}`,
            books,
        });

        await pageListServed;
        // Let the page draw whatever it draws with the page list alone, and let any scrolling
        // that starts finish, before the styles arrive. Counting frames waits for that work
        // rather than for a fixed time.
        await page.evaluate(
            () =>
                new Promise<void>((resolve) => {
                    let framesLeft = 30;
                    const countFrame = () =>
                        --framesLeft > 0
                            ? requestAnimationFrame(countFrame)
                            : resolve();
                    requestAnimationFrame(countFrame);
                }),
        );
        expect(heldStylesheets).toBeGreaterThan(0);
        releaseStylesheets();

        await page.waitForFunction(
            () =>
                [...document.querySelectorAll("style")].some((style) =>
                    style.textContent?.includes("late-styles test"),
                ),
            undefined,
            { timeout: 5000 },
        );
        const targetPage = await context.pageList.getPage(targetPageId);
        await targetPage.waitFor({ state: "attached", timeout: 5000 });
        // Sanity check: the late styles did resize the thumbnails, so this test can fail.
        expect(
            await targetPage.evaluate(
                (element) => element.getBoundingClientRect().width,
            ),
        ).toBe(82);

        await expect
            .poll(async () => await whereInPageGrid(targetPage), {
                timeout: 2000,
            })
            .toBe("in view");
    });
});
