// The Music tool's volume slider stays where it is clicked, and sets the music's volume, which
// Bloom Player then plays the page's music at.
//
// Automates the manual test "Music Volume Slider" (Test Case ID 565):
//   - Clicking anywhere on the slider should stick the volume level where you click and not exhibit
//     any slide to the left or right. Before BL-9968 was fixed, each click left the handle to the
//     left of where it landed, so the test clicks several places, one of them twice, and checks
//     the handle each time.
//   - Volume control should control relative volume compared to narration. The slider sets only
//     the music's volume: Bloom Player gives the page's data-backgroundaudiovolume to its music
//     player and to nothing else, so narration keeps its own volume. The test checks that the
//     level the slider sets is what Bloom Player plays the music at, on the page that starts the
//     music and on the one that continues it. How loud the music then sounds next to a recorded
//     voice is for a person's ears.
// The case's note, that "No Music" does not persist (BL-14846), is a known issue that the test
// does not touch.

import { expect, test } from "../fixtures/bloomTest";
import { goToPreviewPage } from "../helpers/bloomPlayer";
import { getPages, goToPage, typeInGroup } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseMusicFile,
    clickMusicVolumeSlider,
    expectPreviewMusicHeard,
    getMusicVolumeState,
    getPreviewMusicVolume,
    type IMusicVolumeState,
    makeMusicBook,
    musicVolumeForSliderPosition,
    readSavedPageMusicVolume,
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
        name: "music-volume-slider",
        languages: ["en"],
        // The Music tool needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Music Volume Slider";
const SONG = "tc565-song.mp3";

/** The volume the tool starts new music at, and the slider position it shows for it. */
const kDefaultVolume = 0.5;
const kDefaultPosition = 79;

/**
 * How far, as a fraction of the slider's width, the drawn handle may sit from where the slider was
 * clicked: one step of the slider, which is a hundredth of its width, and a pixel or two of
 * rounding. BL-9968 left the handle well over a tenth of the slider to the left.
 */
const kHandleTolerance = 0.02;

test("The Music tool's volume slider stays where it is clicked, and sets the music's volume in Bloom Player [Test Case ID 565]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));
    // The Publish tab's destinations are found by their English names; a fresh Bloom takes the
    // operating system's UI language. Switching it replaces the page, so read bloomApp.page only
    // afterwards.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const [song] = writeLongSongs(testInfo.outputPath("songs"), [SONG]);

    const book = await step(
        "Make a book with two text pages and the Music tool",
        () => makeMusicBook(page, BOOK_TITLE, 2),
    );
    if (!book) throw new Error("The book was never made.");
    const { bookFolder, pages } = book;

    await step("Start music on page 1", async () => {
        for (let i = 0; i < pages.length; i++) {
            await goToPage(page, pages[i]);
            // Bloom Player leaves out a page with nothing on it.
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                `Page ${i + 1}.`,
            );
        }
        await goToPage(page, pages[0]);
        await chooseMusicFile(page, song);
        // Sanity check: the slider starts at the tool's default, so a click that changes nothing
        // cannot pass for one that worked.
        const state = await getMusicVolumeState(page);
        expect(
            state.position,
            "New music should start with the slider at the default volume's position.",
        ).toBe(kDefaultPosition);
        expect(state.percentShown).toBe(`${kDefaultVolume * 100}%`);
    });

    /**
     * Click the slider at `fraction` of its width, and check that its handle stays there, and that
     * the tool shows, plays and keeps on the page the volume of that position.
     */
    const clickAndExpectHandleThere = async (fraction: number) => {
        await clickMusicVolumeSlider(page, fraction);
        const expectedPosition = Math.round(fraction * 100);
        let state: IMusicVolumeState | undefined;
        await expect
            .poll(
                async () => {
                    state = await getMusicVolumeState(page);
                    return (
                        Math.abs(state.position - expectedPosition) <= 1 &&
                        Math.abs(state.handleAt - fraction) <= kHandleTolerance
                    );
                },
                {
                    timeout: slowed(15000),
                    message: `After a click ${Math.round(fraction * 100)}% of the way along the volume slider, its handle should be there.`,
                },
            )
            .toBe(true);
        if (!state) throw new Error("The slider was never read.");
        const volume = musicVolumeForSliderPosition(state.position);
        expect(
            state.percentShown,
            "The tool should show the volume that the handle's position sets.",
        ).toBe(`${Math.round(volume * 100)}%`);
        expect(
            state.playerVolume,
            "The tool's own player should play at the volume that the handle's position sets.",
        ).toBeCloseTo(volume, 5);
        expect(
            Number(state.pageVolume),
            "The page should keep the volume that the handle's position sets.",
        ).toBeCloseTo(volume, 5);
        return state;
    };

    await step("Click along the volume slider", async () => {
        for (const fraction of [0.25, 0.6, 0.9]) {
            await clickAndExpectHandleThere(fraction);
        }
    });

    const finalPosition = await step(
        "Click the same place on the volume slider twice",
        async () => {
            const first = await clickAndExpectHandleThere(0.4);
            const second = await clickAndExpectHandleThere(0.4);
            expect(
                second.position,
                "A second click in the same place should leave the handle where the first one put it.",
            ).toBe(first.position);
            return second.position;
        },
    );
    if (finalPosition === undefined)
        throw new Error("The slider's last position was never read.");
    const finalVolume = musicVolumeForSliderPosition(finalPosition);

    await step("Come back to page 1 and find the same volume", async () => {
        await goToPage(page, pages[1]);
        await goToPage(page, pages[0]);
        const state = await getMusicVolumeState(page);
        expect(
            state.position,
            "The slider should be where it was left on page 1.",
        ).toBe(finalPosition);
        expect(state.percentShown).toBe(`${Math.round(finalVolume * 100)}%`);
        // Leaving the page saves it.
        const cover = (await getPages(page)).find((p) => !p.isContentPage);
        await goToPage(page, cover!.id);
        const saved = await readSavedPageMusicVolume(page, bookFolder);
        expect(
            Number(saved[pages[0]]),
            "The saved page 1 should keep the volume the slider was left at.",
        ).toBeCloseTo(finalVolume, 5);
    });

    await selectPublishDestination(page, "BloomPUB");
    const player = await showBloomPubPreview(page);

    await step(
        "Play the music in Bloom Player at the slider's volume",
        async () => {
            for (let i = 0; i < pages.length; i++) {
                await goToPreviewPage(page, player, pages[i]);
                await expectPreviewMusicHeard(
                    player,
                    SONG,
                    `On page ${i + 1}, Bloom Player should be playing the song.`,
                );
                expect(
                    await getPreviewMusicVolume(player),
                    `On page ${i + 1}, Bloom Player should play the music at the volume the slider set.`,
                ).toBeCloseTo(finalVolume, 5);
            }
        },
    );
});
