// Bloom's Assistant (BL-17639): a person talks with their own AI in a panel of Bloom, and it changes their
// books. The test is the AI, through a stand-in for its program (helpers/standInAi.ts), so no real AI runs.

import fs from "node:fs";
import Path from "node:path";
import { type Locator, type Page } from "@playwright/test";
import { expect, type IBloomApp, test } from "../fixtures/bloomTest";
import { apiGetJson } from "../helpers/api";
import {
    askAssistant,
    assistantMessages,
    assistantTab,
    assistantTitle,
    assistantUndoButton,
    closeAssistant,
    continueChatButton,
    downloadHelpersButton,
    messageBox,
    openAssistant,
    startAssistantAgain,
    startChattingButton,
    waitUntilAssistantIsIdle,
} from "../helpers/assistant";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    getContentPages,
    goToPage,
    groupTextBox,
    makeBasicBookWithText,
    typeInGroup,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import {
    readBookId,
    selectBook,
    waitForCollectionReady,
} from "../helpers/collection";
import {
    getFeatureStatus,
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    restartFromCollectionSettings,
    setCollectionSettingsCheckbox,
    showCollectionSettingsPage,
} from "../helpers/collectionSettings";
import { sayBookIsChanged } from "../helpers/externalProgram";
import { copyFolder } from "../helpers/folders";
import { restartWithStandInAi, type StandInAi } from "../helpers/standInAi";
import { getSavedExperimentalFeatures } from "../helpers/userSettings";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "assistant",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    // Bloom keeps the chats in its temp folder, so this keeps ours away from the developer's.
    tempFolderName: "temp",
});

const kAssistantToken = "assistant";
const kTextGroup = ".bloom-translationGroup";

const lockBar = (page: Page): Locator => page.getByTestId("book-lock-bar");

const textBox = (page: Page): Locator => groupTextBox(page, kTextGroup, "en");

const readHtml = (bookFolder: string): string =>
    fs.readFileSync(bookHtmlPath(bookFolder), "utf8");

// The stand-in of the Bloom that this worker has. After a failed test, a new worker has a new Bloom without one.
let standIn: StandInAi | undefined;

/** The AI of a Bloom in which the Assistant is turned on. Starts Bloom again if it has none yet. */
async function getStandIn(bloomApp: IBloomApp): Promise<StandInAi> {
    if (!standIn) {
        standIn = await restartWithStandInAi(bloomApp, [kAssistantToken]);
        await waitForCollectionReady(bloomApp.page);
    }
    return standIn;
}

/** Make a book with this title and leave its page of text open in the Edit tab. Returns its folder. */
async function makeBookAndOpenItsText(
    page: Page,
    title: string,
): Promise<{ folder: string; pageId: string }> {
    const folder = await makeBasicBookWithText(page, title);
    const pageId = (await getContentPages(page))[0].id;
    await goToPage(page, pageId);
    return { folder, pageId };
}

/** Change a text of the book on the disk, as the AI does. */
function changeText(bookFolder: string, from: string, to: string): void {
    const html = readHtml(bookFolder);
    expect(html).toContain(from);
    fs.writeFileSync(bookHtmlPath(bookFolder), html.replaceAll(from, to));
}

/** Ask for something, and have the AI answer that it is done. */
async function askAndAnswer(
    page: Page,
    ai: StandInAi,
    text: string,
    answer: string,
): Promise<string> {
    await askAssistant(page, text);
    const request = await ai.waitForRequest();
    ai.say(answer);
    ai.endTurn();
    await expect(assistantMessages(page)).toContainText(
        answer.split("\n").at(-1)!,
    );
    await waitUntilAssistantIsIdle(page);
    return request;
}

test("a person turns the Assistant on, and their AI hears nothing before their first request, which says where they are in Bloom", async ({
    page,
    bloomApp,
}) => {
    expect((await getFeatureStatus(page, "AiAssistant")).visible).toBe(false);
    await expect(assistantTab(page)).toBeHidden();

    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Experimental");
    await setCollectionSettingsCheckbox(page, "AI Assistant", true);
    await restartFromCollectionSettings(bloomApp);
    const features = await getSavedExperimentalFeatures(
        bloomApp.userSettingsDir,
    );
    expect(features).toEqual([kAssistantToken]);
    // Under --e2e Bloom does not take the saved features by itself.
    const ai = (standIn = await restartWithStandInAi(bloomApp, features));
    page = bloomApp.page;
    await waitForCollectionReady(page);
    await expect(assistantTab(page)).toBeVisible();

    const { folder, pageId } = await makeBookAndOpenItsText(page, "First Book");
    expect(ai.programs, "no AI runs while the panel is closed").toEqual([]);
    expect(ai.timesAskedForAccount).toBe(0);

    await openAssistant(page);
    await expect
        .poll(() => ai.programs.length, {
            message: "Bloom did not start the AI program for the chat",
        })
        .toBe(1);
    expect(ai.requests, "the person pays for whatever the AI gets").toEqual([]);

    const request = await askAndAnswer(
        page,
        ai,
        "What is this page about?",
        "<!--name:About the first book-->\nIt is about the First Book.",
    );

    expect(request).toMatch(/What is this page about\?$/);
    expect(request).toContain(
        `[In Bloom now: tab edit; selected book ${folder}; open page "2", id ${pageId}]`,
    );
    await expect(assistantTitle(page)).toHaveText("About the first book");
    await switchTab(page, "collection");
    expect(
        await askAndAnswer(page, ai, "And this book?", "It is short."),
    ).toContain(`[In Bloom now: tab collection; selected book ${folder}]`);
});

