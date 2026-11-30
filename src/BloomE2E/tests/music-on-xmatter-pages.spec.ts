// Background music on the front and back matter pages: it plays in the Music tool, survives a
// restart of Bloom, and plays in the BloomPUB preview.
//
// Automates the manual test "Music On Xmatter Pages" (Test Case ID 561): add music to xmatter
// pages; if you can add it, it should play in the Music tool, play in the BloomPUB preview, and
// persist in Edit after a restart.
//
// Bloom regenerates front and back matter every time it opens a book, so the music on those pages
// survives only because Bloom keeps it in the book's data div under the page's data-xmatter-page
// (BookData.cs), and puts it back on the page each time. The BloomPUB goes further: it swaps the
// book's pack for the Device pack, whose pages are new, and the music must reach those too. So the
// test puts a different song on each of the three xmatter pages that both packs have (the front
// cover, the title page and the credits page), and checks which song plays on each.
//
// The "No Music" choice not persisting on xmatter pages is a known issue the team lives with
// (BL-14846), so this test does not check it.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { goToPreviewXmatterPage } from "../helpers/bloomPlayer";
import {
    addPage,
    editBook,
    findBookFolder,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { goToXmatterPage } from "../helpers/branding";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseMusicFile,
    getMusicToolPlayback,
    getMusicToolState,
    getPreviewMusic,
    playMusicInTool,
    stopMusicInTool,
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
        name: "music-on-xmatter-pages",
        languages: ["en"],
        // The Music tool needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Music On Xmatter Pages";
const SAMPLE_MP3 = Path.join(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "audio",
    "sample.mp3",
);

/** Each xmatter page under test, by its data-xmatter-page, with the song the test gives it. */
const XMATTER_SONGS = [
    { xmatterPage: "frontCover", song: "tc561-front-cover.mp3" },
    { xmatterPage: "titlePage", song: "tc561-title-page.mp3" },
    { xmatterPage: "credits", song: "tc561-credits-page.mp3" },
];

test("Music on the front and back matter pages plays in the Music tool and the BloomPUB preview, and survives a restart [Test Case ID 561]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(600000);
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language. Switching it replaces the page, so read bloomApp.page
    // only afterwards.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    let page = bloomApp.page;

    // A song of its own for each page, so what plays says which page it came from. The sample
    // lasts about a second, and a player that reaches the end stops or starts over, so each song
    // is the sample 40 times over (MP3 frames stand alone, so the copies play as one long song).
    const songsFolder = testInfo.outputPath("songs");
    fs.mkdirSync(songsFolder, { recursive: true });
    const longSong = Buffer.concat(Array(40).fill(fs.readFileSync(SAMPLE_MP3)));
    for (const { song } of XMATTER_SONGS)
        fs.writeFileSync(Path.join(songsFolder, song), longSong);

    const bookFolder = await step(
        "Make a book with one text page and the Music tool",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
            await addPage(page, "Just Text");
            const folder = await findBookFolder(page, BOOK_TITLE);
            await enableToolForBook(page, folder, "music");
            return folder;
        },
    );
    if (!bookFolder) throw new Error("The book was never made.");
    const leaveXmatter = async () => {
        // Leaving a page is what saves it.
        const [content] = await getContentPages(page);
        await goToPage(page, content.id);
    };

    await step(
        "Start new music on each xmatter page, and play it in the Music tool",
        async () => {
            const [content] = await getContentPages(page);
            await goToPage(page, content.id);
            // Bloom Player leaves out a page with nothing on it.
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                "The only content page.",
            );
            for (const { xmatterPage, song } of XMATTER_SONGS) {
                await goToXmatterPage(page, xmatterPage);
                await chooseMusicFile(page, Path.join(songsFolder, song));
                await playMusicInTool(page);
                expect(
                    (await getMusicToolPlayback(page)).file,
                    `On the ${xmatterPage} page, the Music tool should play the music chosen there.`,
                ).toBe(song);
                await stopMusicInTool(page);
            }
            await leaveXmatter();
        },
    );

    await step(
        "After a restart, the Music tool still shows each xmatter page's music",
        async () => {
            page = await bloomApp.quitAndRestart();
            await editBook(page, bookFolder);
            for (const { xmatterPage, song } of XMATTER_SONGS) {
                await goToXmatterPage(page, xmatterPage);
                await expect
                    .poll(() => getMusicToolState(page), {
                        timeout: 15000,
                        message: `After the restart, the Music tool on the ${xmatterPage} page should still show the music chosen there.`,
                    })
                    .toEqual({
                        choice: "newMusic",
                        fileName: Path.parse(song).name,
                    });
            }
            await leaveXmatter();
        },
    );

    await step(
        "The BloomPUB preview plays each xmatter page's music",
        async () => {
            await selectPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            // The Device pack puts the cover first and the title and credits pages at the back,
            // in the order of XMATTER_SONGS.
            for (const { xmatterPage, song } of XMATTER_SONGS) {
                await goToPreviewXmatterPage(player, xmatterPage);
                await expect
                    .poll(
                        async () => {
                            const music = await getPreviewMusic(player);
                            return { file: music.file, playing: music.playing };
                        },
                        {
                            timeout: 15000,
                            message: `On the ${xmatterPage} page, Bloom Player should be playing ${song}.`,
                        },
                    )
                    .toEqual({ file: song, playing: true });
            }
        },
    );
});
