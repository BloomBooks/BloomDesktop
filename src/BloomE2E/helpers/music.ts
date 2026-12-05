// The Music tool, and the background music Bloom Player plays from what it saves.
//
// The tool offers three choices for the page being edited (musicToolControls.tsx): "No Music",
// "Continue music from previous page" and "Start new music". Each is kept as an attribute of the
// page div, data-backgroundaudio: "none" for No Music, no attribute at all for Continue, and the
// file's name in the book's audio folder for new music. Bloom Player reads those attributes
// (music.ts in the bloom-player repository) to decide what plays on each page, and plays it
// through one audio element of its own, #music-player.
//
// "Choose..." opens a native file picker, which no automation can drive (AUTOMATION-DEBT.md,
// "Native OS dialogs hang automation"); e2e/nextFileToChoose arms Bloom with the file the picker
// would have returned, as for videos (see videos.ts), and everything after the picker runs as it
// does for a person.
//
// The tool's volume slider (an rc-slider) runs from 0 to 100, and sets the music's volume, a
// fraction of full volume, to the cube of its position over 100, so that the left end, where
// background music usually sits, gives finer control. The page keeps that fraction in
// data-backgroundaudiovolume, which Bloom Player gives its music player and nothing else.

import { expect, type Frame, type Page } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { apiPost } from "./api";
import { bookHtmlPath } from "./bookHtml";
import {
    addPage,
    editablePageFrame,
    findBookFolder,
    getContentPages,
    makeBookFromTemplate,
    typeInGroup,
} from "./bookMaking";
import { realClickAt } from "./realClick";
import { enableToolForBook, expandTool, toolboxFrame } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** The three choices of the Music tool, by the value its radio buttons carry. */
export type MusicChoice = "noMusic" | "continueMusic" | "newMusic";

/**
 * Make a Basic Book titled `title` with `textPages` Just Text pages, and turn the Music tool on for
 * it. Returns the book's folder and the ids of its content pages, in order.
 */
export async function makeMusicBook(
    page: Page,
    title: string,
    textPages: number,
): Promise<{ bookFolder: string; pages: string[] }> {
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", title);
    await addPage(page, "Just Text", textPages);
    const bookFolder = await findBookFolder(page, title);
    await enableToolForBook(page, bookFolder, "music");
    const content = await getContentPages(page);
    expect(
        content.length,
        `The book should have the ${textPages} text pages just added.`,
    ).toBe(textPages);
    return { bookFolder, pages: content.map((p) => p.id) };
}

/** Expand the Music tool, and return the toolbox frame once its choices are showing. */
export async function openMusicTool(page: Page): Promise<Frame> {
    return expandTool(page, "music", ".musicBody [role='radiogroup']");
}

/**
 * Pick one of the Music tool's choices for the page being edited, by clicking its radio button.
 * Picking "Start new music" alone changes nothing until a file is chosen; see chooseMusicFile.
 */
export async function chooseMusicOption(
    page: Page,
    choice: MusicChoice,
): Promise<void> {
    const frame = await openMusicTool(page);
    await frame
        .locator(`.musicBody input[type="radio"][value="${choice}"]`)
        .check();
}

/**
 * Start new music on the page being edited with the sound file at `filePath`, through the Music
 * tool's "Choose..." link, and wait until the tool shows the file. Bloom copies the file into the
 * book's audio folder under the same name.
 */
export async function chooseMusicFile(
    page: Page,
    filePath: string,
): Promise<void> {
    if (!fs.existsSync(filePath))
        throw new Error(`There is no sound file at ${filePath}.`);
    const frame = await openMusicTool(page);
    await apiPost(
        page,
        "e2e/nextFileToChoose",
        Path.resolve(filePath),
        "text/plain",
    );
    await frame.locator(".musicChooseFile").click();
    await expect(
        frame.locator("#musicFilename"),
        `The Music tool never showed ${Path.basename(filePath)} as the page's music.`,
    ).toHaveText(Path.parse(filePath).name, { timeout: slowed(30000) });
}

/**
 * The data-backgroundaudio attribute of the page being edited, as the Music tool has just set it:
 * null when the page has none.
 */
export async function getEditedPageMusic(page: Page): Promise<string | null> {
    return editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .getAttribute("data-backgroundaudio");
}

