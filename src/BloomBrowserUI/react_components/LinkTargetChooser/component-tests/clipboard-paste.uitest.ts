/**
 * Tests for LinkTargetChooser - Clipboard Paste Functionality
 * Covers: Paste button behavior with various clipboard content formats
 * Run with: pnpm test
 *
 * The Paste button asks Bloom for the clipboard text and fills the URL box only when the
 * answer arrives, so each test waits for the box's value (or for that answer) rather than
 * for a fixed time, which a slow machine can outlast.
 */

import { test, expect } from "../../component-tester/playwrightTest";
import { prepareGetResponse } from "../../component-tester/apiInterceptors";
import { setupLinkTargetChooser } from "./test-helpers";

const kClipboardTextUrl = "**/bloom/api/common/clipboardText";

test.describe("LinkTargetChooser - Clipboard Paste", () => {
    test("Paste button pastes URL from clipboard - plain string response", async ({
        page,
    }) => {
        const clipboardURL = "https://supabase.com/";

        const context = await setupLinkTargetChooser(page);

        // Mock the clipboard API endpoint - plain string response
        // This is called AFTER setup so it overrides the default empty clipboard
        prepareGetResponse(page, kClipboardTextUrl, {
            data: clipboardURL,
        });

        // Verify URL field is initially empty
        const initialValue = await context.urlEditor.getValue();
        expect(initialValue).toBe("");

        // Click the paste button
        const pasteButton = await context.urlEditor.getPasteButton();
        await pasteButton.click();

        // Verify the URL was pasted
        await expect(await context.urlEditor.getInput()).toHaveValue(
            clipboardURL,
        );
    });

    test("Paste button pastes URL from clipboard - direct string response", async ({
        page,
    }) => {
        const clipboardURL = "https://example.org/page";

        const context = await setupLinkTargetChooser(page);

        // Mock the clipboard API endpoint - direct string response (no data wrapper)
        prepareGetResponse(page, kClipboardTextUrl, clipboardURL);

        // Verify URL field is initially empty
        const initialValue = await context.urlEditor.getValue();
        expect(initialValue).toBe("");

        // Click the paste button
        const pasteButton = await context.urlEditor.getPasteButton();
        await pasteButton.click();

        // Verify the URL was pasted
        await expect(await context.urlEditor.getInput()).toHaveValue(
            clipboardURL,
        );
    });

    test("Paste button does nothing when clipboard is empty", async ({
        page,
    }) => {
        const initialURL = "https://initial.com";
        const context = await setupLinkTargetChooser(page, {
            currentURL: initialURL,
        });

        // Mock empty clipboard (override default)
        prepareGetResponse(page, kClipboardTextUrl, {
            data: "",
        });

        expect(await context.urlEditor.getValue()).toBe(initialURL);

        // Click the paste button, and wait until the (empty) clipboard text has arrived and the
        // page has had a task to handle it, so that the check below comes after the paste has
        // had its chance to change the box. (A response event fires on the headers alone, so
        // wait for the whole answer, then let the page run a task.)
        const clipboardAnswered = page.waitForResponse(kClipboardTextUrl);
        const pasteButton = await context.urlEditor.getPasteButton();
        await pasteButton.click();
        await (await clipboardAnswered).finished();
        await page.evaluate(
            () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
        );

        // URL should remain unchanged
        expect(await context.urlEditor.getValue()).toBe(initialURL);
    });

    test("Paste button overwrites existing URL", async ({ page }) => {
        const clipboardURL = "https://newurl.com/path";

        const context = await setupLinkTargetChooser(page, {
            currentURL: "https://oldurl.com",
        });

        prepareGetResponse(page, kClipboardTextUrl, {
            data: clipboardURL,
        });

        // Verify initial URL
        const initialValue = await context.urlEditor.getValue();
        expect(initialValue).toBe("https://oldurl.com");

        // Click paste
        const pasteButton = await context.urlEditor.getPasteButton();
        await pasteButton.click();

        // Verify URL was replaced
        await expect(await context.urlEditor.getInput()).toHaveValue(
            clipboardURL,
        );
    });

    test("Paste button enables open button after pasting valid URL", async ({
        page,
    }) => {
        const clipboardURL = "https://google.com";

        const context = await setupLinkTargetChooser(page);

        prepareGetResponse(page, kClipboardTextUrl, {
            data: clipboardURL,
        });

        // Verify open button is initially disabled
        const openButton = await context.urlEditor.getOpenButton();
        await expect(openButton).toBeDisabled();

        // Click paste
        const pasteButton = await context.urlEditor.getPasteButton();
        await pasteButton.click();

        // Open button should now be enabled
        await expect(openButton).toBeEnabled();
    });

    test("Paste button handles clipboard with whitespace", async ({ page }) => {
        const clipboardURL = "  https://example.com/page  ";

        const context = await setupLinkTargetChooser(page);

        prepareGetResponse(page, kClipboardTextUrl, {
            data: clipboardURL,
        });

        const pasteButton = await context.urlEditor.getPasteButton();
        await pasteButton.click();

        // Should paste the URL as-is (trimming happens when checking if open button should be enabled)
        await expect(await context.urlEditor.getInput()).toHaveValue(
            clipboardURL,
        );
    });
});
