// Publish > Audio or Video leaves a book's comprehension quiz out of the video. A quiz waits for a
// reader to choose an answer, which nobody can do in a video, so Bloom says "Games will be skipped"
// on the screen and drops the quiz from the book it makes for the video. Three things drop it, each
// enough by itself: the feature system (the Game feature's SupportedMediums in FeatureRegistry.cs
// leave out Video, so FeatureStatus.ShouldPageBeRemovedForPublishing removes its pages),
// BloomPubMaker's RemoveInteractivePages (set by PublishApi.UpdatePreview for video), and Bloom
// Player's skipActivities, which Bloom passes to the video preview. The test checks what a person
// sees, so it fails only when all three let the quiz through.
//
// Automates the manual test "Video Omits Quiz" (Test Case ID 526).
//
// The book has a text page, a comprehension quiz page and another text page. The BloomPUB preview,
// which keeps quizzes, shows the quiz page, which proves that the quiz page is one Bloom publishes.
// Then the Audio or Video preview is played from start to end with Bloom's Play button, as a person
// does to check the book before recording: the record button records this same preview
// (PublishAudioVideoAPI shows PublishApi.PreviewUrl in the recording window). The test records every
// page Bloom Player shows, and every page it puts in its document, while it plays, and expects the
// two text pages in order and never the quiz.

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
    test.setTimeout(600000);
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