test("the AI changes the open book, and Undo puts it back", async ({
    bloomApp,
}) => {
    const ai = await getStandIn(bloomApp);
    const page = bloomApp.page;
    const { folder } = await makeBookAndOpenItsText(page, "Undone Book");
    await typeInGroup(page, kTextGroup, "en", "Typed by the person");
    await openAssistant(page);

    await askAssistant(page, "Make it better");
    await ai.waitForRequest();
    const locked = await ai.lock(page, folder);
    await expect(lockBar(page)).toBeVisible();
    await ai.recordSnapshot("take", bloomApp.collectionDir);
    changeText(locked, "Typed by the person", "Written by the AI");
    await sayBookIsChanged(page, readBookId(locked));
    await ai.recordSnapshot("done", bloomApp.collectionDir);

    await expect(lockBar(page)).toBeHidden();
    await expect(textBox(page)).toHaveText("Written by the AI");
    ai.say("It is better now.");
    ai.endTurn();

    // For a saved transcript, Bloom keeps a picture of the page at the end of the round.
    await expect
        .poll(async () => {
            const { messages } = await apiGetJson<{
                messages: { text: string; pagePicture?: string }[];
            }>(page, "aiChat/conversation");
            return messages
                .filter((m) => m.pagePicture && fs.existsSync(m.pagePicture))
                .map((m) => m.text);
        })
        .toEqual(["It is better now."]);

    await assistantUndoButton(page).click();

    await expect(assistantMessages(page)).toContainText("Undone");
    await waitForEditTabSettled(page);
    await expect(textBox(page)).toHaveText("Typed by the person");
    await switchTab(page, "collection");
    expect(readHtml(locked)).toContain("Typed by the person");
    expect(readHtml(locked)).not.toContain("Written by the AI");
});

test("Undo of a copy with the id of the selected book says so, and works when another book is selected", async ({
    bloomApp,
}) => {
    const ai = await getStandIn(bloomApp);
    const page = bloomApp.page;
    const other = await makeBasicBookWithText(page, "Another Book");
    const { folder } = await makeBookAndOpenItsText(page, "Copied Book");
    await openAssistant(page);

    await askAssistant(page, "Copy this book");
    await ai.waitForRequest();
    await ai.recordSnapshot("take", bloomApp.collectionDir);
    const copy = `${folder} copy`;
    copyFolder(folder, copy);
    await ai.recordSnapshot("done", bloomApp.collectionDir);
    ai.say("There is a copy now.");
    ai.endTurn();

    await assistantUndoButton(page).click();

    await expect(assistantMessages(page)).toContainText(
        "one of the books is a copy of the book that is selected in Bloom",
    );
    expect(fs.existsSync(copy)).toBe(true);
    await switchTab(page, "collection");
    await selectBook(page, other);
    await assistantUndoButton(page).click();
    await expect(assistantUndoButton(page)).toBeHidden();
    await expect.poll(() => fs.existsSync(copy)).toBe(false);
    expect(fs.existsSync(folder)).toBe(true);
});

for (const obeys of [true, false])
    test(`the person stops an AI that has the open book locked, and Bloom keeps what the files say${obeys ? "" : ", also when the AI does not listen"}`, async ({
        bloomApp,
    }) => {
        const ai = await getStandIn(bloomApp);
        const page = bloomApp.page;
        const title = obeys ? "Stopped Book" : "Stubborn Book";
        const { folder } = await makeBookAndOpenItsText(page, title);
        await typeInGroup(page, kTextGroup, "en", "Before the AI");
        await openAssistant(page);
        await askAssistant(page, "Change everything");
        await ai.waitForRequest();
        const locked = await ai.lock(page, folder);
        await ai.recordSnapshot("take", bloomApp.collectionDir);
        changeText(locked, "Before the AI", "Half of a change");
        const { timesStopped, program } = ai;
        const stop = lockBar(page).getByRole("button");
        await expect(stop).toHaveText("Stop");

        await stop.click();

        await expect.poll(() => ai.timesStopped).toBe(timesStopped + 1);
        await expect(lockBar(page)).toBeVisible();
        if (obeys) ai.endTurn();
        else await expect.poll(() => program.hasEnded).toBe(true);
        await expect(lockBar(page)).toBeHidden();
        await expect(assistantMessages(page)).toContainText(
            `I stopped before I was done, so "${Path.basename(locked)}" has only part of the change.`,
        );
        await waitForEditTabSettled(page);
        await expect(textBox(page)).toHaveText("Half of a change");

        // Leaving the page saves the book as Bloom has it.
        await switchTab(page, "collection");
        expect(readHtml(locked)).toContain("Half of a change");
        expect(readHtml(locked)).not.toContain("Before the AI");
        await switchTab(page, "edit");
        await waitForEditTabSettled(page);
        await typeInGroup(page, kTextGroup, "en", "Half of a change, and me");
        await switchTab(page, "collection");
        expect(readHtml(locked)).toContain("Half of a change, and me");

        if (obeys) return;
        await startAssistantAgain(page);
        await expect.poll(() => ai.program !== program).toBe(true);
        await askAndAnswer(page, ai, "Are you there?", "I am.");
    });

