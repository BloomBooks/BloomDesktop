// Publish > Audio or Video leaves a book's comprehension quiz out of the video. A quiz waits for a
// reader to choose an answer, which nobody can do in a video, so Bloom says "Games will be skipped"
// on the screen and drops the quiz from the book it makes for the video. Three things drop it, each
// enough by itself: the feature system (the Game feature's SupportedMediums in FeatureRegistry.cs
// leave out Video, so FeatureStatus.ShouldPageBeRemovedForPublishing removes its pages),
// BloomPubMaker's RemoveInteractivePages (set by PublishApi.UpdatePreview for video), and Bloom
// Player's skipActivities, which Bloom passes to both the video preview and the recording window.
//
// Automates the manual test "Video Omits Quiz" (Test Case ID 526).
//
// The book has a text page, a comprehension quiz page and another text page. The BloomPUB preview,
// which keeps quizzes, shows the quiz page, which proves that the quiz page is one Bloom publishes.
// On the Audio or Video screen the test reads the book Bloom made for the video, which the preview
// and the recording window both load (PublishAudioVideoAPI shows PublishApi.PreviewUrl in the
// recording window), and expects the two text pages and no quiz: that checks Bloom's own removal,
// whatever Bloom Player is told to skip. Then it plays the preview from start to end with Bloom's
// Play button, as a person does to check the book before recording, records every page Bloom Player
// shows and every page it puts in its document, and expects the two text pages in order and never
// the quiz.

import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    audioVideoPlayButton,
    playAudioVideoPreviewToTheEnd,
    showAudioVideoPreview,
} from "../helpers/audioVideoPublish";
import { activePreviewPage, goToPreviewPage } from "../helpers/bloomPlayer";
import {
    addPageAndGetId,
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { realClick } from "../helpers/realClick";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "audio-video-omits-quiz",
        languages: ["en"],
        // Publishing as Audio or Video, and quiz pages, need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const LANG = "en";
const TEXT_BEFORE = "The cat slept in the basket.";
const TEXT_AFTER = "The end of the story.";
const QUESTION = "Where did the cat sleep?";

function groupWithStyle(style: string): string {
    // The template gives the group the style's class, and Bloom moves it onto the group's boxes.
    return `.bloom-translationGroup:is(.${style}, :has(> .${style}))`;
}

/** On the quiz page being shown, type a question and answers, and tick the correct answer. */
async function fillQuizPage(page: Page): Promise<void> {
    await typeInGroup(
        page,
        groupWithStyle("QuizQuestion-style"),
        LANG,
        QUESTION,
    );
    const answers = ["On the roof", "Under the bed", "In the basket"];
    for (const [index, answer] of answers.entries())
        await typeInGroup(
            page,
            groupWithStyle("QuizAnswer-style"),
            LANG,
            answer,
            index,
        );
    const choice = editablePageFrame(page)
        .locator(".checkbox-and-textbox-choice")
        .nth(2);
    await realClick(choice.locator("input.styled-check-box"));
    await expect(
        choice,
        "The last answer should be marked as the correct one",
    ).toHaveClass(/\bcorrect-answer\b/);
    await waitForSnapshotStreamIdle(page);
}

interface IPagesSeen {
    /** The ids of the pages Bloom Player showed, in order, each once per showing. */
    shown: string[];
    /** Every page id Bloom Player put in its document. */
    inDocument: string[];
    /** Whether any page Bloom Player put in its document had a quiz on it. */
    sawQuizContent: boolean;
}

/**
 * Start recording, in Bloom Player's document, each page it shows and each page it puts in its
 * document. It records on every change to the document, so no page can come and go unseen.
 */
async function startRecordingPagesSeen(player: Frame): Promise<void> {
    await player.evaluate(() => {
        const seen: IPagesSeen = {
            shown: [],
            inDocument: [],
            sawQuizContent: false,
        };
        const look = () => {
            for (const p of Array.from(
                document.querySelectorAll(".bloom-page[id]"),
            )) {
                if (!seen.inDocument.includes(p.id)) seen.inDocument.push(p.id);
                if (
                    p.classList.contains("simple-comprehension-quiz") ||
                    p.querySelector(
                        ".QuizQuestion-style, .checkbox-and-textbox-choice",
                    )
                )
                    seen.sawQuizContent = true;
            }
            const active = document.querySelector(
                ".swiper-slide-active .bloom-page",
            );
            if (active && seen.shown[seen.shown.length - 1] !== active.id)
                seen.shown.push(active.id);
        };
        look();
        new MutationObserver(look).observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["class"],
        });
        (window as unknown as { tc526PagesSeen: IPagesSeen }).tc526PagesSeen =
            seen;
    });
}

