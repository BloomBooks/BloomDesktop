// Tests of the dialog that the "Use my own AI" button opens. They mount the button, because the
// harness cannot give the dialog its closeDialog function.

import { expect, Page, test } from "../../../component-tester/playwrightTest";
import {
    prepareGetResponse,
    preparePostReceiver,
} from "../../../component-tester/apiInterceptors";
import { setTestComponent } from "../../../component-tester/setTestComponent";

const kWords = "Please help me work on my books. Token abc123.";

// Open the dialog. Returns a receiver for what the dialog posts when the person gives up on it, and
// the texts that have been copied, which grows with each copy.
async function openDialog(page: Page) {
    prepareGetResponse(page, "**/external/connect-my-ai?waiting=true", {
        words: kWords,
        token: "abc123",
    });
    const gaveUp = preparePostReceiver<{ stopWaitingFor: string }>(
        page,
        "**/external/connect-my-ai",
    );
    const copiedTexts: string[] = [];
    await page.route("**/common/clipboardText", async (route) => {
        copiedTexts.push(route.request().postDataJSON().text);
        await route.fulfill({ status: 200, body: "OK" });
    });
    await setTestComponent(
        page,
        "../TopBar/workspaceTopRightControls/ConnectMyAiButton",
        "ConnectMyAiButton",
        {},
    );
    await page.getByRole("button", { name: "Use my own AI" }).click();
    await expect(page.getByTestId("connect-my-ai-words")).toHaveText(kWords);
    return { gaveUp, copiedTexts };
}

// Find a button by its exact name.
function button(page: Page, name: string) {
    return page.getByRole("button", { name, exact: true });
}

// Give the page the event that Bloom sends when the AI calls. The harness makes no websocket, so we
// hand it to the same WebSocketManager module that the dialog has loaded.
async function sendAiConnected(page: Page) {
    await page.evaluate(async () => {
        const url = performance
            .getEntriesByType("resource")
            .map((entry) => entry.name)
            .find((name) => name.includes("/utils/WebSocketManager.ts"));
        const manager = (await import(url!)).default;
        manager.mockSend("connectMyAi", {
            clientContext: "connectMyAi",
            id: "aiConnected",
        });
    });
}

test.describe("ConnectMyAiDialog", () => {
    test("before Copy, does not say that it is waiting", async ({ page }) => {
        const { gaveUp } = await openDialog(page);

        await expect(button(page, "Copy")).toBeVisible();
        await expect(button(page, "Close").last()).toBeVisible();
        await expect(page.getByRole("status")).toHaveCount(0);
        await expect(button(page, "Cancel")).toHaveCount(0);
        expect(gaveUp.wasCalled()).toBe(false);
    });

    test("after Copy, waits, copies again, and Cancel gives up", async ({
        page,
    }) => {
        const { gaveUp, copiedTexts } = await openDialog(page);

        await button(page, "Copy").click();
        await expect(page.getByRole("status")).toContainText(
            "Waiting to hear from your AI",
        );
        await expect.poll(() => copiedTexts).toEqual([kWords]);

        await button(page, "Copy again").click();
        await expect.poll(() => copiedTexts).toEqual([kWords, kWords]);
        await expect(page.getByRole("status")).toContainText(
            "Waiting to hear from your AI",
        );
        expect(gaveUp.wasCalled()).toBe(false);

        await button(page, "Cancel").click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        expect(await gaveUp.getData()).toEqual({ stopWaitingFor: "abc123" });
    });

    for (const copyFirst of [true, false]) {
        test(`closes when the AI connects ${copyFirst ? "after" : "before"} Copy is clicked`, async ({
            page,
        }) => {
            const { gaveUp } = await openDialog(page);
            if (copyFirst) {
                await button(page, "Copy").click();
                await expect(page.getByRole("status")).toBeVisible();
            }

            await sendAiConnected(page);

            await expect(page.getByRole("dialog")).toHaveCount(0);
            expect(gaveUp.wasCalled()).toBe(false);

            // It can be opened again, and starts afresh.
            await button(page, "Use my own AI").click();
            await expect(button(page, "Copy")).toBeVisible();
            await expect(page.getByRole("status")).toHaveCount(0);
        });
    }
});
