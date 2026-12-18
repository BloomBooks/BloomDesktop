// Leaving the Music tool while it plays a page's music stops the music, and the tool's Play button
// shows that it stopped.
//
// Automates the manual test "Follow Linked Card Steps" (Test Case ID 566), whose one step is to
// follow the card it links, BL-9943: open the Music tool, choose a music file, click Play to hear
// it, open another tool (the music stops), then return to the Music tool. The music must still be
// stopped, and the Play button must offer Play again. Before BL-9943 was fixed, the button went on
// showing Pause, so the next click only "stopped" music that was not playing.
//
// When another tool is expanded, the toolbox calls the Music tool's hideTool, which pauses the
// tool's player and clears its "playing" state (musicToolControls.tsx); the button draws the pause
// icon only while that state is set. The test reads the player and the button while the other tool
// is expanded too, without expanding the Music tool, so that what it sees is down to leaving it.
//
// The case's note, that "No Music" does not persist (BL-14846), is about another choice of the
// tool; music-mode-options.spec.ts checks that No Music persists now. This test does not use No
// Music.

import { expect, test } from "../fixtures/bloomTest";
import { goToPage, typeInGroup } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseMusicFile,
    getMusicToolPlayButton,
    getMusicToolPlayback,
    makeMusicBook,
    openMusicTool,
    playMusicInTool,
    readMusicToolPlayback,
    stopMusicInTool,
    writeLongSongs,
} from "../helpers/music";
import {
    enableToolForBook,
    expandToolByHeader,
    getExpandedTool,
} from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "music-tool-switch-stops-preview",
        languages: ["en"],
        // The Music tool needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Follow Linked Card Steps";
const SONG = "tc566-song.mp3";

test("Leaving the Music tool while its music plays stops it, and the Play button says so [Test Case ID 566]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;
    // Long enough that the music cannot reach its end, and stop by itself, while the test looks.
    const [song] = writeLongSongs(testInfo.outputPath("songs"), [SONG]);

    await step(
        "Make a book with a text page, the Music tool and the Talking Book tool",
        async () => {
            const { bookFolder, pages } = await makeMusicBook(
                page,
                BOOK_TITLE,
                1,
            );
            // Another tool to open while the music plays.
            await enableToolForBook(page, bookFolder, "talkingBook");
            await goToPage(page, pages[0]);
            await typeInGroup(page, ".bloom-translationGroup", "en", "Page 1.");
        },
    );

    await step(
        "Choose a music file in the Music tool, and click Play to hear it",
        async () => {
            await chooseMusicFile(page, song);
            expect(
                await getMusicToolPlayButton(page),
                "Sanity check: before anything plays, the Music tool's button should offer Play.",
            ).toBe("play");
            await playMusicInTool(page);
            expect(
                (await getMusicToolPlayback(page)).file,
                `The Music tool's Play button should play ${SONG}, the page's music.`,
            ).toBe(SONG);
            expect(
                await getMusicToolPlayButton(page),
                "While the music plays, the Music tool's button should offer Pause.",
            ).toBe("pause");
        },
    );

    await step(
        "Open the Talking Book tool: the music stops, and the Music tool's button offers Play",
        async () => {
            await expandToolByHeader(page, "talkingBook");
            await expect
                .poll(
                    async () => ({
                        playing: (await readMusicToolPlayback(page)).playing,
                        button: await getMusicToolPlayButton(page),
                    }),
                    {
                        timeout: slowed(15000),
                        message:
                            "Opening another tool should stop the Music tool's music, and put its button back to Play.",
                    },
                )
                .toEqual({ playing: false, button: "play" });
        },
    );

    await step(
        "Return to the Music tool: the music is still stopped, and the button still offers Play",
        async () => {
            await openMusicTool(page);
            expect(
                await getExpandedTool(page),
                "Sanity check: the Music tool should be the expanded tool again.",
            ).toBe("music");
            expect(
                {
                    playing: (await readMusicToolPlayback(page)).playing,
                    button: await getMusicToolPlayButton(page),
                },
                "Back in the Music tool, the music should still be stopped, and the button should offer Play (BL-9943).",
            ).toEqual({ playing: false, button: "play" });
        },
    );

    await step(
        "Click Play once to hear the music again, and once more to stop it",
        async () => {
            // Before the fix for BL-9943, this first click found the tool still "playing", and only
            // stopped it, so the music stayed silent.
            await playMusicInTool(page);
            expect(
                await getMusicToolPlayButton(page),
                "While the music plays again, the Music tool's button should offer Pause.",
            ).toBe("pause");
            await stopMusicInTool(page);
            expect(
                await getMusicToolPlayButton(page),
                "Once the music stops, the Music tool's button should offer Play.",
            ).toBe("play");
        },
    );
});
