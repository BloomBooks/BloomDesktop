// An ePUB leaves out a book's comprehension quiz and its game pages, and says so. Every quiz and
// game page carries the class bloom-interactive-page, and EpubMaker.MakePageFile writes no page
// file for such a page; it collects the page's label instead, and once every page is done it
// lists them in the progress dialog under "The following pages were removed because they are not
// supported in ePUBs:" (PublishTab.Epub.OmittedPages), one line per label with its count.
//
// Automates the manual test "ePUB should Omit Quizzes" (Test Case ID 525).
//
// The book has a text page, a comprehension quiz page, a "Drag Images to Targets" game page and
// another text page. The test makes the ePUB preview, which stages exactly the files Save... zips,
// reads what the "Creating ePUB" dialog said, and then reads the staged ePUB: its reading order
// (the package's spine) has the two text pages, in order, and no document its manifest lists, in
// the reading order or not, is the quiz or the game page or has a quiz or a game on it.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPage,
    addPageAndGetId,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getEpubPackageSpineHrefs,
    idInEpub,
    openEpubPublishScreen,
    readEpubPreviewContentFile,
    readEpubPreviewPackage,
    showEpubPreview,
} from "../helpers/epubPublish";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "epub-omits-quizzes-and-games",
        languages: ["en"],
        // Publishing an ePUB, quiz pages and game pages all need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const LANG = "en";
const TEXT_BEFORE = "The cat slept in the basket.";
const TEXT_AFTER = "The end of the story.";
const QUESTION = "Where did the cat sleep?";
const QUIZ_LABEL = "Comprehension Quiz";
const GAME_LABEL = "Drag Images to Targets";

/** One page of the staged ePUB, as its content document has it. */
interface IEpubPage {
    href: string;
    /** The ids of the book pages in the document. */
    pageIds: string[];
    /** Whether the document has a quiz or a game on it. */
    isInteractive: boolean;
}

/**
 * The pages of the ePUB the preview staged: those its package's spine lists, in that order, and
 * every XHTML document its manifest lists, in or out of the spine, since Save... zips them all.
 */
async function readEpubPages(
    page: Page,
): Promise<{ spine: IEpubPage[]; all: IEpubPage[] }> {
    const packageText = await readEpubPreviewPackage(page);
    const spineHrefs = await getEpubPackageSpineHrefs(page, packageText);
    const manifestHrefs = await page.evaluate((text) => {
        const doc = new DOMParser().parseFromString(text, "application/xml");
        return [
            ...doc.getElementsByTagNameNS(
                "http://www.idpf.org/2007/opf",
                "item",
            ),
        ]
            .filter(
                (item) =>
                    item.getAttribute("media-type") === "application/xhtml+xml",
            )
            .map((item) => item.getAttribute("href") ?? "");
    }, packageText);
    const all = await readEpubXhtmlPages(page, [
        ...new Set([...spineHrefs, ...manifestHrefs]),
    ]);
    return {
        spine: spineHrefs.map((href) => all.find((p) => p.href === href)!),
        all,
    };
}

/** Read the XHTML documents of the staged ePUB at these paths inside its content folder. */
async function readEpubXhtmlPages(
    page: Page,
    hrefs: string[],
): Promise<IEpubPage[]> {
    const pages: IEpubPage[] = [];
    for (const href of hrefs) {
        const xhtml = await readEpubPreviewContentFile(page, href);
        pages.push({
            href,
            ...(await page.evaluate((text) => {
                const doc = new DOMParser().parseFromString(
                    text,
                    "application/xhtml+xml",
                );
                const error = doc.querySelector("parsererror");
                if (error)
                    throw new Error(
                        `An ePUB page is not well-formed XHTML: ${error.textContent}`,
                    );
                const bloomPages = Array.from(
                    doc.querySelectorAll(".bloom-page"),
                );
                return {
                    pageIds: bloomPages.map((p) => p.id),
                    isInteractive: bloomPages.some(
                        (p) =>
                            p.classList.contains("bloom-interactive-page") ||
                            p.classList.contains("simple-comprehension-quiz") ||
                            !!p.querySelector(
                                ".QuizQuestion-style, .checkbox-and-textbox-choice, [data-draggable-id], [data-target-of]",
                            ),
                    ),
                };
            }, xhtml)),
        });
    }
    return pages;
}

