// Bloom Player's Pause button shows on the pages that have music playing, and on no others.
//
// Automates the manual test "Pause Button On Music Pages" (Test Case ID 563): in the Bloom Reader
// preview, the pause button stays on every page that has music playing, and does not show where
// there is no music. Bloom Reader shows a book with Bloom Player, which is also what Bloom's
// BloomPUB preview runs, so the test turns the pages there and reads Bloom Player's control bar.
//
// Bloom Player keeps its Play/Pause button in the control bar on every page, and draws its icon
// only when the page has narration, music or video. The book has no narration or video, so the
// icon follows the music alone. Its four text pages:
//   1. Start new music
//   2. Continue music from the previous page (a fresh page's default)
//   3. No Music
//   4. Continue music from the previous page, which after No Music means silence
// and the front cover, before page 1, has no music either.
//
// The case's note, that "No Music" does not persist (BL-14846), is a known issue on front and back
// matter pages (see music-on-xmatter-pages.spec.ts); this test uses No Music only on a content page.

import { expect, test } from "../fixtures/bloomTest";
import {
    getPreviewPlayPauseButton,
    goToPreviewPage,
    goToPreviewXmatterPage,
    waitForPreviewTurnToFinish,
} from "../helpers/bloomPlayer";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseMusicFile,
    chooseMusicOption,
    getPreviewMusic,
    readSavedPageMusic,
    writeLongSongs,
} from "../helpers/music";
import {
    selectPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { enableToolForBook } from "../helpers/toolbox";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";

test.use({
    collectionSpec: {
        name: "music-pause-button",
        languages: ["en"],
        // The Music tool needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Pause Button On Music Pages";
const SONG = "tc563-song.mp3";

test("Bloom Player shows its Pause button on every page with music playing, and not where there is none [Test Case ID 563]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(600000);
    // The Publish tab's destinations are found by their English names, and the Pause button by its
    // English title; a fresh Bloom takes the operating system's UI language. Switching it replaces
    // the page, so read bloomApp.page only afterwards.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const [song] = writeLongSongs(testInfo.outputPath("songs"), [SONG]);

    const book = await step(
        "Make a book with four text pages and the Music tool",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
            await addPage(page, "Just Text", 4);
            const folder = await findBookFolder(page, BOOK_TITLE);
            await enableToolForBook(page, folder, "music");
            const content = await getContentPages(page);
            expect(content.length).toBe(4);
            return { bookFolder: folder, pages: content.map((p) => p.id) };
        },
    );
    if (!book) throw new Error("The book was never made.");
    const { bookFolder, pages } = book;

    await step("Start music on page 1 and stop it on page 3", async () => {
        for (let i = 0; i < pages.length; i++) {
            await goToPage(page, pages[i]);
            // Bloom Player leaves out a page with nothing on it.
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                `Page ${i + 1}.`,
            );
            if (i === 0) await chooseMusicFile(page, song);
            if (i === 2) await chooseMusicOption(page, "noMusic");
        }
        // Leaving the last page saves it.
        const cover = (await getPages(page)).find((p) => !p.isContentPage);
        await goToPage(page, cover!.id);
        // Sanity check: the book says what the test means it to, so that what Bloom Player
        // shows below is down to Bloom Player.
        const saved = await readSavedPageMusic(page, bookFolder);
        expect(
            pages.map((id) => saved[id]),
            "The saved pages should start the song, continue, have none, and continue.",
        ).toEqual([SONG, null, "none", null]);
    });

    await selectPublishDestination(page, "BloomPUB");
    const player = await showBloomPubPreview(page);

    /**
     * Wait until Bloom Player shows the page it is on with its music playing and the Pause button
     * showing (`hasMusic`), or with no music and no icon on the button.
     */
    const expectButtonFollowsMusic = async (
        where: string,
        hasMusic: boolean,
    ) => {
        await waitForPreviewTurnToFinish(player);
        await expect
            .poll(
                async () => ({
                    musicPlaying: (await getPreviewMusic(player)).playing,
                    button: await getPreviewPlayPauseButton(player),
                }),
                {
                    timeout: 15000,
                    message: hasMusic
                        ? `On ${where}, Bloom Player should be playing music and showing its Pause button.`
                        : `On ${where}, Bloom Player should be playing no music and showing no Pause button.`,
                },
            )
            .toEqual(
                hasMusic
                    ? { musicPlaying: true, button: "pause" }
                    : { musicPlaying: false, button: "none" },
            );
    };
    const onPage = async (pageNumber: number, hasMusic: boolean) => {
        await goToPreviewPage(page, player, pages[pageNumber - 1]);
        await expectButtonFollowsMusic(`page ${pageNumber}`, hasMusic);
    };

    await step("Turning the pages forward in Bloom Player", async () => {
        await goToPreviewXmatterPage(player, "frontCover");
        await expectButtonFollowsMusic("the front cover", false);
        await onPage(1, true);
        await onPage(2, true);
        await onPage(3, false);
        await onPage(4, false);
    });

    await step("Turning back in Bloom Player", async () => {
        await onPage(3, false);
        await onPage(2, true);
        await onPage(1, true);
    });
});
