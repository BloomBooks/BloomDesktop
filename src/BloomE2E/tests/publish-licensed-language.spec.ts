// A book whose copyright holder has licensed it only for some languages can be published in one of
// those languages, once the languages that it is not licensed for are left out. Automates the
// manual test "Publish Authorized Licensed Language" (Test Case ID 621).
//
// Such a book carries <meta name="bloom-licensed-content-id">, and Bloom's LicenseChecker asks
// https://content-licenses.bloomlibrary.org (a published spreadsheet) which languages that id may be
// published in. The manual case uses a SuperBible book (Ruth or Jonah), which the spreadsheet
// licenses for Eastern Lawa (lwl) and not for English; this test gives its own book the id of
// SuperBible Ruth, "kingstone.superbible.ruth", rather than copying a licensed book into the suite.
// The test therefore depends on the live license server and on that row of its spreadsheet, as
// Bloom itself does.
//
// The case's hint says that English must be unticked, or publishing fails. So the test first
// publishes with English ticked and checks that Bloom refuses it, which shows that the license
// check ran on this book, and then unticks English and checks that the book publishes.

import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import { readBookMeta, setBookMeta } from "../helpers/bookHtml";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    clickLanguage,
    closePublishProgressDialog,
    getLanguageRows,
    getLanguagesInBook,
    openPublishDestination,
    openBloomPubPreview,
    stageBloomPub,
} from "../helpers/publish";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { slowed } from "../fixtures/slowMode";

const LICENSED = "lwl"; // Eastern Lawa, which the spreadsheet licenses SuperBible Ruth for
const UNLICENSED = "en"; // English, which it does not
const LICENSE_META = "bloom-licensed-content-id";
const LICENSED_CONTENT_ID = "kingstone.superbible.ruth";

const LICENSED_TEXT = "Ruth text in Eastern Lawa";
const UNLICENSED_TEXT = "Ruth text in English";

test.use({
    collectionSpec: {
        name: "publish-licensed-language",
        languages: [LICENSED, UNLICENSED],
    },
});

/** The progress dialog that PREVIEW and Save... show on the BloomPUB screen. */
function progressDialog(page: Page) {
    return page.locator(".MuiDialog-root.progress-dialog");
}

/** The error messages that the progress dialog is showing, one string each. */
async function getProgressErrors(page: Page): Promise<string[]> {
    return progressDialog(page)
        .locator(".progress-messages span.Error")
        .allInnerTexts();
}

/** The BloomPUB screen's Save... button, which is what publishes the book to a file. */
async function saveButton(page: Page) {
    const label = await getUiString(page, "PublishTab.Save", "Save...");
    return page.getByRole("button", { name: label, exact: true });
}

/**
 * The words of the "not licensed" message that come before the language names, in the UI
 * language. Bloom fills {0} with the names of the languages that the book is not licensed for.
 */
async function unlicensedMessageStart(page: Page): Promise<string> {
    const template = await getUiString(
        page,
        "PublishTab.Android.UnlicensedLanguages",
        "The copyright holder of this book has not licensed it for publishing in {0}. Please contact the copyright holder to learn more about licensing.",
    );
    return template.substring(0, template.indexOf("{0}"));
}

/** Tick or untick one language in the Text Languages list, and wait until Bloom has recorded it. */
async function setTextLanguagePublished(
    page: Page,
    code: string,
    name: string,
    ticked: boolean,
): Promise<void> {
    const isTicked = async () =>
        (await getLanguageRows(page, "text")).find((r) => r.name === name)
            ?.checked;
    if ((await isTicked()) !== ticked) await clickLanguage(page, "text", name);
    await expect.poll(isTicked, { timeout: slowed(30000) }).toBe(ticked);
    await expect
        .poll(
            async () =>
                (await getLanguagesInBook(page)).find((l) => l.code === code)
                    ?.includeText,
            {
                timeout: slowed(30000),
                message: `Bloom never recorded ${name} as ${ticked ? "" : "not "}published.`,
            },
        )
        .toBe(ticked);
}

/** The text of every language box in the staged BloomPUB's .htm, by language tag. */
async function readStagedTexts(
    page: Page,
): Promise<{ lang: string; text: string }[]> {
    const folder = await stageBloomPub(page);
    const htm = fs
        .readdirSync(folder)
        .filter((name) => name.toLowerCase().endsWith(".htm"));
    if (htm.length !== 1)
        throw new Error(
            `Expected one .htm in the staged BloomPUB at ${folder}, found ${htm.length}: ${htm.join(", ")}.`,
        );
    const html = fs.readFileSync(Path.join(folder, htm[0]), "utf8");
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return [...dom.querySelectorAll(".bloom-page .bloom-editable")]
            .map((box) => ({
                lang: box.getAttribute("lang") ?? "",
                text: (box.textContent ?? "").trim(),
            }))
            .filter((box) => box.text !== "");
    }, html);
}

