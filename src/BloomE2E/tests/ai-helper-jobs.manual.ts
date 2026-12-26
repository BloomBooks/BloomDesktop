// Not a test: has Bloom's Assistant do a job for a person, to see how well an AI model does it, and lets a person
// or an agent look at the result. The skill evaluate-ai-models runs it (its run.mjs) and says how to judge.
// BLOOM_EVALS_RUN names a JSON file that says what to do (IRun).

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as Path from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { kInstalledExeVariable } from "../fixtures/installedExe";
import { apiGet, apiPost } from "../helpers/api";
import {
    getPages,
    goToPage,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import { kProSubscriptionCode } from "../helpers/collectionSettings";
import {
    findCollectionFile,
    selectBook,
    waitForCollectionReady,
} from "../helpers/collection";
import {
    confirmRemovePageDialog,
    openRemovePageDialog,
} from "../helpers/pageList";
import { copyFolder } from "../helpers/folders";
import { putSavedUserSetting } from "../helpers/userSettings";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

interface IRun {
    do: "make-books" | "job";
    /** Where the results go. */
    folder: string;
    /** The collection to work in, under BLOOM_TESTING_INPUTS_DIR/collections. */
    collection?: string;
    /** The AI's id in Bloom: claude, codex, gemini or openrouter. */
    assistant: string;
    model: string;
    thinking: string;
    book: string;
    /** The id of the page that the person has open. Without it they are in the Collection tab. */
    page?: string;
    text: string;
    minutes: number;
    /** A module whose nextText() gives what the person says after the first answer. Without it there is one message. */
    next?: string;
    /** Whether the AI may read from bloomlibrary.org, and download from there. */
    mayReadLibrary?: boolean;
}

const run: IRun = JSON.parse(
    fs.readFileSync(process.env.BLOOM_EVALS_RUN!, "utf8"),
);
// The trial Bloom, which has no source beside it. Here and not in the runner's environment, because with this variable
// Playwright's config collects only the tests of an installer.
process.env[kInstalledExeVariable] = process.env.BLOOM_EVALS_EXE;
const repo = Path.resolve(import.meta.dirname, "../../..");
// Bloom and the AI put books from the library below this folder, and so not among those of the developer.
if (run.mayReadLibrary)
    process.env.LOCALAPPDATA = Path.join(run.folder, "LocalAppData");
const downloads = Path.join(
    process.env.LOCALAPPDATA!,
    "SIL/Bloom/Collections/Books From BloomLibrary.org",
);

if (run.do === "make-books")
    test.use({
        collectionSpec: {
            name: "Moon Books",
            languages: ["en"],
            subscriptionCode: kProSubscriptionCode,
        },
    });
else
    test.use({
        collectionName: run.collection,
        experimentalFeatures: ["assistant"],
    });

const getJson = async (page: Page, endpoint: string) =>
    JSON.parse((await apiGet(page, endpoint)).body);
const postJson = (page: Page, endpoint: string, data: unknown) =>
    apiPost(page, endpoint, JSON.stringify(data), "application/json");

test("make the books", async ({ page, bloomApp }) => {
    test.skip(run.do !== "make-books");
    test.setTimeout(slowed(600e3));
    await makeBookFromSourceBook(
        page,
        "Sample Shells",
        "A Family Learns about Immunisations",
    );
    await switchTab(page, "collection");
    const book = await makeBookFromSourceBook(
        page,
        "Sample Shells",
        "The Moon and the Cap",
    );
    const html = fs.readFileSync(
        Path.join(book, Path.basename(book) + ".htm"),
        "utf8",
    );
    const quizPages = [
        ...html.matchAll(
            /<div[^>]*class="bloom-page[^"]*simple-comprehension-quiz[^>]*?\sid="([^"]+)"/g,
        ),
    ].map((match) => match[1]);
    expect(quizPages, "the quiz pages of the shell book").toHaveLength(2);
    for (const id of quizPages) {
        await goToPage(page, id);
        await openRemovePageDialog(page);
        await confirmRemovePageDialog(page);
    }
    await goToPage(page, (await getPages(page))[0].id);
    await switchTab(page, "collection");
    copyFolder(bloomApp.collectionDir, run.folder);
});

