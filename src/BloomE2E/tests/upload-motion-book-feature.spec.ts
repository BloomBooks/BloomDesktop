// The Motion Book row of Publish: Web, and what an upload tells Bloom Library about motion. A
// derivative of "The Moon and the Cap" has no motion, so the row is off and greyed out. Once
// motion is on for pages 1 and 2 and those pages have narration, the row is on. An upload with the
// row checked marks the book as a Motion Book on Bloom Library; one with it unchecked does not.
//
// Automates the manual test "Motion Feature Upload Behavior" (Test Case ID 175).
//
// Bloom Library shows its motion icon, and reads a book in landscape with pages that turn by
// themselves, for a book whose uploaded meta.json lists the "motion" feature (BookInfo.Features,
// which Book.UpdateMotionFeature works out for each upload from the book's motion and the row).
// So that is what the upload test checks; the website and its player are not driven here.
//
// The narration is setup, not a recording: a test has no microphone (see addNarration).
//
// The uploads go to dev.bloomlibrary.org for real, as the test account; see
// publish-web-accessible-feature.spec.ts, which this follows. The account's password comes from
// BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without it the upload test skips locally and fails on CI.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson, getUiString } from "../helpers/api";
import {
    deleteBooksUploadedBy,
    findBooksUploadedBy,
    getFeaturesOfUploadedBook,
    getLatestUploadBaseUrl,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    editablePageFrame,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromSourceBook,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    expectMissingRequirements,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import { addNarration, getNarrationSentences } from "../helpers/talkingBook";
import {
    enableToolForBook,
    expandTool,
    expandToolByHeader,
} from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "upload-motion-book-feature",
        languages: ["en"],
        // The Motion tool and the Motion Book feature need a Pro subscription or better. The
        // Test subscription, not a Pro one: Bloom refuses to upload under a Pro subscription
        // whose name does not match the signed-in account (BloomLibraryPublishModel).
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test.describe.configure({ mode: "serial" });

const SHELL_COLLECTION = "Sample Shells";
const SHELL_TITLE = "The Moon and the Cap";

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own.
const TITLE_PREFIX = "Upload Motion Feature";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

let login: IBloomLibraryLogin | undefined;

/** The Motion tool's "Enable motion on this page" check box. */
const kMotionCheckbox =
    ".ui-motionBody .enable-checkbox input[type='checkbox']";

/** The Motion Book row of a Publish screen's Features list, as a person sees it. */
interface IMotionBookRow {
    checked: boolean;
    enabled: boolean;
}

/**
 * The Motion Book check box of the Publish screen showing, found by what Bloom calls it in the UI
 * language.
 */
async function motionBookCheckbox(page: Page) {
    const label = await getUiString(
        page,
        "PublishTab.Android.MotionBookMode",
        "Motion Book",
    );
    return page.getByRole("checkbox", { name: label, exact: true });
}

async function getMotionBookRow(page: Page): Promise<IMotionBookRow> {
    const box = await motionBookCheckbox(page);
    await box.waitFor({ state: "attached", timeout: slowed(30000) });
    return { checked: await box.isChecked(), enabled: await box.isEnabled() };
}

/** Wait until the Motion Book row is as expected. */
async function expectMotionBookRow(
    page: Page,
    expected: IMotionBookRow,
    message: string,
): Promise<void> {
    await expect
        .poll(() => getMotionBookRow(page), { timeout: slowed(30000), message })
        .toEqual(expected);
}

/**
 * Open Publish: Web from another tab, wait until the screen has had Bloom's answers to the
 * requests its Motion Book row is drawn from, and then until the row is as expected.
 *
 * Until those answers come, the row is drawn from its defaults, which are off and greyed out
 * (PublishFeaturesGroup.tsx): the same row a book with no motion gets. Waiting for the answers
 * keeps a row that is still on its defaults from passing for a book with no motion; the caller
 * also asks Bloom for its own answer, which is the one the screen draws from.
 */
async function openWebScreenAndExpectMotionBookRow(
    page: Page,
    expected: IMotionBookRow,
    message: string,
): Promise<void> {
    const answerTo = (endpoint: string) =>
        page.waitForResponse(
            (response) =>
                response.request().method() === "GET" &&
                response.url().includes(endpoint),
            { timeout: slowed(60000) },
        );
    const answers = Promise.all([
        answerTo("publish/canHaveMotionMode"),
        answerTo("publish/motionBookMode"),
        answerTo("features/status?featureName=motion&"),
    ]);
    await openPublishToWeb(page);
    // Each answer whole, not just its headers.
    await Promise.all((await answers).map((response) => response.finished()));
    await expectMotionBookRow(page, expected, message);
}

/**
 * Turn motion on for a page the way the case says, with the Motion tool's "Enable motion on this
 * page", and wait until the page's picture has the start rectangle that makes it a page with
 * motion (HtmlDom.HasMotionPages). Opening the tool on a page with a picture may tick the box by
 * itself; a person then has nothing to click.
 */
async function enableMotionOnPage(page: Page, pageNumber: number) {
    const tool = await expandTool(page, "motion", kMotionCheckbox);
    const enable = tool.locator(kMotionCheckbox);
    if (!(await enable.isChecked())) await enable.click();
    await expect(
        enable,
        `"Enable motion on this page" should be checked on page ${pageNumber}.`,
    ).toBeChecked();
    await expect(
        editablePageFrame(page).locator(".bloom-canvas[data-initialrect]"),
        `With motion on, the picture of page ${pageNumber} should have a start rectangle.`,
    ).not.toHaveCount(0, { timeout: slowed(30000) });
}

/** Give a page narration in English, once the Talking Book tool has marked its sentences. */
async function narratePage(page: Page, bookFolder: string, pageNumber: number) {
    await expandToolByHeader(page, "talkingBook");
    await expect
        .poll(
            async () =>
                (await getNarrationSentences(page)).filter(
                    (s) => s.languageTag === "en",
                ).length,
            {
                timeout: slowed(60000),
                message: `The Talking Book tool never marked an English sentence on page ${pageNumber}.`,
            },
        )
        .toBeGreaterThan(0);
    await addNarration(page, bookFolder, "en");
}

/** Read the "motion" feature of the book this run uploaded last. */
async function uploadedMotionFeature(
    who: IBloomLibraryLogin,
): Promise<{ features: string[]; motion: boolean }> {
    const books = await findBooksUploadedBy(who, BOOK_TITLE);
    expect(
        books.map((book) => book.title),
        "The sandbox should have the one book this run uploaded.",
    ).toEqual([BOOK_TITLE]);
    const features = await getFeaturesOfUploadedBook(
        await getLatestUploadBaseUrl(books[0]),
    );
    return { features, motion: features.includes("motion") };
}

test.describe("Motion Book on Publish: Web", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("is greyed out for a derivative of The Moon and the Cap, and on once pages 1 and 2 have motion and narration [Test Case ID 175]", async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(600000));

        const shellFolder = await step(
            "Make a derivative of The Moon and the Cap",
            async () => {
                const folder = await makeBookFromSourceBook(
                    page,
                    SHELL_COLLECTION,
                    SHELL_TITLE,
                );
                // Before the title is typed: the title renames the book's folder.
                await enableToolForBook(page, folder, "motion");
                await goToPage(page, (await getPages(page))[0].id);
                await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
                return folder;
            },
        );
        if (!shellFolder) throw new Error("The derivative was never made.");

        await step(
            "Publish: Web shows Motion Book greyed out and off",
            async () => {
                await openWebScreenAndExpectMotionBookRow(
                    page,
                    { checked: false, enabled: false },
                    "With no page that has motion, the Motion Book row should be greyed out and off.",
                );
                expect(
                    await apiGetJson<boolean>(
                        page,
                        "publish/canHaveMotionMode",
                    ),
                    "Bloom should say that the derivative has no page with motion, which greys the row out.",
                ).toBe(false);
                // The row's defaults match what is expected here, so the row alone cannot show
                // that the screen drew it from Bloom's answers. It is disabled unless Bloom answers
                // canHaveMotionMode true, and a disabled row is drawn off whatever motionBookMode
                // says (PublishFeaturesGroup.tsx: forceDisabledValue). The screen had that answer
                // in full, and it is false, so the screen cannot draw the row any other way.
                // motionBookMode is what an upload follows (Book.UpdateMotionFeature): with no
                // motion, Bloom must not call the book a Motion Book either.
                expect(
                    await apiGetJson<boolean>(page, "publish/motionBookMode"),
                    "With no page that has motion, Bloom should not say the book is a Motion Book.",
                ).toBe(false);
            },
        );

        await step(
            "In Edit, turn on motion and add narration on pages 1 and 2",
            async () => {
                await switchTab(page, "edit");
                const bookFolder = await findBookFolder(page, BOOK_TITLE);
                const contentPages = await getContentPages(page);
                expect(
                    contentPages.length,
                    "Sanity check: The Moon and the Cap should have at least two content pages.",
                ).toBeGreaterThanOrEqual(2);
                for (const [index, contentPage] of contentPages
                    .slice(0, 2)
                    .entries()) {
                    await goToPage(page, contentPage.id);
                    await enableMotionOnPage(page, index + 1);
                    await narratePage(page, bookFolder, index + 1);
                }
                // Leave page 2, so that Bloom saves it.
                await goToPage(page, contentPages[0].id);
            },
        );

        await step("Publish: Web shows Motion Book checked", async () => {
            await openWebScreenAndExpectMotionBookRow(
                page,
                { checked: true, enabled: true },
                "With motion on pages 1 and 2, the Motion Book row should be enabled and checked.",
            );
            expect(
                await apiGetJson<boolean>(page, "publish/canHaveMotionMode"),
                "Sanity check: Bloom should say that the book has pages with motion.",
            ).toBe(true);
        });
    });

    test("an upload marks the book a Motion Book on Bloom Library only with Motion Book checked [Test Case ID 175]", async ({
        page,
        step,
    }) => {
        skipIfNoLibraryPassword();
        // Two real uploads.
        test.setTimeout(slowed(900000));
        const who = await signBloomIntoLibraryForReal(page);
        login = who;
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(who, TITLE_PREFIX, STALE_BOOK_MINUTES);

        await step("Get the book ready to upload", async () => {
            // A derivative keeps the shell's copyright as the original's and has none of its own,
            // which an upload needs: give it one through Publish: Web's "Click to fix".
            await openPublishToWeb(page);
            await expectMissingRequirements(
                page,
                ["Copyright"],
                "Sanity check: the derivative should have a title but no copyright of its own yet.",
            );
            await clickToFixMissingItem(page, "Copyright");
            await setCopyrightHolder(page, "Bloom Automated Test");
            // The Web screen stays open through the copyright dialog, so the row is not drawn
            // again; it still shows what the previous test left, which its defaults cannot match.
            await expectMotionBookRow(
                page,
                { checked: true, enabled: true },
                "Sanity check: the previous test left Motion Book enabled and checked.",
            );
            await acceptAllAgreements(page);
        });

        await step(
            "Uploaded with Motion Book checked, the book is a Motion Book on Bloom Library",
            async () => {
                await uploadBookForReal(page);
                const uploaded = await uploadedMotionFeature(who);
                expect(
                    uploaded.motion,
                    `Uploaded with Motion Book checked, the book should be marked as a Motion Book. Its features: ${uploaded.features.join(", ")}`,
                ).toBe(true);
            },
        );

        await step(
            "Uploaded with Motion Book unchecked, the book is not a Motion Book on Bloom Library",
            async () => {
                const box = await motionBookCheckbox(page);
                await box.uncheck();
                await expectMotionBookRow(
                    page,
                    { checked: false, enabled: true },
                    "Motion Book should stay unchecked, and enabled, once clicked.",
                );
                await expect
                    .poll(
                        () =>
                            apiGetJson<boolean>(page, "publish/motionBookMode"),
                        {
                            timeout: slowed(30000),
                            message:
                                "Bloom should have saved Motion Book as unchecked.",
                        },
                    )
                    .toBe(false);
                await uploadBookForReal(page);
                const uploaded = await uploadedMotionFeature(who);
                expect(
                    uploaded.motion,
                    `Uploaded with Motion Book unchecked, the book should not be marked as a Motion Book. Its features: ${uploaded.features.join(", ")}`,
                ).toBe(false);
            },
        );
    });
});
