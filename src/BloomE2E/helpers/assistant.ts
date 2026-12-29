// Bloom's Assistant, the panel in which a person talks with their own AI (react_components/aiChat). See
// helpers/standInAi.ts for the AI of a test.

import { expect, type Locator, type Page } from "@playwright/test";

/** The tab at the right of Bloom's window that opens and closes the panel. */
export const assistantTab = (page: Page): Locator =>
    page.getByTestId("assistant-tab");

/** The messages of the chat that shows. */
export const assistantMessages = (page: Page): Locator =>
    page.getByTestId("ai-chat-messages");

/** The button that undoes the AI's latest work. */
export const assistantUndoButton = (page: Page): Locator =>
    page.getByTestId("ai-chat-undo");

/** The name of the chat that shows, or "Assistant" for a new one. */
export const assistantTitle = (page: Page): Locator =>
    page.getByTestId("ai-chat-title");

/** The button on a new chat that Bloom started by itself, which goes back to the chat before it. */
export const continueChatButton = (page: Page): Locator =>
    page.getByTestId("ai-chat-continue");

export const messageBox = (page: Page): Locator =>
    page.getByTestId("ai-chat-input");

/** The button that leaves the set-up for the chat, disabled while something is missing. */
export const startChattingButton = (page: Page): Locator =>
    page.getByTestId("ai-chat-start");

/** The button that downloads the programs that the Assistant needs, which is there only while they are missing. */
export const downloadHelpersButton = (page: Page): Locator =>
    page.getByTestId("ai-chat-download-helpers");

/**
 * Open the panel, if it is closed, and see to it that it shows a chat with Claude, choosing Claude as a person does when no
 * AI has been chosen. The programs that the Assistant needs must be on this computer (build/get-assistant-programs.mjs).
 */
export async function openAssistant(page: Page): Promise<void> {
    await expect(assistantTab(page)).toBeVisible();
    if ((await assistantTab(page).getAttribute("aria-expanded")) === "false")
        await assistantTab(page).click();
    const claude = page.getByTestId("ai-chat-card-claude").getByRole("radio");
    await expect(messageBox(page).or(claude)).toBeVisible();
    if (await claude.isVisible()) {
        await expect(claude, "nobody is signed in to Claude").toBeEnabled();
        await claude.click();
        await startChattingButton(page).click();
    }
    await expect(messageBox(page)).toBeVisible();
}

/** Close the panel, and wait until it has shrunk. */
export async function closeAssistant(page: Page): Promise<void> {
    await page
        .getByTestId("ai-chat-sidebar")
        .getByRole("button", { name: "Close", exact: true })
        .click();
    await expect(page.getByTestId("ai-chat-sidebar")).toHaveCount(0);
}

/** Type a request in the panel and send it with Enter. */
export async function askAssistant(page: Page, text: string): Promise<void> {
    await messageBox(page).fill(text);
    await messageBox(page).press("Enter");
    await expect(assistantMessages(page)).toContainText(text);
}

/** Press the button that starts the AI's program again after it has ended. */
export async function startAssistantAgain(page: Page): Promise<void> {
    await assistantMessages(page)
        .getByRole("button", { name: "Start again" })
        .click();
}

/** Wait until the AI does not work on a request anymore. */
export async function waitUntilAssistantIsIdle(page: Page): Promise<void> {
    await expect(
        page
            .getByTestId("ai-chat-sidebar")
            .getByRole("button", { name: "Stop", exact: true }),
    ).toBeHidden();
}
