/**
 * Tests for LinkTargetChooser - Error Handling
 * Covers: Missing book/page detection and error display
 * Run with: pnpm test
 */

import { test, expect } from "../../component-tester/playwrightTest";
import {
    holdThumbnailStylesheets,
    setupLinkTargetChooser,
} from "./test-helpers";

// How long to let the error message appear or clear. It was 1000ms, which was not enough on a
// loaded machine: two of these tests failed about once per full-suite run and passed when run on
// their own. These are waits for a state rather than sleeps, so the larger number costs a passing
// run nothing.
// John approved this timeout on 2026-09-03, as AGENTS.md asks.
const kErrorAppearsTimeoutMs = 10000;

test.describe("LinkTargetChooser - Error Handling for Missing Books/Pages", () => {
    test("Shows error when URL points to missing book", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/nonexistent-book",
        });

        await context.bookList.waitForBooksToLoad();

        // Wait for the error message to appear
        const errorMsgElement = await context.errorDisplay.getErrorMessage();
        await errorMsgElement.waitFor({
            state: "visible",
            timeout: kErrorAppearsTimeoutMs,
        });

        // Error message should be visible
        const isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(true);

        // Get the error text
        const errorText = await errorMsgElement.textContent();
        expect(errorText).toContain("Book not found");
        expect(errorText).toContain("nonexistent-book");

        // OK button should be disabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeDisabled();
    });

    test("Shows error when URL points to missing page in valid book", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book1#999", // book1 only has 5 pages (0-4)
        });

        // Wait for the error message to appear
        const errorMsgElement = await context.errorDisplay.getErrorMessage();
        await errorMsgElement.waitFor({
            state: "visible",
            timeout: kErrorAppearsTimeoutMs,
        });

        // Error message should be visible
        const isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(true);

        // Get the error text
        const errorText = await errorMsgElement.textContent();
        expect(errorText).toContain("Page 999 not found");
        expect(errorText).toContain('book "Book 1"');

        // OK button should be disabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeDisabled();
    });

    test("No error when URL points to valid book", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book2",
        });

        // Wait for books to load
        await context.bookList.waitForBooksToLoad();

        // Error should not be visible
        const isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(false);

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("No error when URL points to valid book and page", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book3#2",
        });

        await context.bookList.waitForBooksToLoad();

        const isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(false);

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("No error when URL points to cover page", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/book1#cover",
        });

        await context.bookList.waitForBooksToLoad();

        const isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(false);

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("Error clears when valid book is selected after missing book", async ({
        page,
    }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "/book/missing-book",
        });

        // Wait for the error message to appear
        const errorMsgElement = await context.errorDisplay.getErrorMessage();
        await errorMsgElement.waitFor({
            state: "visible",
            timeout: kErrorAppearsTimeoutMs,
        });

        // Verify error appears
        let isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(true);

        // Now type a valid URL
        await context.urlEditor.setValue("/book/book1");

        // Wait for error to disappear
        await errorMsgElement.waitFor({
            state: "hidden",
            timeout: kErrorAppearsTimeoutMs,
        });
        isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(false);

        // OK button should be enabled
        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    test("No error for external URLs", async ({ page }) => {
        const context = await setupLinkTargetChooser(page, {
            currentURL: "https://example.com",
        });

        await context.bookList.waitForBooksToLoad();

        const isErrorVisible = await context.errorDisplay.isVisible();
        expect(isErrorVisible).toBe(false);

        const okButton = await context.dialog.getOKButton();
        await expect(okButton).toBeEnabled();
    });

    // The page grid waits for the thumbnail stylesheets before it is drawn. A failure to load
    // the page list must still show at once, not only after those stylesheets have arrived.
    test("Shows page list failure while thumbnail styles are still loading", async ({
        page,
    }) => {
        const stylesheets = await holdThumbnailStylesheets(page);

        const context = await setupLinkTargetChooser(page);
        // Registered after the helper's own page list route, so this one answers.
        await page.route("**/bloom/api/pageList/pages**", async (route) => {
            await route.fulfill({ status: 500, body: "page list failed" });
        });

        await context.bookList.selectBook("book1");

        // Well within the 10 seconds after which usePageStyles gives up on the stylesheets:
        // an error that showed only once it gave up would fail this.
        await expect(
            page.getByText(/Internal Server Error|status code 500/),
        ).toBeVisible({ timeout: 5000 });
        expect(stylesheets.heldCount()).toBeGreaterThan(0);
        stylesheets.release();
    });
});