test("opening another book starts a new chat, from which the person can continue the one before", async ({
    bloomApp,
}) => {
    const ai = await getStandIn(bloomApp);
    const page = bloomApp.page;
    const other = await makeBasicBookWithText(page, "Night Book");
    await makeBookAndOpenItsText(page, "Day Book");
    await openAssistant(page);
    await askAndAnswer(
        page,
        ai,
        "Make it landscape",
        "<!--name:Landscape-->\nIt is landscape now.",
    );

    await switchTab(page, "collection");
    await selectBook(page, other);
    await switchTab(page, "edit");

    await expect(continueChatButton(page)).toHaveText("Continue “Landscape”");
    await expect(assistantMessages(page)).not.toContainText(
        "Make it landscape",
    );
    await continueChatButton(page).click();
    await expect(assistantTitle(page)).toHaveText("Landscape");
    await expect(assistantMessages(page)).toContainText("Make it landscape");
    await expect(continueChatButton(page)).toBeHidden();
    await askAndAnswer(page, ai, "This one too", "Done as well.");
});

test("a chat is still there after Bloom restarts, and goes on", async ({
    bloomApp,
}) => {
    const ai = await getStandIn(bloomApp);
    await openAssistant(bloomApp.page);
    await askAndAnswer(
        bloomApp.page,
        ai,
        "Remember the blue cat",
        "<!--name:The blue cat-->\nI will.",
    );
    const programsBefore = ai.programs.length;

    const page = await bloomApp.quitAndRestart();
    await waitForCollectionReady(page);
    await expect(assistantTab(page)).toBeVisible();
    expect(ai.programs.length, "the panel is closed").toBe(programsBefore);
    await openAssistant(page);

    await expect(assistantTitle(page)).toHaveText("The blue cat");
    await expect(assistantMessages(page)).toContainText(
        "Remember the blue cat",
    );
    await expect(assistantMessages(page)).toContainText("I will.");
    await expect.poll(() => ai.programs.length).toBe(programsBefore + 1);
    expect(ai.program.arguments).toContain("--resume");
    expect(ai.requests).toEqual([]);
    expect(
        await askAndAnswer(page, ai, "And the red dog", "That too."),
    ).toContain("I have opened this chat again");
});

test("without the programs that the Assistant needs, the person sees only its settings, also when they go during a chat", async ({
    bloomApp,
}) => {
    // The next test gets a Bloom with the programs.
    standIn = undefined;
    const parent = Path.join(Path.dirname(bloomApp.userSettingsDir), "helpers");
    fs.mkdirSync(parent);
    const { folder } = JSON.parse(
        fs.readFileSync(
            new URL(
                "../../../DistFiles/assistant-programs.json",
                import.meta.url,
            ),
            "utf8",
        ),
    ) as { folder: string };
    // A link to the developer's own, which stay as they are.
    const programs = Path.join(parent, folder);
    const putInPlace = () =>
        fs.symlinkSync(
            Path.join(process.env.LOCALAPPDATA!, "SIL", "Bloom", folder),
            programs,
            "junction",
        );
    const ai = await restartWithStandInAi(bloomApp, [kAssistantToken], {
        BLOOM_E2E_ASSISTANT_PROGRAMS: parent,
    });
    const page = bloomApp.page;
    await waitForCollectionReady(page);

    await assistantTab(page).click();
    await expect(downloadHelpersButton(page)).toBeVisible();
    await expect(startChattingButton(page)).toBeDisabled();
    await expect(messageBox(page)).toBeHidden();
    expect(ai.programs).toEqual([]);

    // Bloom looks again each time the panel opens.
    await closeAssistant(page);
    putInPlace();
    await openAssistant(page);
    await askAndAnswer(page, ai, "Hello", "Hello to you.");

    fs.rmdirSync(programs);
    await messageBox(page).fill("Are you there?");
    await messageBox(page).press("Enter");
    await expect(downloadHelpersButton(page)).toBeVisible();
    await expect(startChattingButton(page)).toBeDisabled();
    await expect(messageBox(page)).toBeHidden();
    expect(ai.requests).toEqual([]);

    await closeAssistant(page);
    putInPlace();
    await assistantTab(page).click();
    await expect(messageBox(page)).toHaveValue("Are you there?");
    // Whatever deletes the temp folder must not follow the link.
    fs.rmdirSync(programs);
});
