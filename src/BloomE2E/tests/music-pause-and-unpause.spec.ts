// Pausing background music and starting it again, in the Music tool and in Bloom Player.
//
// Automates the manual test "Pause And Unpause Music" (Test Case ID 564): pause and unpause the
// music. The case grew out of BL-9967, where Bloom Player's Pause button changed its icon but left
// the music playing, and its older, longer form plays each page's music in the Music tool, then
// pauses and unpauses it in the Bloom Reader preview on two pages that start different songs.
// Bloom Reader shows a book with Bloom Player, which is also what Bloom's BloomPUB preview runs, so
// the test clicks Bloom Player's Play/Pause button there and reads Bloom Player's music player.
//
// The book has three text pages:
//   1. Start new music, with the first song
//   2. Continue music from the previous page (a fresh page's default)
//   3. Start new music, with a second song
//
// In the Music tool, the Play button plays the page's music, and a second click stops it; the next
// click plays it from the start again (previewBackgroundMusic in musicToolControls.tsx), so the
// tool has no pause that resumes, and the test checks only that each click does what it should.
//
// In Bloom Player a pause holds the music where it is, and Play resumes it from there
// (pauseAllMultimedia and handlePausePlay in bloom-player-core.tsx, in the bloom-player
// repository). A page turned to while paused stays paused; Play then resumes the same music when
// the page continues it, and starts the page's own music when the page starts new music.
//
// The case's note, that "No Music" does not persist (BL-14846), is a known issue on front and back
// matter pages (see music-on-xmatter-pages.spec.ts); this book does not use No Music.