/** What the Music tool shows for the page being edited. */
export interface IMusicToolState {
    choice: string;
    /** The music file's name without its extension, as the tool shows it; "" when none. */
    fileName: string;
}

/** Read which choice the Music tool has selected for the page being edited, and the file it shows. */
export async function getMusicToolState(page: Page): Promise<IMusicToolState> {
    const frame = await openMusicTool(page);
    return {
        choice:
            (await frame
                .locator('.musicBody input[type="radio"]:checked')
                .getAttribute("value")) ?? "",
        fileName: (await frame.locator("#musicFilename").innerText()).trim(),
    };
}

/**
 * How far into a piece of music a player must get before a test counts it as heard. An audio
 * element is unpaused as soon as play() is called, while it may still be loading or stalled, so
 * only a clock that has moved shows that sound is coming out.
 */
const kHeardSeconds = 0.5;

const kSampleMp3 = Path.join(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "audio",
    "sample.mp3",
);

/**
 * Write a song for each of `fileNames` into `folder`, and return their paths. Each is the suite's
 * one-second sample 40 times over (MP3 frames stand alone, so the copies play as one long song):
 * long enough that music which goes on can be told from music that starts over, and that a player
 * does not reach the end, and stop or start over, while a test is looking. A name of its own for
 * each song lets a test tell which page's music is playing.
 */
export function writeLongSongs(folder: string, fileNames: string[]): string[] {
    fs.mkdirSync(folder, { recursive: true });
    const longSong = Buffer.concat(Array(40).fill(fs.readFileSync(kSampleMp3)));
    return fileNames.map((name) => {
        const path = Path.join(folder, name);
        fs.writeFileSync(path, longSong);
        return path;
    });
}

/** What the Music tool's own player is doing with the music of the page being edited. */
export interface IToolMusicPlayback {
    /** The music file's name, or "" when the tool has not played any. */
    file: string;
    playing: boolean;
    /** How far into the music the player is, in seconds. */
    currentTime: number;
}

/** Read what the Music tool's own player (the one its Play button drives) is playing, if anything. */
export async function getMusicToolPlayback(
    page: Page,
): Promise<IToolMusicPlayback> {
    await openMusicTool(page);
    return readMusicToolPlayback(page);
}

/**
 * Read what the Music tool's own player is playing, as getMusicToolPlayback does, but without
 * expanding the Music tool: the player stays in the toolbox while another tool is expanded, and
 * expanding the Music tool would change what a test is looking at.
 */
export async function readMusicToolPlayback(
    page: Page,
): Promise<IToolMusicPlayback> {
    const { src, paused, currentTime } = await toolboxFrame(page)
        .locator("#musicPlayer")
        .evaluate((audio: HTMLAudioElement) => ({
            src: audio.getAttribute("src") ?? "",
            paused: audio.paused,
            currentTime: audio.currentTime,
        }));
    return {
        file: src
            ? decodeURIComponent(Path.posix.basename(new URL(src).pathname))
            : "",
        playing: !paused,
        currentTime,
    };
}

/**
 * Which face the Music tool's Play button shows: "pause" while the tool thinks its music is
 * playing (the button carries the class "playing" and draws the pause icon, musicToolControls.tsx),
 * and "play" otherwise. Reads the button without expanding the Music tool.
 */
export async function getMusicToolPlayButton(
    page: Page,
): Promise<"play" | "pause"> {
    const classes =
        (await toolboxFrame(page)
            .locator("#musicPreview")
            .getAttribute("class")) ?? "";
    return classes.split(/\s+/).includes("playing") ? "pause" : "play";
}

/**
 * Click the Music tool's Play button, as a person does to hear the page's music, and wait until
 * the tool's player is playing and its clock has moved (kHeardSeconds). The button plays only
 * when the page starts new music; otherwise it does nothing, and this fails.
 */
export async function playMusicInTool(page: Page): Promise<void> {
    const frame = await openMusicTool(page);
    await frame.locator("#musicPreview").click();
    await expect
        .poll(
            async () => {
                const playback = await getMusicToolPlayback(page);
                return playback.playing && playback.currentTime > kHeardSeconds;
            },
            {
                timeout: slowed(15000),
                message:
                    "The Music tool's Play button never got its player under way.",
            },
        )
        .toBe(true);
}