test("a licensed book publishes in a language it is licensed for, once English is unticked [Test Case ID 621]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));

    const bookFolder = await step(
        "Make a book with a page of text in Eastern Lawa and in English",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 1, "Basic Book");
            const contentPages = await getContentPages(page);
            await goToPage(page, contentPages[contentPages.length - 1].id);
            await setContentLanguages(page, [LICENSED, UNLICENSED]);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                LICENSED,
                LICENSED_TEXT,
            );
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                UNLICENSED,
                UNLICENSED_TEXT,
            );
            // Back to Eastern Lawa alone, so the book does not require English and the Text
            // Languages list lets it be left out.
            await setContentLanguages(page, [LICENSED]);
            // Leaving the page is what makes Bloom save it.
            await goToPage(page, (await getPages(page))[0].id);
            return folder;
        },
    );
    if (!bookFolder) throw new Error("No book was made.");

    const shell = await step(
        "Give the book the license id of SuperBible Ruth",
        async () => {
            // Bloom writes the book over any change made while it runs, so the meta goes in while
            // Bloom is stopped.
            await switchTab(page, "collection");
            const restarted = await bloomApp.restart(() =>
                setBookMeta(bookFolder, LICENSE_META, LICENSED_CONTENT_ID),
            );
            if (!restarted)
                throw new Error("Bloom did not come back after the restart.");
            await selectBook(restarted, bookFolder);
            return restarted;
        },
    );
    if (!shell) throw new Error("Bloom did not come back after the restart.");

    const names = await step(
        "Open the BloomPUB screen with English ticked",
        async () => {
            await openPublishDestination(shell, "BloomPUB");
            const languages = await getLanguagesInBook(shell);
            const licensed = languages.find((l) => l.code === LICENSED);
            const unlicensed = languages.find((l) => l.code === UNLICENSED);
            if (!licensed || !unlicensed)
                throw new Error(
                    `test setup: the book should have text in ${LICENSED} and ${UNLICENSED}; Bloom lists ${JSON.stringify(languages)}.`,
                );
            expect(
                unlicensed.required,
                "test setup: the book should not require English",
            ).toBe(false);
            expect(
                readBookMeta(bookFolder, LICENSE_META),
                "test setup: the book should still carry its license id once Publish has brought it up to date",
            ).toBe(LICENSED_CONTENT_ID);
            await setTextLanguagePublished(
                shell,
                UNLICENSED,
                unlicensed.name,
                true,
            );
            return { licensed: licensed.name, unlicensed: unlicensed.name };
        },
    );
    if (!names) throw new Error("The language names were not read.");

    await step(
        "Preview with English ticked, and see Bloom refuse to publish it",
        async () => {
            await shell.locator('[aria-label="refresh preview"]').click();
            const messageStart = await unlicensedMessageStart(shell);
            await expect
                .poll(
                    async () => (await getProgressErrors(shell)).join(" | "),
                    {
                        timeout: slowed(120000),
                        message:
                            "The BloomPUB screen never said that the book is not licensed for English. " +
                            "If it published instead, the license check did not run on this book.",
                    },
                )
                .toContain(messageStart);
            const refusal = (await getProgressErrors(shell)).find((m) =>
                m.includes(messageStart),
            )!;
            expect(
                refusal,
                "The refusal should name English, the language the book is not licensed for",
            ).toContain(names.unlicensed);
            expect(
                refusal,
                "The refusal should not name Eastern Lawa, which the book is licensed for",
            ).not.toContain(names.licensed);
            await closePublishProgressDialog(shell, "BloomPUB");
            await expect(
                await saveButton(shell),
                "Save... should be disabled while the book is not licensed for every language ticked",
            ).toBeDisabled();
        },
    );

    await step("Untick English", async () => {
        await setTextLanguagePublished(
            shell,
            UNLICENSED,
            names.unlicensed,
            false,
        );
    });

    await step(
        "Preview with only Eastern Lawa ticked, and see the book publish",
        async () => {
            // The preview shows only once Bloom has made the BloomPUB, which it does only when
            // the book is licensed for every language ticked (PublishApi.MakeBloomPubForPreview).
            await openBloomPubPreview(shell);
            expect(
                await getProgressErrors(shell),
                "Publishing in Eastern Lawa alone should raise no error",
            ).toEqual([]);
            await closePublishProgressDialog(shell, "BloomPUB");
            await expect(
                await saveButton(shell),
                "Save... should be enabled once the book is licensed for every language ticked",
            ).toBeEnabled({ timeout: slowed(30000) });

            // Staging makes the BloomPUB again, with the same license check, from the languages
            // that Bloom recorded; it fails if the check refuses.
            const staged = await readStagedTexts(shell);
            expect(
                staged,
                "The BloomPUB should carry the Eastern Lawa text",
            ).toContainEqual({ lang: LICENSED, text: LICENSED_TEXT });
            expect(
                staged.filter((t) => t.text === UNLICENSED_TEXT),
                "The BloomPUB should not carry the English text",
            ).toEqual([]);
        },
    );
});