test("An ePUB leaves out quiz and game pages, and says so [Test Case ID 525]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(600000);
    // The Add Page dialog's pages and the progress dialog's page labels are English names, and a
    // fresh Bloom takes the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    let before = "";
    let quiz = "";
    let game = "";
    let after = "";
    await step(
        "Make a book with a text page, a quiz page, a game page and another text page",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            before = await addPageAndGetId(page, "Just Text");
            await goToPage(page, before);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                LANG,
                TEXT_BEFORE,
            );

            quiz = await addPageAndGetId(page, QUIZ_LABEL);
            await goToPage(page, quiz);
            // A question, so that the quiz page is not a blank page, which an ePUB leaves out
            // anyway.
            await typeInGroup(
                page,
                ".bloom-translationGroup:is(.QuizQuestion-style, :has(> .QuizQuestion-style))",
                LANG,
                QUESTION,
            );
            await expect(
                editablePageFrame(page).locator(".checkbox-and-textbox-choice"),
                "Sanity check: the quiz page offers answers",
            ).not.toHaveCount(0);
            await waitForSnapshotStreamIdle(page);

            const beforeGame = new Set(
                (await getContentPages(page)).map((p) => p.id),
            );
            await addPage(page, GAME_LABEL, 1, "Games");
            const added = (await getContentPages(page)).filter(
                (p) => !beforeGame.has(p.id),
            );
            expect(
                added.length,
                `Adding a "${GAME_LABEL}" page should add one page`,
            ).toBe(1);
            game = added[0].id;

            after = await addPageAndGetId(page, "Just Text");
            await goToPage(page, after);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                LANG,
                TEXT_AFTER,
            );
            // Leaving the page saves it.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            const ours = new Set([before, quiz, game, after]);
            expect(
                (await getPages(page))
                    .map((p) => p.id)
                    .filter((id) => ours.has(id)),
                "Sanity check: the book has the text page, the quiz, the game and the other text page, in that order",
            ).toEqual([before, quiz, game, after]);
        },
    );

    let progressText = "";
    await step("Make the ePUB preview", async () => {
        await switchTab(page, "publish");
        await openEpubPublishScreen(page);
        progressText = await showEpubPreview(page);
    });

    await step(
        "The progress dialog says the quiz page and the game page were removed",
        async () => {
            const removed = await getUiString(
                page,
                "PublishTab.Epub.OmittedPages",
                "The following pages were removed because they are not supported in ePUBs:",
            );
            expect(
                progressText,
                "Making the ePUB should warn that it removed pages it does not support",
            ).toContain(removed);
            const list = progressText.slice(
                progressText.indexOf(removed) + removed.length,
            );
            expect(
                list,
                `The warning should list the one quiz page. The dialog said: ${progressText}`,
            ).toMatch(new RegExp(`\\b1 ${QUIZ_LABEL}\\b`));
            expect(
                list,
                `The warning should list the one game page. The dialog said: ${progressText}`,
            ).toMatch(new RegExp(`\\b1 ${GAME_LABEL}\\b`));
        },
    );

    await step(
        "The ePUB has the two text pages and neither the quiz nor the game",
        async () => {
            const { spine, all } = await readEpubPages(page);
            const ours = [before, quiz, game, after].map(idInEpub);
            const describe = (pages: IEpubPage[]) =>
                pages
                    .map((p) => `${p.href} [${p.pageIds.join(", ")}]`)
                    .join("; ");
            expect(
                spine
                    .flatMap((p) => p.pageIds)
                    .filter((id) => ours.includes(id)),
                `The ePUB should read the text page and then the other text page, and not the quiz or the game. Its reading order: ${describe(spine)}`,
            ).toEqual([idInEpub(before), idInEpub(after)]);
            const anywhere = all.flatMap((p) => p.pageIds);
            expect(
                [idInEpub(quiz), idInEpub(game)].filter((id) =>
                    anywhere.includes(id),
                ),
                `No document of the ePUB, in its reading order or not, should be the quiz or the game page. Its documents: ${describe(all)}`,
            ).toEqual([]);
            expect(
                all.filter((p) => p.isInteractive).map((p) => p.href),
                "No document of the ePUB should have a quiz or a game on it",
            ).toEqual([]);
        },
    );
});