/**
 * Wait until Bloom Player is playing `file` as the background music of the page it shows, with
 * its clock moving (kHeardSeconds), and fail with `message` otherwise.
 */
export async function expectPreviewMusicHeard(
    player: Frame,
    file: string,
    message: string,
): Promise<void> {
    await expect
        .poll(
            async () => {
                const music = await getPreviewMusic(player);
                return {
                    file: music.file,
                    playing: music.playing,
                    underWay: music.currentTime > kHeardSeconds,
                };
            },
            { timeout: slowed(15000), message },
        )
        .toEqual({ file, playing: true, underWay: true });
}

/**
 * Click the Music tool's Play button again while it plays, as a person does to stop the music, and
 * wait until the tool's player has stopped.
 */
export async function stopMusicInTool(page: Page): Promise<void> {
    const frame = await openMusicTool(page);
    if (!(await getMusicToolPlayback(page)).playing) return;
    await frame.locator("#musicPreview").click();
    await expect
        .poll(async () => (await getMusicToolPlayback(page)).playing, {
            timeout: slowed(15000),
            message: "The Music tool's Play button never stopped its player.",
        })
        .toBe(false);
}

/**
 * The data-backgroundaudio attribute of each page in the book's HTML file on disk, by page id:
 * null when the page has none. `page` is used only as a DOM parser.
 */
export async function readSavedPageMusic(
    page: Page,
    bookFolder: string,
): Promise<Record<string, string | null>> {
    return readSavedPageAttribute(page, bookFolder, "data-backgroundaudio");
}

/** What Bloom Player's background music is doing. */
export interface IPreviewMusic {
    /** The music file's name, or "" when Bloom Player has not been given any music. */
    file: string;
    /**
     * The whole address Bloom Player gave its music player. Bloom Player adds a fresh query
     * string each time it starts a piece of music, so the same address on two pages means the
     * music went on rather than starting over.
     */
    src: string;
    playing: boolean;
    /** How far into the music the player is, in seconds. */
    currentTime: number;
}

/** Read what Bloom Player's background music player is playing, if anything. */
export async function getPreviewMusic(player: Frame): Promise<IPreviewMusic> {
    const { src, paused, currentTime } = await player.evaluate(() => {
        const audio = document.getElementById(
            "music-player",
        ) as HTMLAudioElement | null;
        return {
            src: audio?.getAttribute("src") ?? "",
            paused: audio ? audio.paused : true,
            currentTime: audio ? audio.currentTime : 0,
        };
    });
    return {
        file: src
            ? decodeURIComponent(Path.posix.basename(new URL(src).pathname))
            : "",
        src,
        playing: !paused,
        currentTime,
    };
}

/** The volume, as a fraction of full volume, that the Music tool sets for a slider position. */
export function musicVolumeForSliderPosition(position: number): number {
    return Math.pow(position / 100, 3);
}

/** What the Music tool's volume slider shows, and the volume it has set, for the page being edited. */
export interface IMusicVolumeState {
    /** The slider's value, 0 to 100. */
    position: number;
    /** Where the centre of the slider's handle is drawn, as a fraction of the slider's width. */
    handleAt: number;
    /** The percentage the tool shows beside the slider, such as "50%". */
    percentShown: string;
    /** The volume of the tool's own player, the one its Play button drives. */
    playerVolume: number;
    /** The page's data-backgroundaudiovolume, or null when it has none. */
    pageVolume: string | null;
}

/** Read the Music tool's volume slider and the volume it has set for the page being edited. */
export async function getMusicVolumeState(
    page: Page,
): Promise<IMusicVolumeState> {
    const frame = await openMusicTool(page);
    const slider = frame.locator(".musicVolumeSlider");
    const handle = slider.locator(".rc-slider-handle");
    const sliderBox = await slider.boundingBox();
    const handleBox = await handle.boundingBox();
    if (!sliderBox || !handleBox)
        throw new Error("The Music tool's volume slider is not on the screen.");
    return {
        position: Number(await handle.getAttribute("aria-valuenow")),
        handleAt:
            (handleBox.x + handleBox.width / 2 - sliderBox.x) / sliderBox.width,
        percentShown: (
            await frame.locator("#musicVolumePercent").innerText()
        ).trim(),
        playerVolume: await frame
            .locator("#musicPlayer")
            .evaluate((audio: HTMLAudioElement) => audio.volume),
        pageVolume: await editablePageFrame(page)
            .locator(".bloom-page")
            .first()
            .getAttribute("data-backgroundaudiovolume"),
    };
}