interface IVideoBook {
    /** The ids of the book's pages, in order. */
    pageIds: string[];
    /** Whether any of its pages has a quiz on it. */
    hasQuizContent: boolean;
}

/**
 * Read the book that Bloom made for the video: the .htm that the preview's Bloom Player loads (its
 * `url` parameter). The recording window loads the same book (PublishAudioVideoAPI hands it
 * PublishApi.PreviewUrl), though with its own Bloom Player options, so what this book holds is
 * what both can show.
 */
async function readVideoBook(player: Frame): Promise<IVideoBook> {
    return player.evaluate(async () => {
        const url = new URL(location.href).searchParams.get("url");
        if (!url)
            throw new Error(
                `The video preview's address names no book: ${location.href}`,
            );
        const response = await fetch(url);
        if (!response.ok)
            throw new Error(
                `Bloom did not serve the video's book ${url}: ${response.status}`,
            );
        const doc = new DOMParser().parseFromString(
            await response.text(),
            "text/html",
        );
        const pages = Array.from(doc.querySelectorAll("body > .bloom-page"));
        return {
            pageIds: pages.map((p) => p.id),
            hasQuizContent: pages.some(
                (p) =>
                    p.classList.contains("simple-comprehension-quiz") ||
                    !!p.querySelector(
                        ".QuizQuestion-style, .checkbox-and-textbox-choice",
                    ),
            ),
        };
    });
}

async function getPagesSeen(player: Frame): Promise<IPagesSeen> {
    const seen = await player.evaluate(
        () =>
            (window as unknown as { tc526PagesSeen?: IPagesSeen })
                .tc526PagesSeen,
    );
    if (!seen)
        throw new Error(
            "The page recorder is gone: Bloom Player's document was replaced while the preview played.",
        );
    return seen;
}

test("Publishing as Audio or Video leaves out the comprehension quiz [Test Case ID 526]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    // The Publish tab's destinations and the Add Page dialog's pages are found by their English
    // names, and a fresh Bloom takes the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    let before = "";
    let quiz = "";
    let after = "";
    await step(
        "Make a book with a text page, a quiz page and another text page",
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
            quiz = await addPageAndGetId(page, "Comprehension Quiz");
            await goToPage(page, quiz);
            await fillQuizPage(page);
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
            const ours = new Set([before, quiz, after]);
            expect(
                (await getPages(page))
                    .map((p) => p.id)
                    .filter((id) => ours.has(id)),
                "Sanity check: the book has the text page, the quiz and the other text page, in that order",
            ).toEqual([before, quiz, after]);
        },
    );

    await step(
        "The BloomPUB preview, which keeps quizzes, shows the quiz page",
        async () => {
            await switchTab(page, "publish");
            await openPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            await goToPreviewPage(page, player, quiz);
            await expect(
                activePreviewPage(player).getByText(QUESTION),
                "The BloomPUB preview's quiz page does not show the question",
            ).toBeVisible();
        },
    );

    await step(
        "The Audio or Video preview says games will be skipped, and plays without the quiz",
        async () => {
            const player = await showAudioVideoPreview(page);
            await expect(
                page.getByText(
                    await getUiString(
                        page,
                        "PublishTab.RecordVideo.GamesSkipped",
                        "Games will be skipped",
                    ),
                    { exact: true },
                ),
                "The Audio or Video screen does not say that games will be skipped",
            ).toBeVisible();
            await expect(audioVideoPlayButton(page)).toBeEnabled();

            // The book made for the video, which the recording plays as well, has the text pages
            // and not the quiz.
            const videoBook = await readVideoBook(player);
            expect(
                videoBook.pageIds.filter((id) =>
                    [before, quiz, after].includes(id),
                ),
                `The book made for the video should have the two text pages and not the quiz. Its pages: ${videoBook.pageIds.join(", ")}`,
            ).toEqual([before, after]);
            expect(
                videoBook.hasQuizContent,
                "The book made for the video has a page with a quiz on it",
            ).toBe(false);

            await startRecordingPagesSeen(player);
            await playAudioVideoPreviewToTheEnd(page);
            const seen = await getPagesSeen(player);
            expect(
                seen.inDocument,
                `The quiz page was in the video's book. Pages shown: ${seen.shown.join(", ")}`,
            ).not.toContain(quiz);
            expect(
                seen.sawQuizContent,
                "A page with a quiz on it was in the video's book",
            ).toBe(false);
            const shownOfOurs = seen.shown.filter((id) =>
                [before, quiz, after].includes(id),
            );
            expect(
                shownOfOurs,
                `The video should play the text page and then the other text page, and not the quiz. Pages shown: ${seen.shown.join(", ")}`,
            ).toEqual([before, after]);
        },
    );
});