import { expect, test } from "../fixtures/bloomTest";
import {
    clickPreviewPlayPause,
    getPreviewPlayPauseButton,
    goToPreviewPage,
    waitForPreviewTurnToFinish,
} from "../helpers/bloomPlayer";
import { getPages, goToPage, typeInGroup } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseMusicFile,
    expectPreviewMusicHeard,
    getMusicToolPlayback,
    getPreviewMusic,
    type IPreviewMusic,
    makeMusicBook,
    playMusicInTool,
    readSavedPageMusic,
    stopMusicInTool,
    writeLongSongs,
} from "../helpers/music";
import {
    selectPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "music-pause-and-unpause",
        languages: ["en"],
        // The Music tool needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Pause And Unpause Music";
const FIRST_SONG = "tc564-first-song.mp3";
const SECOND_SONG = "tc564-second-song.mp3";

test("Pausing music holds it where it is, and unpausing goes on from there [Test Case ID 564]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));
    // The Publish tab's destinations are found by their English names, and the Pause button by its
    // English title; a fresh Bloom takes the operating system's UI language. Switching it replaces
    // the page, so read bloomApp.page only afterwards.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    // Songs with names of their own, so what plays says which page started it.
    const [firstSong, secondSong] = writeLongSongs(
        testInfo.outputPath("songs"),
        [FIRST_SONG, SECOND_SONG],
    );

    const book = await step(
        "Make a book with three text pages and the Music tool",
        () => makeMusicBook(page, BOOK_TITLE, 3),
    );
    if (!book) throw new Error("The book was never made.");
    const { bookFolder, pages } = book;

    /** Choose `song` as the page's new music, then play it in the Music tool and stop it again. */
    const playAndStopInTool = async (song: string, songName: string) => {
        await chooseMusicFile(page, song);
        await playMusicInTool(page);
        expect(
            (await getMusicToolPlayback(page)).file,
            `The Music tool's Play button should play ${songName}, the page's music.`,
        ).toBe(songName);
        await stopMusicInTool(page);
    };

    await step(
        "Start a song on pages 1 and 3, and play and stop each one in the Music tool",
        async () => {
            for (let i = 0; i < pages.length; i++) {
                await goToPage(page, pages[i]);
                // Bloom Player leaves out a page with nothing on it.
                await typeInGroup(
                    page,
                    ".bloom-translationGroup",
                    "en",
                    `Page ${i + 1}.`,
                );
                if (i === 0) await playAndStopInTool(firstSong, FIRST_SONG);
                if (i === 2) await playAndStopInTool(secondSong, SECOND_SONG);
            }
            // Leaving the last page saves it.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            // Sanity check: the book says what the test means it to, so that what Bloom Player
            // does below is down to Bloom Player.
            const saved = await readSavedPageMusic(page, bookFolder);
            expect(
                pages.map((id) => saved[id]),
                "The saved pages should start the first song, continue it, and start the second.",
            ).toEqual([FIRST_SONG, null, SECOND_SONG]);
        },
    );

    await selectPublishDestination(page, "BloomPUB");
    const player = await showBloomPubPreview(page);

    /**
     * Click the Pause button, and wait until Bloom Player's music has stopped where it was and the
     * button offers Play. Returns the music as it was paused.
     */
    const pause = async (where: string): Promise<IPreviewMusic> => {
        expect(
            await getPreviewPlayPauseButton(player),
            `On ${where}, Bloom Player should show its Pause button while the music plays.`,
        ).toBe("pause");
        await clickPreviewPlayPause(player);
        await expect
            .poll(
                async () => ({
                    musicPlaying: (await getPreviewMusic(player)).playing,
                    button: await getPreviewPlayPauseButton(player),
                }),
                {
                    timeout: slowed(15000),
                    message: `On ${where}, Bloom Player's Pause button should stop the music and offer Play.`,
                },
            )
            .toEqual({ musicPlaying: false, button: "play" });
        return getPreviewMusic(player);
    };

    /**
     * Expect Bloom Player to still hold the music as `paused` was: the same piece, at the same
     * point, not playing, with the button offering Play.
     */
    const expectStillPaused = async (where: string, paused: IPreviewMusic) => {
        await waitForPreviewTurnToFinish(player);
        expect(
            {
                music: await getPreviewMusic(player),
                button: await getPreviewPlayPauseButton(player),
            },
            `On ${where}, Bloom Player should keep the music paused where it was, and offer Play.`,
        ).toEqual({ music: paused, button: "play" });
    };

    /**
     * Click the Play button, and wait until Bloom Player plays the same music that was paused, from
     * where it was paused on: the same address (Bloom Player gives music a fresh one each time it
     * starts it over) with its clock moving on past the point of the pause.
     */
    const unpauseAndExpectResumed = async (
        where: string,
        paused: IPreviewMusic,
    ) => {
        await clickPreviewPlayPause(player);
        await expect
            .poll(
                async () => {
                    const music = await getPreviewMusic(player);
                    return {
                        src: music.src,
                        playing: music.playing,
                        goneOn: music.currentTime > paused.currentTime + 0.5,
                        button: await getPreviewPlayPauseButton(player),
                    };
                },
                {
                    timeout: slowed(15000),
                    message: `On ${where}, Bloom Player's Play button should go on with ${paused.file} from where it was paused.`,
                },
            )
            .toEqual({
                src: paused.src,
                playing: true,
                goneOn: true,
                button: "pause",
            });
    };

    await step("Pause and unpause the first song on page 1", async () => {
        await goToPreviewPage(page, player, pages[0]);
        await waitForPreviewTurnToFinish(player);
        await expectPreviewMusicHeard(
            player,
            FIRST_SONG,
            `On page 1, Bloom Player should be playing ${FIRST_SONG}.`,
        );
        const paused = await pause("page 1");
        expect(
            paused.file,
            "The music paused on page 1 should be its own.",
        ).toBe(FIRST_SONG);
        await unpauseAndExpectResumed("page 1", paused);
    });

    await step(
        "Turn to page 2 while paused, and unpause the song it continues",
        async () => {
            const paused = await pause("page 1");
            await goToPreviewPage(page, player, pages[1]);
            await expectStillPaused("page 2", paused);
            await unpauseAndExpectResumed("page 2", paused);
        },
    );

    await step(
        "Turn to page 3 while paused, and unpause to hear its own song",
        async () => {
            const paused = await pause("page 2");
            await goToPreviewPage(page, player, pages[2]);
            await waitForPreviewTurnToFinish(player);
            await expect
                .poll(
                    async () => ({
                        musicPlaying: (await getPreviewMusic(player)).playing,
                        button: await getPreviewPlayPauseButton(player),
                    }),
                    {
                        timeout: slowed(15000),
                        message:
                            "On page 3, Bloom Player should stay paused after a page turn, and offer Play.",
                    },
                )
                .toEqual({ musicPlaying: false, button: "play" });
            expect(
                (await getPreviewMusic(player)).currentTime,
                "While paused, the first song should not have moved on.",
            ).toBe(paused.currentTime);
            await clickPreviewPlayPause(player);
            await expectPreviewMusicHeard(
                player,
                SECOND_SONG,
                `On page 3, Bloom Player's Play button should play ${SECOND_SONG}, the song page 3 starts.`,
            );
            expect(
                await getPreviewPlayPauseButton(player),
                "On page 3, Bloom Player should show its Pause button while the music plays.",
            ).toBe("pause");
        },
    );

    await step("Pause and unpause the second song on page 3", async () => {
        const paused = await pause("page 3");
        expect(
            paused.file,
            "The music paused on page 3 should be its own.",
        ).toBe(SECOND_SONG);
        await unpauseAndExpectResumed("page 3", paused);
    });
});