/**
 * Click the Music tool's volume slider at `fraction` of its width from its left end, with a real
 * press and release of the mouse, as a person does to set the music's volume.
 */
export async function clickMusicVolumeSlider(
    page: Page,
    fraction: number,
): Promise<void> {
    const frame = await openMusicTool(page);
    const slider = frame.locator(".musicVolumeSlider");
    await expect(
        slider,
        "The Music tool's volume slider is disabled; it is enabled only on a page that starts new music.",
    ).not.toHaveClass(/rc-slider-disabled/);
    const box = await slider.boundingBox();
    if (!box)
        throw new Error("The Music tool's volume slider is not on the screen.");
    await realClickAt(
        page,
        box.x + box.width * fraction,
        box.y + box.height / 2,
    );
}

/**
 * The volume Bloom Player has given its background music player, or undefined when it has no
 * music player.
 */
export async function getPreviewMusicVolume(
    player: Frame,
): Promise<number | undefined> {
    return player.evaluate(
        () =>
            (document.getElementById("music-player") as HTMLAudioElement | null)
                ?.volume,
    );
}

/**
 * The data-backgroundaudiovolume attribute of each page in the book's HTML file on disk, by page
 * id: null when the page has none. `page` is used only as a DOM parser.
 */
export async function readSavedPageMusicVolume(
    page: Page,
    bookFolder: string,
): Promise<Record<string, string | null>> {
    return readSavedPageAttribute(
        page,
        bookFolder,
        "data-backgroundaudiovolume",
    );
}

/**
 * One attribute of each page in the book's HTML file on disk, by page id: null when the page has
 * none. `page` is used only as a DOM parser.
 */
async function readSavedPageAttribute(
    page: Page,
    bookFolder: string,
    attribute: string,
): Promise<Record<string, string | null>> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, name }) => {
            const dom = new DOMParser().parseFromString(source, "text/html");
            const result: Record<string, string | null> = {};
            for (const p of Array.from(dom.querySelectorAll(".bloom-page[id]")))
                result[p.id] = p.getAttribute(name);
            return result;
        },
        { source: html, name: attribute },
    );
}

/** One thing that an audio player did, noted by startNotingAudio. */
export interface IAudioEvent {
    /**
     * "play" when the player was told to play, "playing" when sound began (or began again after
     * a stall), "pause" or "ended". "progress" is how far a player that was still playing had got
     * when another player of the document ended.
     */
    event: "play" | "playing" | "pause" | "ended" | "progress";
    /**
     * When it happened, in milliseconds since 1970 (performance.timeOrigin + performance.now()),
     * so that times noted in different frames of Bloom can be compared.
     */
    at: number;
    /** The id of the audio element. */
    player: string;
    /**
     * The name of the file it was playing, from its address, such as "song.mp3" or, for a
     * recording that the toolbox asks Bloom for through api/audio/wavFile?id=…/audio/<id>.wav,
     * "<id>.wav".
     */
    file: string;
    /** How far into the file the player was, in seconds. */
    currentTime: number;
}

/**
 * Start noting, in `frame`'s document, each time one of its audio elements starts, pauses or ends,
 * and, when one ends, how far each other one that is still playing has got (a "progress" event), so
 * that a player that stalled while it seemed to play can be told from one that went on.
 * The Motion tool's Preview plays the page's music through the toolbox's #pzMusicPlayer and the
 * narration through its #player; Bloom Player plays music through its #music-player. Called again
 * on the same frame, it empties the record. Read it with getNotedAudio.
 */