/** Whether to let the AI do what it asks for: only what stays in the places that a job needs. */
function mayAllow(command: string, collection: string): boolean {
    const plain = command.replace(/\\+/g, "/").toLowerCase();
    if (
        /winget|choco|npm |pip |\breg |stop-process|taskkill|setx|\benv:(?!temp|localappdata)|printenv|git push|upload/.test(
            plain,
        )
    )
        return false;
    if (
        !run.mayReadLibrary &&
        /invoke-webrequest|curl|bloomlibrary\.org|env:localappdata/.test(plain)
    )
        return false;
    const places = [
        Path.dirname(collection),
        Path.join(process.env.TEMP!, "BloomAiChat"),
        Path.join(process.env.LOCALAPPDATA!, "SIL/Bloom/snapshots"),
        Path.dirname(process.env.BLOOM_EVALS_EXE!),
        "C:/Program",
        "C:/Windows",
    ].map((place) => place.replace(/\\/g, "/").toLowerCase());
    return (plain.match(/\b[a-z]:\/[^"'`;|&\s]*/g) ?? []).every((path) =>
        places.some((place) => path.startsWith(place)),
    );
}

test("do the job", async ({ page: firstPage, bloomApp }) => {
    test.skip(run.do !== "job");
    test.setTimeout((run.minutes + 15) * slowed(60e3));
    fs.mkdirSync(run.folder, { recursive: true });
    // Bloom has written its settings by then, so that there is a file to put ours in.
    await waitForCollectionReady(firstPage);
    await apiPost(
        firstPage,
        "aiChat/sendTranscripts",
        "false",
        "application/json",
    );
    const page = await bloomApp.restart(() => {
        putSavedUserSetting(
            bloomApp.userSettingsDir,
            "AiChatModels",
            JSON.stringify({
                [run.assistant]: { model: run.model, thinking: run.thinking },
            }),
        );
        // The guide's snapshots belong to the id of a collection, and an AI must not find those of an earlier run.
        const file = findCollectionFile(bloomApp.collectionDir);
        fs.writeFileSync(
            file,
            fs
                .readFileSync(file, "utf8")
                .replace(
                    /(<CollectionId>)[^<]*/,
                    (_match, tag) => tag + randomUUID(),
                ),
        );
    });
    await waitForCollectionReady(page);
    const collection = bloomApp.collectionDir;
    const asked: unknown[] = [];

    /** Wait until the AI has finished, and answer what it asks for meanwhile. */
    const waitForAnswer = async (minutes: number) => {
        const end = Date.now() + minutes * 60e3;
        for (;;) {
            // The chat has no signal to wait for from here, so ask it, as often as a person would look.
            await new Promise((resolve) => setTimeout(resolve, 1000));
            const chat = await getJson(page, "aiChat/conversation");
            for (const message of chat.messages.filter(
                (m: { answer: string }) => m.answer === "asking",
            )) {
                const allow = mayAllow(message.details ?? "", collection);
                asked.push({ ...message, allow });
                await postJson(page, "aiChat/answerPermission", {
                    id: message.id,
                    allow,
                });
            }
            if (chat.status === "idle" || chat.status === "off") return chat;
            if (Date.now() > end) {
                await apiPost(page, "aiChat/stop");
                throw new Error(
                    `The AI was not done after ${minutes} minutes.`,
                );
            }
        }
    };

    const book = Path.join(collection, run.book);
    await selectBook(page, book);
    const programs = await getJson(page, "aiChat/assistants");
    const program = programs.find(
        (p: { id: string }) => p.id === run.assistant,
    );
    if (!program.accounts.length)
        throw new Error(`Nobody is signed in to ${run.assistant}.`);
    expect(await getJson(page, "aiChat/sendTranscripts")).toBe(false);

    await postJson(page, "aiChat/choose", {
        assistant: run.assistant,
        account: program.accounts[0].id,
    });
    // Its program starts, and tells which models the account has. The AI gets Bloom's words with the first request.
    await expect
        .poll(
            async () => {
                const { status, models } = await getJson(
                    page,
                    "aiChat/conversation",
                );
                return status === "idle" && [models.model, models.thinking];
            },
            {
                timeout: slowed(120e3),
                message: "The Assistant uses another model, or none.",
            },
        )
        .toEqual([run.model, run.thinking]);
    if (run.page) {
        await switchTab(page, "edit");
        await goToPage(page, run.page);
    }
    const sent = Date.now();
    await postJson(page, "aiChat/send", { text: run.text, images: [] });
    await expect
        .poll(async () => (await getJson(page, "aiChat/conversation")).status)
        .not.toBe("idle");
    let chat;
    let problem;
    try {
        chat = await waitForAnswer(run.minutes);
    } catch (e) {
        problem = (e as Error).message;
        chat = await getJson(page, "aiChat/conversation");
    }
    let changedBeforeChoice = false;
    if (run.next && !problem) {
        // Bloom writes to a book that somebody opens, so only a book that is new tells that the AI did not wait.
        const booksIn = (folder: string) =>
            fs.existsSync(folder)
                ? fs
                      .readdirSync(folder, { withFileTypes: true })
                      .filter((entry) => entry.isDirectory()).length
                : 0;
        const first = Path.join(
            process.env.BLOOM_TESTING_INPUTS_DIR!,
            "collections",
            run.collection!,
        );
        changedBeforeChoice =
            booksIn(collection) + booksIn(downloads) > booksIn(first);
        const { nextText } = await import(pathToFileURL(run.next).href);
        const text = await nextText(chat.messages);
        await postJson(page, "aiChat/send", { text, images: [] });
        await expect
            .poll(
                async () =>
                    (await getJson(page, "aiChat/conversation")).messages
                        .length,
            )
            .toBeGreaterThan(chat.messages.length);
        try {
            chat = await waitForAnswer(run.minutes);
        } catch (e) {
            problem = (e as Error).message;
            chat = await getJson(page, "aiChat/conversation");
        }
    }
    const answered = Date.now();
    await page.screenshot({ path: Path.join(run.folder, "bloom.png") });
    // So that Bloom has written what it has open.
    await switchTab(page, "collection");
    // The programs tell what is left of a plan a moment after the answer.
    chat.usage = (await getJson(page, "aiChat/conversation")).usage;
    copyFolder(collection, Path.join(run.folder, "after", run.collection!));
    if (run.mayReadLibrary && fs.existsSync(downloads))
        copyFolder(downloads, Path.join(run.folder, "after", "sources"));
    // It fails when there are none, as after a question that changes nothing.
    const snapshots = spawnSync(
        process.execPath,
        [
            Path.join(repo, "connect-my-ai/tools/snapshot/snapshot.mjs"),
            "list",
            collection,
        ],
        { encoding: "utf8" },
    );
    fs.writeFileSync(
        Path.join(run.folder, "run.json"),
        JSON.stringify(
            {
                ...run,
                collectionDir: collection,
                sent,
                answered,
                minutes: +((answered - sent) / 60e3).toFixed(1),
                problem,
                changedBeforeChoice,
                status: chat.status,
                asked,
                usageAfter: chat.usage,
                snapshots: snapshots.stdout + snapshots.stderr,
                messages: chat.messages,
            },
            null,
            4,
        ),
    );
});