export async function startNotingAudio(frame: Frame): Promise<void> {
    await frame.evaluate(() => {
        const w = window as unknown as { e2eAudio?: unknown[] };
        if (w.e2eAudio) {
            w.e2eAudio.length = 0;
            return;
        }
        const events: unknown[] = [];
        w.e2eAudio = events;
        // A media element's events do not bubble, so they are caught on their way down.
        for (const type of ["play", "playing", "pause", "ended"])
            document.addEventListener(
                type,
                (e) => {
                    const media = e.target;
                    if (!(media instanceof HTMLMediaElement)) return;
                    const at = performance.timeOrigin + performance.now();
                    const note = (player: HTMLMediaElement, event: string) => {
                        const src = decodeURIComponent(
                            player.getAttribute("src") ?? "",
                        );
                        events.push({
                            event,
                            at,
                            player: player.id,
                            file:
                                /([^/?&=]+\.(?:wav|mp3|ogg|m4a))(?:[?&#]|$)/i.exec(
                                    src,
                                )?.[1] ?? src,
                            currentTime: player.currentTime,
                        });
                    };
                    note(media, type);
                    if (type === "ended")
                        for (const other of Array.from(
                            document.querySelectorAll("audio, video"),
                        ))
                            if (
                                other !== media &&
                                other instanceof HTMLMediaElement &&
                                !other.paused &&
                                !other.ended
                            )
                                note(other, "progress");
                },
                true,
            );
    });
}

/** What startNotingAudio has noted in `frame` since it was last called there. */
export async function getNotedAudio(frame: Frame): Promise<IAudioEvent[]> {
    return frame.evaluate(
        () => (window as unknown as { e2eAudio: IAudioEvent[] }).e2eAudio,
    );
}

/**
 * The files that `player` began to make heard from their start, in order, from what
 * startNotingAudio noted: each "playing" at the start of its file. A file that was started and
 * stopped again before any sound came is not in the list; one that was heard and then started over
 * is in it twice. A stall in the middle of a file is not a new start.
 */
export function filesHeardFromTheStart(
    audio: IAudioEvent[],
    player: string,
): string[] {
    return audio
        .filter(
            (e) =>
                e.player === player &&
                e.event === "playing" &&
                e.currentTime < 0.1,
        )
        .map((e) => e.file);
}

/**
 * Check that the music `file` played all the way through a page's narration: `audio` as
 * startNotingAudio noted it in the frame that plays the music, and `narrationStart` and
 * `narrationEnd` the times (as it notes them) of the first recording's start and the last one's
 * end. The music should have begun to sound by half a second after the first recording started,
 * not have paused or ended before the last recording ended, and have got as far into the song as
 * the narration lasted, so that a player stuck loading does not pass: by when it stopped, or, when
 * it went on playing, by when the last recording ended (startNotingAudio's "progress" event).
 */
export function expectMusicThroughNarration(
    audio: IAudioEvent[],
    file: string,
    narrationStart: number,
    narrationEnd: number,
    what: string,
): void {
    const tolerance = 500;
    const music = audio.filter((e) => e.file === file);
    const sounding = music.find((e) => e.event === "playing");
    const stopped = music.find(
        (e) =>
            (e.event === "pause" || e.event === "ended") &&
            e.at >= (sounding?.at ?? 0),
    );
    // How far the song had got when it stopped, or else when the last recording ended.
    const reached =
        stopped ??
        music.find(
            (e) => e.event === "progress" && e.at >= narrationEnd - tolerance,
        );
    const narrationSeconds = (narrationEnd - narrationStart) / 1000;
    const seconds = (ms: number) => Math.round(ms) / 1000;
    expect(
        {
            startedWithTheNarration:
                !!sounding && sounding.at <= narrationStart + tolerance,
            playedUntilTheNarrationEnded:
                !!sounding && (!stopped || stopped.at >= narrationEnd),
            gotAsFarAsTheNarrationLasted:
                !!reached &&
                reached.currentTime >= narrationSeconds - tolerance / 1000,
        },
        `in ${what}, the page's music (${file}) should play all through the narration, which lasted ${seconds(narrationEnd - narrationStart)} s; its player did: ${JSON.stringify(
            music.map((e) => ({
                event: e.event,
                atSecondsFromNarrationStart: seconds(e.at - narrationStart),
                currentTime: Math.round(e.currentTime * 100) / 100,
            })),
        )}`,
    ).toEqual({
        startedWithTheNarration: true,
        playedUntilTheNarrationEnded: true,
        gotAsFarAsTheNarrationLasted: true,
    });
}
