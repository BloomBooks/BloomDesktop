// The Edit tab's toolbox, and the Talking Book tool inside it: opening them, reading the sentences
// the tool marks, reading the colors the tool highlights the current segment with, and getting
// narration onto a page and playing it back with the tool's Check button.
//
// While the tool is open it highlights the segment that the next recording would go into. In the
// Edit tab that highlight is a CSS ::highlight() pseudo-element that the tool registers in the page
// frame (audioHighlightManager.ts), and its colors come from two CSS variables the tool sets on
// the page's root element from the style's Highlighting settings in the Format dialog. Reading those
// two things is how a test checks "the current segment is highlighted in the colors I chose".
//
// RECORDING needs a real microphone, which the machine that runs the suite may not have (see
// AUTOMATION-DEBT.md, "Recording audio needs a real microphone"). So a test in the suite never
// records. On a machine that has a microphone, an agent looking into a problem can, with
// `recordWithSpeak`. A test has two ways around it, and they are for different jobs:
//
//  - `addNarration` is SETUP. It puts an mp3 where a recording would have gone, which is all it
//    takes, because the mp3's NAME is what ties it to the text: opening the Talking Book tool
//    marks each sentence with an id, and Bloom looks for `audio/<that id>.mp3`. A test that just
//    needs a book with narration uses this.
//  - `importNarration` drives the tool's real Import Recording button, for the one test whose
//    subject IS that button. It is not a general way to seed audio: Bloom offers Import Recording
//    only in whole-text-box recording mode and only to a Pro subscription.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { apiPost, getUiString } from "./api";
import {
    bookFolderBeingEdited,
    clickInGroup,
    editablePageFrame,
} from "./bookMaking";
import { cssColorToHex } from "./cssValues";
import { getExpandedTool, isToolboxShowing } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** The full path of the mp3 the suite uses when a test just needs SOME narration. */
export const sampleNarrationFile = Path.join(
    Path.dirname(fileURLToPath(import.meta.url)),
    "../fixtures/audio/sample.mp3",
);

/** The name the tool registers its current-segment highlight under (audioHighlightManager.ts). */
const CURRENT_HIGHLIGHT = "bloom-audio-current";
/**
 * The names it registers the segments of a split recording under, in turn. While the current text
 * box shows as split, the tool highlights its segments this way instead of as current.
 */
const SPLIT_HIGHLIGHTS = [
    "bloom-audio-split-1",
    "bloom-audio-split-2",
    "bloom-audio-split-3",
];
const BACKGROUND_VAR = "--bloom-audio-current-highlight-background";
const TEXT_VAR = "--bloom-audio-current-highlight-color";

/** The colors the Talking Book tool is highlighting the current segment with, as "#rrggbb". */
export interface IAudioHighlightColors {
    background: string;
    text: string;
}

/** One sentence the Talking Book tool has marked as recordable. */
export interface INarrationSentence {
    /**
     * The sentence's id, which is also the base name of the file in `audio/` that its narration
     * goes into. Bloom generates these, so a test reads them rather than choosing them.
     */
    id: string;
    /** The language of the text box the sentence is in. */
    languageTag: string;
    /** The sentence's text, for failure messages. */
    text: string;
}

/**
 * Open the Edit tab's toolbox, the way a person clicks the hamburger at its top right, and wait
 * until the Talking Book tool has marked at least one sentence on the page.
 *
 * The toolbox starts closed for a new book, and its first tool is Talking Book, already expanded;
 * so opening the panel is all it takes to put that tool to work. Marking the sentences is a side
 * effect of the tool becoming active. The tool may mark one text box a moment before another, so
 * this can return while some boxes are still unmarked: a caller that needs the sentences of a
 * particular box waits for them with waitForSentencesMarked. Does nothing if the toolbox is
 * already open.
 */
export async function openToolboxWithTalkingBook(page: Page): Promise<void> {
    if (!(await toolboxToggle(page).isChecked())) {
        await page
            .locator('label.pure-toggle-label[for="pure-toggle-right"]')
            .click();
        await expect(
            toolboxToggle(page),
            "Clicking the toolbox hamburger did not open the toolbox.",
        ).toBeChecked({ timeout: slowed(30000) });
    }
    await expect
        .poll(async () => (await getNarrationSentences(page)).length, {
            timeout: slowed(60000),
            message:
                "Opening the toolbox never got the Talking Book tool to mark any sentence on this page as recordable. A page with no text has none to mark.",
        })
        .toBeGreaterThan(0);
}

/**
 * Wait until the Talking Book tool has marked each of `sentences`, in order, as a sentence to
 * record in the `languageTag` box of the first translation group `groupSelector` picks (such as
 * ".bloom-imageDescription" or ".bookTitle"), and return their ids, which name their recordings.
 * The tool must be open on the page being edited.
 */
export async function waitForSentencesMarked(
    page: Page,
    groupSelector: string,
    languageTag: string,
    sentences: string[],
): Promise<string[]> {
    const marked = editablePageFrame(page)
        .locator(groupSelector)
        .first()
        .locator(`.bloom-editable[lang="${languageTag}"] .audio-sentence[id]`);
    await expect
        .poll(
            async () =>
                (await marked.allTextContents()).map((text) => text.trim()),
            {
                timeout: slowed(30000),
                message: `The Talking Book tool did not mark each sentence of "${groupSelector}" for recording.`,
            },
        )
        .toEqual(sentences);
    return marked.evaluateAll((elements) => elements.map((e) => e.id));
}

/**
 * Every sentence the Talking Book tool has marked on the page being shown, in document order.
 * Empty until the toolbox has been opened on this page -- the marking is the tool's work, not the
 * page's.
 *
 * The sentences are found and read in one script, so that the tool cannot mark the box again in
 * between. A locator's evaluateAll finds the elements in one call into the page and runs its
 * function in another; when the tool rewrites the box's markup between the two (it marks a page
 * again a moment after it opens), the function reads spans that are no longer in the page, which
 * keep their ids and text but have no box, and so no language, around them.
 */
export async function getNarrationSentences(
    page: Page,
): Promise<INarrationSentence[]> {
    return editablePageFrame(page).evaluate(() =>
        Array.from(document.querySelectorAll(".audio-sentence[id]")).map(
            (element) => ({
                id: element.id,
                languageTag:
                    element.closest("[lang]")?.getAttribute("lang") ?? "",
                text: element.textContent ?? "",
            }),
        ),
    );
}

/**
 * Wait until the Talking Book tool is highlighting a current segment on the page being edited, and
 * return the colors it is using. Throws, naming the tool, if no highlight appears: the tool has to
 * be open (see helpers/toolbox.ts) and the page has to have some text.
 */
export async function getCurrentAudioHighlightColors(
    page: Page,
): Promise<IAudioHighlightColors> {
    const read = () =>
        editablePageFrame(page).evaluate(
            ({ name, backgroundVar, textVar }) => {
                const highlights = (
                    CSS as unknown as { highlights?: Map<string, unknown> }
                ).highlights;
                const style = document.documentElement.style;
                return {
                    registered: !!highlights?.has(name),
                    background: style.getPropertyValue(backgroundVar),
                    text: style.getPropertyValue(textVar),
                };
            },
            {
                name: CURRENT_HIGHLIGHT,
                backgroundVar: BACKGROUND_VAR,
                textVar: TEXT_VAR,
            },
        );
    await expect
        .poll(async () => (await read()).registered, {
            timeout: slowed(30000),
            message:
                "The Talking Book tool never highlighted a current segment on the page. " +
                "It has to be open, and the page has to have text.",
        })
        .toBe(true);
    const { background, text } = await read();
    return {
        background: cssColorToHex(background),
        text: cssColorToHex(text),
    };
}

/**
 * The text of the segment the Talking Book tool is highlighting as current on the page being
 * edited, which is where the next recording would go. For a text box that shows as split into timed
 * segments, that is all of its segments. Waits until the tool highlights something; the tool has to be open, and the page has
 * to have text.
 */
export async function getCurrentAudioSegmentText(page: Page): Promise<string> {
    let text: string | undefined;
    await expect
        .poll(
            async () => {
                text = await readHighlightedText(page);
                return !!text;
            },
            {
                timeout: slowed(30000),
                message:
                    "The Talking Book tool never highlighted a current segment with text in it. " +
                    "It has to be open, and the page has to have text.",
            },
        )
        .toBe(true);
    return text ?? "";
}

/**
 * The text that the tool is highlighting at this moment, as current or as the segments of a split
 * text box, or undefined when it is highlighting none.
 */
async function readHighlightedText(page: Page): Promise<string | undefined> {
    return editablePageFrame(page).evaluate(
        (names) => {
            const highlights = (
                CSS as unknown as {
                    highlights?: Map<string, Iterable<AbstractRange>>;
                }
            ).highlights;
            const ranges = names
                .flatMap((name) => [...(highlights?.get(name) ?? [])])
                .map((range) => {
                    const live = document.createRange();
                    live.setStart(range.startContainer, range.startOffset);
                    live.setEnd(range.endContainer, range.endOffset);
                    return live;
                });
            if (ranges.length === 0) return undefined;
            // The segments take the split names in turn, so put them back in reading order.
            return ranges
                .sort((a, b) =>
                    a.compareBoundaryPoints(Range.START_TO_START, b),
                )
                .map((range) => range.toString())
                .join("")
                .trim();
        },
        [CURRENT_HIGHLIGHT, ...SPLIT_HIGHLIGHTS],
    );
}

/** One text box on the page being edited, as the Talking Book tool has marked it. */
export interface ITextBoxRecordings {
    languageTag: string;
    text: string;
    /** The mode stored on the box (data-audiorecordingmode): "Sentence", "TextBox" or undefined. */
    storedMode: string | undefined;
    /** Whether the whole box is marked as one recording, rather than its sentences. */
    isOneRecording: boolean;
    /** Whether that one recording has been split into timed segments (Adjust Timings). */
    isSplit: boolean;
    /** What the box is recorded as: itself, or each of its sentences. */
    recordings: {
        /** The id of the marked text, which names its file in the book's audio folder. */
        id: string;
        text: string;
        /** Whether that file exists. */
        hasAudio: boolean;
    }[];
}

/** What getTalkingBookState reports. */
export interface ITalkingBookState {
    /**
     * The mode whose radio is chosen. It can differ from the current box's storedMode: without the
     * subscription that By Whole Text Box needs, the tool goes to By Sentence for a box that is
     * stored as TextBox and has no recording.
     */
    mode: RecordingModeLabel;
    /** Whether By Whole Text Box is withheld for want of a subscription. */
    wholeTextBoxNeedsSubscription: boolean;
    /** The text that the next recording would be of. Undefined when the cursor is in no such text. */
    currentText: string | undefined;
    /** Each text box showing on the page that has text in it. */
    boxes: ITextBoxRecordings[];
}

/**
 * The state of the Talking Book tool and of every text box showing on the page: the modes, what is
 * marked for recording, and which of it has an audio file. Waits until the tool has set itself up
 * on the page. The tool must be open (expandToolByHeader).
 */
export async function getTalkingBookState(
    page: Page,
): Promise<ITalkingBookState> {
    if (
        !(await isToolboxShowing(page)) ||
        (await getExpandedTool(page)) !== "talkingBook"
    )
        throw new Error(
            'The Talking Book tool is not open; call expandToolByHeader(page, "talkingBook") first.',
        );
    const frame = toolboxFrame(page);
    const checkedRadio = `input[type="radio"]:is(${Object.values(
        RECORDING_MODE_VALUE,
    )
        .map((value) => `[value="${value}"]`)
        .join(",")}):checked`;
    const speak = await talkingBookButton(page, "Speak");
    let currentText: string | undefined;
    // A page that has just loaded has no highlight until the tool has set itself up on it. When
    // the cursor is in no recordable text there is never one, and then the tool disables Speak.
    await expect
        .poll(
            async () => {
                currentText = await readHighlightedText(page);
                return (
                    (await frame.locator(checkedRadio).count()) === 1 &&
                    (!!currentText || !(await speak.isEnabled()))
                );
            },
            {
                timeout: slowed(30000),
                message:
                    "The Talking Book tool never settled on this page: it neither highlighted a text to record nor disabled Speak.",
            },
        )
        .toBe(true);
    const value = await frame.locator(checkedRadio).getAttribute("value");
    const boxes = await editablePageFrame(page)
        .locator(".bloom-page .bloom-editable:visible")
        .evaluateAll((elements) =>
            (elements as HTMLElement[])
                .filter((box) => box.innerText.trim())
                .map((box) => ({
                    languageTag: box.lang,
                    text: box.innerText.trim(),
                    storedMode: box.dataset.audiorecordingmode,
                    isOneRecording: box.classList.contains("audio-sentence"),
                    isSplit: box.classList.contains("bloom-postAudioSplit"),
                    recordings: [
                        ...(box.classList.contains("audio-sentence")
                            ? [box]
                            : []),
                        ...box.querySelectorAll<HTMLElement>(".audio-sentence"),
                    ].map((e) => ({ id: e.id, text: e.innerText.trim() })),
                })),
        );
    const bookFolder = bookFolderBeingEdited(page);
    return {
        mode: (Object.keys(RECORDING_MODE_VALUE) as RecordingModeLabel[]).find(
            (label) => RECORDING_MODE_VALUE[label] === value,
        )!,
        wholeTextBoxNeedsSubscription: await isInert(
            recordingModeRadio(page, "By Whole Text Box"),
        ),
        currentText,
        boxes: boxes.map((box) => ({
            ...box,
            recordings: box.recordings.map((r) => ({
                ...r,
                hasAudio: fs.existsSync(narrationFilePath(bookFolder, r.id)),
            })),
        })),
    };
}

/**
 * Record the current text with the machine's microphone, as a person does: press Speak, hold it for
 * `holdMs` once the tool shows that it is recording, and let go. Waits until the audio file is
 * complete and the tool offers to play it, and returns the recording's id and file. Throws with
 * Bloom's reason when it refuses to record.
 *
 * Not for a test in the suite: see "RECORDING" at the top of this file. The tool must be open.
 */
export async function recordWithSpeak(
    page: Page,
    holdMs = 1500,
): Promise<{ id: string; file: string; bytes: number }> {
    const speak = await talkingBookButton(page, "Speak");
    await expect(
        speak,
        "Speak is disabled; it needs the cursor in a text box that has text.",
    ).toBeEnabled({ timeout: slowed(30000) });
    const asks = (endpoint: string) => (r: { url: () => string }) =>
        r.url().includes(`/bloom/api/audio/${endpoint}`);
    const picture = speak.locator("img");
    await picture.hover();

    const starting = page.waitForResponse(asks("startRecord"), {
        timeout: slowed(15000),
    });
    const ending = page.waitForResponse(asks("endRecord"), {
        timeout: slowed(30000) + holdMs,
    });
    // It is awaited only below, and an error before then must not be reported as unhandled.
    ending.catch(() => {});
    let id: string;
    await page.mouse.down();
    try {
        const started = await starting;
        if (!started.ok())
            throw new Error(
                `Bloom would not start recording: ${started.statusText()}`,
            );
        id = new URL(started.url()).searchParams.get("id") ?? "";
        await expect(
            picture,
            "Speak never showed that it was recording.",
        ).toHaveAttribute("src", /record_active\.svg$/, {
            timeout: slowed(15000),
        });
        // How long to speak for, so there is no condition to wait for. John approved this fixed
        // delay on 2026-12-16, as the root AGENTS.md asks.
        await page.waitForTimeout(holdMs);
    } finally {
        await page.mouse.up();
    }
    const ended = await ending;
    if (!ended.ok())
        throw new Error(
            `Bloom did not keep the recording: ${ended.statusText()}`,
        );

    // Bloom writes a .wav, encodes it as the .mp3, and then deletes it, all after it has answered.
    const file = narrationFilePath(bookFolderBeingEdited(page), id);
    await expect
        .poll(
            () =>
                fs.existsSync(file) &&
                !fs.existsSync(file.replace(/mp3$/, "wav")),
            {
                timeout: slowed(20000),
                message: `The recording was lost: Bloom never finished ${file}. Its log may say why; recording again usually works.`,
            },
        )
        .toBe(true);
    await expect(
        checkButton(page),
        "The tool never offered to play the new recording.",
    ).toBeEnabled({ timeout: slowed(15000) });
    return { id, file, bytes: fs.statSync(file).size };
}

/**
 * The Talking Book tool's recording mode that is chosen, as the English label of its radio (see
 * setRecordingMode). Opens the tool's Advanced section, where the radios are, and waits until one
 * of them is checked: the tool shows the radios with neither checked (RecordingMode.Unknown) until
 * it has settled the page's mode in handleNewPageReady.
 */
export async function getRecordingMode(
    page: Page,
): Promise<RecordingModeLabel> {
    await openAdvancedSection(page);
    const values = Object.values(RECORDING_MODE_VALUE)
        .map((value) => `[value="${value}"]`)
        .join(",");
    const value = await toolboxFrame(page)
        .locator(`input[type="radio"]:is(${values}):checked`)
        .getAttribute("value", { timeout: slowed(30000) });
    const mode = (
        Object.keys(RECORDING_MODE_VALUE) as RecordingModeLabel[]
    ).find((label) => RECORDING_MODE_VALUE[label] === value);
    if (!mode)
        throw new Error(
            `The Talking Book tool has the recording mode "${value}" checked, which is none of ` +
                `${Object.values(RECORDING_MODE_VALUE).join(", ")}.`,
        );
    return mode;
}

/**
 * Give one language's text on the page being shown the narration in `mp3Path` -- the state a
 * person reaches by recording it -- by copying that mp3 to the file Bloom looks for, once per
 * sentence in that language.
 *
 * This is SETUP, not a UI path: recording needs a microphone. What makes it faithful rather than a
 * fabrication is that Bloom's own tool decided which sentences exist and what their ids are (see
 * openToolboxWithTalkingBook, which must have run on this page); all this adds is the audio file
 * that a recording would have written, under the name Bloom derives from the id.
 *
 * `bookFolder` is the book's folder on disk; `mp3Path` is absolute or relative to src/BloomE2E.
 * Returns the ids that now have narration. Nothing in the page changes, so a caller that wants
 * Bloom to notice has to make Bloom re-read the book -- entering the Publish tab does.
 */
export async function addNarration(
    page: Page,
    bookFolder: string,
    languageTag: string,
    mp3Path: string = sampleNarrationFile,
): Promise<string[]> {
    const sentences = await getNarrationSentences(page);
    const wanted = sentences.filter((s) => s.languageTag === languageTag);
    if (wanted.length === 0)
        throw new Error(
            `The page has no "${languageTag}" sentence to narrate. It has: ` +
                `${JSON.stringify(sentences.map((s) => `${s.languageTag}: ${s.text}`))}. ` +
                "A language whose box is empty, or which the book is not showing, gets no sentence.",
        );

    const ids = wanted.map((s) => s.id);
    await addNarrationToSentences(page, bookFolder, ids, mp3Path);
    return ids;
}

/**
 * Give the sentences of the page being shown whose ids are `ids` the narration in `mp3Path`, as
 * addNarration does for a whole language: for a test whose texts need recordings that differ from
 * each other. Every id must be one that the Talking Book tool marked on the page
 * (openToolboxWithTalkingBook, or waitForSentencesMarked, which returns them); the error lists the
 * ones it marked when one is not.
 */
export async function addNarrationToSentences(
    page: Page,
    bookFolder: string,
    ids: string[],
    mp3Path: string = sampleNarrationFile,
): Promise<void> {
    const marked = (await getNarrationSentences(page)).map((s) => s.id);
    const unmarked = ids.filter((id) => !marked.includes(id));
    if (unmarked.length > 0)
        throw new Error(
            `The Talking Book tool marked no sentence with the id ${unmarked.join(", ")} on the page. ` +
                `It marked: ${marked.join(", ")}.`,
        );
    const audioFolder = Path.join(bookFolder, "audio");
    fs.mkdirSync(audioFolder, { recursive: true });
    for (const id of ids)
        fs.copyFileSync(
            Path.resolve(mp3Path),
            narrationFilePath(bookFolder, id),
        );
}

/** The languages that have a narration file in the book on disk, whatever Bloom thinks. */
export function getNarratedLanguages(
    sentences: INarrationSentence[],
    bookFolder: string,
): string[] {
    const audioFolder = Path.join(bookFolder, "audio");
    const narrated = sentences.filter((sentence) =>
        fs.existsSync(Path.join(audioFolder, `${sentence.id}.mp3`)),
    );
    return [...new Set(narrated.map((s) => s.languageTag))].sort();
}

/**
 * Import `mp3Path` as the narration of one language's box on the page being shown, through the
 * tool's real Import Recording button: click in the box, switch to whole-text-box recording mode,
 * open the Advanced section, and import.
 *
 * Only for the test whose subject is that button. Bloom enables it solely in whole-text-box mode
 * and solely for a Pro subscription, so a caller has to have granted one (see
 * helpers/collectionSettings.ts setBranding); and the narration it makes covers the whole box
 * rather than a sentence. Every other test wants addNarration.
 *
 * The button ends in a native file chooser, which Playwright cannot dismiss, so this pre-answers
 * it through Bloom's e2e hook before clicking (see E2eTestingApi's nextFileToChoose).
 *
 * `bookFolder` is needed to wait for the import to finish -- see the comment on the wait below.
 * `groupIndex` picks the box when `groupSelector` matches more than one group on the page.
 * `afterPressingImport` runs straight after the button is pressed, before the import is waited for.
 */
export async function importNarration(
    page: Page,
    bookFolder: string,
    groupSelector: string,
    languageTag: string,
    mp3Path: string = sampleNarrationFile,
    groupIndex = 0,
    afterPressingImport?: () => void,
): Promise<void> {
    await clickInGroup(page, groupSelector, languageTag, groupIndex);
    await importNarrationIntoCurrentBox(
        page,
        bookFolder,
        mp3Path,
        afterPressingImport,
    );
}

/**
 * Import `mp3Path` as the narration of the box that the Talking Book tool has current, as
 * importNarration does after clicking in a box: switch to whole-text-box recording mode, open the
 * Advanced section, and import. For a box that a test makes current some other way, such as a
 * canvas element's, whose text Bloom does not give the focus on a click while the tool is open.
 * `afterPressingImport` runs straight after the button is pressed, before the import is waited for.
 */
export async function importNarrationIntoCurrentBox(
    page: Page,
    bookFolder: string,
    mp3Path: string,
    afterPressingImport?: () => void,
): Promise<void> {
    const audioFolder = Path.join(bookFolder, "audio");
    const before = new Set(narrationFilesIn(audioFolder));

    await pressImportRecording(page, mp3Path, afterPressingImport);

    // The import is several round trips -- choose the file, find the book's audio folder, copy,
    // then write the markup -- so wait for its RESULT: a new narration file on disk that holds
    // every byte of `mp3Path`. Waiting on the page instead does not work: the tool has already
    // marked the text box as recordable, so every DOM signal a caller might poll is true before
    // the import begins. Nor does waiting for the file to appear: Bloom's copy creates the file
    // as it starts and keeps it locked until it ends, so a caller that reads it then gets EBUSY.
    const imported = fs.readFileSync(Path.resolve(mp3Path));
    await expect
        .poll(
            () =>
                narrationFilesIn(audioFolder)
                    .filter((name) => !before.has(name))
                    .some((name) =>
                        fileHoldsAudio(Path.join(audioFolder, name), imported),
                    ),
            {
                timeout: slowed(60000),
                message: `Importing "${mp3Path}" never left a new narration file in ${audioFolder} that holds all of its audio.`,
            },
        )
        .toBe(true);
}

/**
 * Wait until the `languageTag` box of the first translation group `groupSelector` picks holds one
 * whole-text-box recording, as Import Recording leaves it: the box itself is marked as the
 * recording, and no sentence inside it is. Returns the box's id, which names its recording in
 * audio/; fails when that file is missing.
 */
export async function waitForWholeBoxRecording(
    page: Page,
    bookFolder: string,
    groupSelector: string,
    languageTag: string,
): Promise<string> {
    const box = editablePageFrame(page)
        .locator(groupSelector)
        .first()
        .locator(`.bloom-editable[lang="${languageTag}"]`);
    await expect(
        box,
        `The ${languageTag} box of "${groupSelector}" is not marked as one whole-text-box recording.`,
    ).toHaveClass(/\baudio-sentence\b/, { timeout: slowed(15000) });
    await expect(
        box.locator(".audio-sentence"),
        `The ${languageTag} box of "${groupSelector}" still holds sentence recordings.`,
    ).toHaveCount(0, { timeout: slowed(15000) });
    const id = (await box.getAttribute("id")) ?? "";
    expect(
        fs.existsSync(narrationFilePath(bookFolder, id)),
        `The ${languageTag} box of "${groupSelector}" has no recording at ${narrationFilePath(bookFolder, id)}.`,
    ).toBe(true);
    return id;
}

/**
 * Replace the whole-text-box recording of one language's box on the page being shown with
 * `mp3Path`, through the tool's real Import Recording button, answering "Replace" when Bloom asks
 * whether to replace the audio. This is how a test "records again" over narration the box already
 * has, since recording itself needs a microphone. Returns the id of the recording it replaced,
 * which is also the base name of its file in `audio/`.
 *
 * The box must already hold a whole-text-box recording (see importNarration), and the same
 * subscription rule applies. Waits until the box's narration file holds the bytes of `mp3Path`, so
 * `mp3Path` has to differ from what is there. `afterPressingImport` runs straight after the button
 * is pressed, before Bloom's question is waited for.
 */
export async function replaceNarrationByImport(
    page: Page,
    bookFolder: string,
    groupSelector: string,
    languageTag: string,
    mp3Path: string,
    afterPressingImport?: () => void,
): Promise<string> {
    const box = await clickInGroup(page, groupSelector, languageTag);
    const id = await box.evaluate((element) =>
        element.classList.contains("audio-sentence") ? element.id : "",
    );
    if (!id)
        throw new Error(
            `The "${languageTag}" box of "${groupSelector}" holds no whole-text-box recording to replace.`,
        );
    const narrationFile = narrationFilePath(bookFolder, id);
    const isReplaced = () => narrationIs(bookFolder, id, mp3Path) === true;
    await expect
        .poll(() => narrationIs(bookFolder, id, mp3Path), {
            timeout: slowed(30000),
            message: `${narrationFile} is missing, or already holds the audio of ${mp3Path}, so replacing it would show nothing.`,
        })
        .toBe(false);

    await clickImportRecording(
        page,
        groupSelector,
        languageTag,
        mp3Path,
        0,
        afterPressingImport,
    );

    // Bloom asks before an import replaces a box's recording (handleImportRecordingClick in
    // audioRecording.ts), and the file must stay as it was until the question is answered.
    const replaceButton = page.getByRole("button", {
        name: "Replace",
        exact: true,
    });
    await expect(
        replaceButton,
        "Import Recording did not ask whether to replace the box's recording.",
    ).toBeVisible({ timeout: slowed(30000) });
    expect(
        isReplaced(),
        `${narrationFile} was replaced before Bloom's question was answered.`,
    ).toBe(false);
    await replaceButton.click();
    await expect
        .poll(isReplaced, {
            timeout: slowed(60000),
            message: `Importing "${mp3Path}" never replaced ${narrationFile}.`,
        })
        .toBe(true);
    return id;
}

/**
 * Click in one language's box, put the tool in whole-text-box mode, and press its Import Recording
 * button with the native file chooser pre-answered by `mp3Path`. Returns without waiting for the
 * import; each caller waits for the result it expects. `afterPressingImport` runs straight after the
 * press, for a test that holds something back until then.
 */
export async function clickImportRecording(
    page: Page,
    groupSelector: string,
    languageTag: string,
    mp3Path: string,
    groupIndex = 0,
    afterPressingImport?: () => void,
): Promise<void> {
    await clickInGroup(page, groupSelector, languageTag, groupIndex);
    await pressImportRecording(page, mp3Path, afterPressingImport);
}

/**
 * Put the tool in whole-text-box mode for the box it has current, and press its Import Recording
 * button with the native file chooser pre-answered by `mp3Path`. Returns without waiting for the
 * import. `afterPressingImport` runs straight after the press.
 */
async function pressImportRecording(
    page: Page,
    mp3Path: string,
    afterPressingImport?: () => void,
): Promise<void> {
    await setRecordingMode(page, "By Whole Text Box");
    await openAdvancedSection(page);

    const importButton = toolboxFrame(page).locator("#import-recording-button");
    await importButton.waitFor({ state: "visible", timeout: slowed(30000) });
    await expect(
        importButton,
        "Import Recording is disabled. Bloom offers it only in whole-text-box recording mode, and only to a Pro subscription.",
    ).toBeEnabled({ timeout: slowed(30000) });

    // Answer the chooser before opening it: once a native dialog is up, nothing here can close it.
    await armFileChooser(page, Path.resolve(mp3Path));
    await importButton.click();
    afterPressingImport?.();
}

/**
 * The file Bloom plays for the sentence or text box with this id: Bloom names a narration file
 * after the id of the text it belongs to. The file exists only once that text has narration.
 */
export function narrationFilePath(bookFolder: string, id: string): string {
    return Path.join(bookFolder, "audio", `${id}.mp3`);
}

/**
 * Whether the narration Bloom plays for the text with this id is exactly the audio in `mp3Path`.
 * Undefined when there is no saying: the text has no narration file, or Bloom has the file open
 * for itself at this moment, as it does briefly while it copies or loads one.
 */
function narrationIs(
    bookFolder: string,
    id: string,
    mp3Path: string,
): boolean | undefined {
    return fileHoldsAudio(
        narrationFilePath(bookFolder, id),
        fs.readFileSync(Path.resolve(mp3Path)),
    );
}

/**
 * Whether `file` holds exactly the bytes `audio`. Undefined when there is no saying: `file` does
 * not exist, or Bloom has it open for itself at this moment, as it does while it copies or loads
 * one.
 */
function fileHoldsAudio(file: string, audio: Buffer): boolean | undefined {
    if (!fs.existsSync(file)) return undefined;
    let contents: Buffer;
    try {
        contents = fs.readFileSync(file);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EBUSY") return undefined;
        throw error;
    }
    return contents.equals(audio);
}

/**
 * Assert that the narration Bloom plays for the text with this id is exactly the audio in
 * `mp3Path`: the file named after the id holds those bytes. `message` says what it means when it
 * does not.
 */
export async function expectNarrationToBe(
    bookFolder: string,
    id: string,
    mp3Path: string,
    message: string,
): Promise<void> {
    await expect
        .poll(() => narrationIs(bookFolder, id, mp3Path), {
            timeout: slowed(15000),
            message: `${message} (${narrationFilePath(bookFolder, id)} against ${mp3Path}; undefined means the file is missing or stayed locked.)`,
        })
        .toBe(true);
}

/**
 * Write a second sample narration to `filePath`: the suite's sample played twice, so it is a
 * playable mp3 that differs from sampleNarrationFile. For a test that replaces one recording with
 * another and has to tell them apart.
 */
export function writeSecondSampleNarration(filePath: string): void {
    const sample = fs.readFileSync(Path.resolve(sampleNarrationFile));
    fs.writeFileSync(filePath, Buffer.concat([sample, sample]));
}

/**
 * About `seconds` of silence as mp3 frames in the format of sampleNarrationFile (MPEG-1 Layer III,
 * 64 kbps, 44.1 kHz, mono), so that it can be joined to that sample's bytes to make a recording
 * whose sound and silence fall at known times. Each frame is a header and nothing else: it holds
 * no sound, and lasts 1152 samples.
 */
export function silentMp3Frames(seconds: number): Buffer {
    const frameCount = Math.round((seconds * 44100) / 1152);
    // 144 * bitrate / sample rate, with no padding byte.
    const frame = Buffer.alloc(Math.floor((144 * 64000) / 44100));
    Buffer.from([0xff, 0xfb, 0x50, 0xc0]).copy(frame);
    return Buffer.concat(Array(frameCount).fill(frame));
}

/** The narration files in a book's audio folder; empty when the folder does not exist yet. */
function narrationFilesIn(audioFolder: string): string[] {
    if (!fs.existsSync(audioFolder)) return [];
    return fs
        .readdirSync(audioFolder)
        .filter((name) => name.toLowerCase().endsWith(".mp3"));
}

/**
 * Tell Bloom the path the NEXT native file chooser should return, instead of opening a dialog no
 * test can dismiss. One shot: it answers a single chooser and then goes back to opening the real
 * one. Available only because Bloom is running with --e2e.
 */
export async function armFileChooser(
    page: Page,
    filePath: string,
): Promise<void> {
    // Bloom unescapes a text/plain body as it would a URL (RequestInfo.UnescapeString), which
    // turns "+" into a space and "%41" into "A". So the path goes escaped, and arrives as it is.
    await apiPost(
        page,
        "e2e/nextFileToChoose",
        encodeURIComponent(filePath),
        "text/plain",
    );
}

/**
 * Choose one of the Talking Book tool's recording modes. `mode` is the English label of its
 * radio; the radio is found by its value, since the label is localized.
 *
 * Both radios can legitimately be unavailable, and for different reasons: whole-text-box mode
 * needs a Pro subscription, and By Sentence is refused once the box holds a whole-text-box
 * recording. Either way this fails rather than silently leaving the mode alone, because a caller
 * that thinks it changed the mode would go on to test the wrong thing.
 */
export async function setRecordingMode(
    page: Page,
    mode: RecordingModeLabel,
): Promise<void> {
    await openAdvancedSection(page);
    const radio = recordingModeRadio(page, mode);
    await radio.waitFor({ state: "visible", timeout: slowed(30000) });
    await expect(
        radio,
        `The "${mode}" recording mode is disabled. Whole-text-box mode needs a Pro subscription; By Sentence is refused once the text box holds a whole-text-box recording; and either needs a page with a recordable text box.`,
    ).toBeEnabled({ timeout: slowed(30000) });
    await radio.click();
    await expect(radio).toBeChecked({ timeout: slowed(30000) });
}

/**
 * Whether the Talking Book tool lets a person choose one of its recording modes now: its radio in
 * the Advanced section is enabled, and not withheld for want of a subscription. Opens the Advanced
 * section. `mode` is the English label of the radio; it is found by its value, since the label is
 * localized.
 */
export async function isRecordingModeEnabled(
    page: Page,
    mode: RecordingModeLabel,
): Promise<boolean> {
    await openAdvancedSection(page);
    const radio = recordingModeRadio(page, mode);
    await radio.waitFor({ state: "visible", timeout: slowed(30000) });
    return canBeUsed(radio);
}

/** Whether a control is enabled and takes clicks, which one below its subscription tier does not. */
async function canBeUsed(control: Locator): Promise<boolean> {
    return (await control.isEnabled()) && !(await isInert(control));
}

/** Whether a control is inside an inert element, as one withheld for want of a subscription is. */
async function isInert(control: Locator): Promise<boolean> {
    return control.evaluate((element) => element.closest("[inert]") !== null);
}

/**
 * Whether one of the Talking Book tool's recording modes is withheld for want of a subscription:
 * below the feature's tier, RequiresSubscriptionAdjacentIconWrapper makes the radio inert (it takes
 * no click; the badge beside it opens the subscription dialog). A radio disabled for any other
 * reason (see setRecordingMode) is not withheld in this sense. Opens the Advanced section.
 */
export async function isRecordingModeWithheldBySubscription(
    page: Page,
    mode: RecordingModeLabel,
): Promise<boolean> {
    await openAdvancedSection(page);
    const radio = recordingModeRadio(page, mode);
    await radio.waitFor({ state: "visible", timeout: slowed(30000) });
    return isInert(radio);
}

/**
 * Assert that resting the pointer on one of the Talking Book tool's recording-mode radios shows a
 * tooltip reading `expected`. Moves the pointer onto the radio's label and waits for the tooltip
 * to appear with that text (Bloom's tooltips open after a short hover delay, and fetch their
 * localized text after they appear), then moves the pointer away again so the tooltip does not
 * cover later clicks. Opens the Advanced section.
 */
export async function expectRecordingModeTooltip(
    page: Page,
    mode: RecordingModeLabel,
    expected: string,
    message: string,
): Promise<void> {
    await expectAdvancedControlTooltip(page, mode, expected, message);
}

/**
 * The controls in the Talking Book tool's Advanced section, by their English labels (each is found
 * by something that is not localized, or by its label in the UI language).
 */
export type TalkingBookAdvancedControl =
    | "Insert Segment Marker"
    | "By Sentence"
    | "By Whole Text Box"
    | "Import Recording"
    | TalkingBookSwitch;

export const talkingBookAdvancedControls: TalkingBookAdvancedControl[] = [
    "Insert Segment Marker",
    "By Sentence",
    "By Whole Text Box",
    "Import Recording",
    "Show Playback Order",
    "Show Image Descriptions",
];

/**
 * Whether each control in the Talking Book tool's Advanced section can be used now: one withheld for
 * want of a subscription cannot (isRecordingModeWithheldBySubscription). Opens the section.
 */
export async function getAdvancedControlsEnabled(
    page: Page,
): Promise<Record<TalkingBookAdvancedControl, boolean>> {
    await openAdvancedSection(page);
    const enabled = {} as Record<TalkingBookAdvancedControl, boolean>;
    for (const control of talkingBookAdvancedControls)
        enabled[control] = await canBeUsed(
            await advancedControlInput(page, control),
        );
    return enabled;
}

/**
 * Assert that resting the pointer on one control of the Talking Book tool's Advanced section shows
 * a tooltip reading `expected`. Moves the pointer onto what the tooltip is wrapped around (BloomTooltip
 * adds a span so that it shows even over a disabled control) and waits for the tooltip to appear
 * with that text (Bloom's tooltips open after a short hover delay, and fetch their localized text
 * after they appear), then moves the pointer away again so the tooltip does not cover later
 * clicks. Opens the Advanced section.
 */
export async function expectAdvancedControlTooltip(
    page: Page,
    control: TalkingBookAdvancedControl,
    expected: string,
    message: string,
): Promise<void> {
    await openAdvancedSection(page);
    const frame = toolboxFrame(page);
    const input = await advancedControlInput(page, control);
    // A button sits directly in the tooltip's span; a radio or a switch sits in a label, and the
    // label in the span.
    const target =
        control === "Insert Segment Marker" || control === "Import Recording"
            ? input.locator("xpath=..")
            : input.locator("xpath=ancestor::label[1]");
    await target.hover();
    const tooltip = frame.getByRole("tooltip");
    await expect(
        tooltip,
        `Resting the pointer on "${control}" showed no tooltip.`,
    ).toBeVisible({ timeout: slowed(30000) });
    await expect(tooltip, message).toHaveText(expected, {
        timeout: slowed(30000),
    });
    // Move the pointer off the toolbox and let the tooltip go.
    await page.mouse.move(0, 0);
    await expect(tooltip).toBeHidden({ timeout: slowed(30000) });
}

/** The two switches at the bottom of the Talking Book tool's Advanced section. */
export type TalkingBookSwitch =
    | "Show Playback Order"
    | "Show Image Descriptions";

/**
 * The check box behind one of the Talking Book tool's switches. The switches have no id; each is
 * the check box in the label that shows its localized name.
 */
export async function talkingBookSwitch(
    page: Page,
    which: TalkingBookSwitch,
): Promise<Locator> {
    const name =
        which === "Show Playback Order"
            ? await getUiString(
                  page,
                  "EditTab.Toolbox.TalkingBookTool.ShowPlaybackOrder",
                  "Show playback order buttons",
              )
            : await getUiString(
                  page,
                  "EditTab.Toolbox.TalkingBookTool.ShowImageDescriptions",
                  "Show image descriptions",
              );
    return toolboxFrame(page)
        .locator("label")
        .filter({ hasText: name })
        .locator('input[type="checkbox"]');
}

/** The button, radio or switch input of one control in the Talking Book tool's Advanced section. */
async function advancedControlInput(
    page: Page,
    control: TalkingBookAdvancedControl,
): Promise<Locator> {
    const frame = toolboxFrame(page);
    switch (control) {
        case "Insert Segment Marker":
            return frame.locator("#insert-segment-marker-button");
        case "Import Recording":
            return frame.locator("#import-recording-button");
        case "By Sentence":
        case "By Whole Text Box":
            return recordingModeRadio(page, control);
        case "Show Playback Order":
        case "Show Image Descriptions":
            return talkingBookSwitch(page, control);
    }
}

/**
 * The recording mode Bloom has stored on one language's text box of the first translation group
 * that `groupSelector` picks: its data-audiorecordingmode attribute ("Sentence" or "TextBox"), which
 * the tool sets when a person chooses a mode with the cursor in that box. Undefined when the box
 * has none.
 */
export async function getTextBoxRecordingMode(
    page: Page,
    groupSelector: string,
    languageTag: string,
): Promise<string | undefined> {
    const mode = await editablePageFrame(page)
        .locator(groupSelector)
        .first()
        .locator(`.bloom-editable[lang="${languageTag}"]`)
        .getAttribute("data-audiorecordingmode");
    return mode ?? undefined;
}

/**
 * Whether the tool's Check button (play the current segment's recording) is enabled: the tool
 * enables it only when the segment it is on has a recording. This is how a test sees that the
 * tool itself knows about a recording, rather than only that the file is on disk.
 */
export async function isCheckEnabled(page: Page): Promise<boolean> {
    return toolboxFrame(page)
        .locator('button:has(img[src*="/play_"])')
        .isEnabled();
}

/**
 * Press the tool's Clear button, which deletes the recording of the segment the tool is on (or, in
 * whole-text-box mode, of the whole text box). The button has no id and a localized label, so it
 * is found by its picture; the button itself ignores the pointer, and its picture takes the click.
 * Returns without waiting for the deletion; the caller waits for the result it expects.
 */
export async function clickClearRecording(page: Page): Promise<void> {
    const button = toolboxFrame(page).locator(
        'button:has(img[src*="clear_enabled.svg"])',
    );
    await expect(
        button,
        "Clear is disabled; the tool enables it only when the current segment has a recording.",
    ).toBeEnabled({ timeout: slowed(30000) });
    await button.locator("img").click();
}

/** A recording mode, as the English label of its radio. */
export type RecordingModeLabel = "By Sentence" | "By Whole Text Box";

/**
 * Each recording-mode radio's value, a RecordingMode (recordingMode.ts), by the English label of
 * the radio. The labels are localized, so the helpers find the radios by value.
 */
const RECORDING_MODE_VALUE: Record<RecordingModeLabel, string> = {
    "By Sentence": "Sentence",
    "By Whole Text Box": "TextBox",
};

/** One of the recording-mode radios, found by its value (a RecordingMode, recordingMode.ts). */
function recordingModeRadio(page: Page, mode: RecordingModeLabel): Locator {
    return toolboxFrame(page).locator(
        `input[type="radio"][value="${RECORDING_MODE_VALUE[mode]}"]`,
    );
}

/**
 * Whether the tool is offering Import Recording. Bloom enables it only in whole-text-box
 * recording mode, only for a Pro subscription, and only on a page with a recordable text box, so
 * a caller checking for `false` should make sure it has ruled out the reasons it did not mean.
 */
export async function isImportRecordingEnabled(page: Page): Promise<boolean> {
    await openAdvancedSection(page);
    return toolboxFrame(page).locator("#import-recording-button").isEnabled();
}

/**
 * Align the whole-text-box recording of the text box the tool is on with that box's segments, as a
 * person does by pressing Adjust Timings... and then OK without moving a boundary. The dialog
 * splits the box into segments at its sentence ends and its segment markers ("|"), proposes an
 * end time for each, and OK saves those times on the box (data-audiorecordingendtimes) and shows
 * the box as split (bloom-postAudioSplit). Returns once the box shows as split.
 *
 * The box must hold a whole-text-box recording (see importNarration) and not be split yet. The
 * button is found by its picture, since it has no id and its label is localized.
 */
export async function acceptProposedTimings(page: Page): Promise<void> {
    const splitBoxes = editablePageFrame(page).locator(
        ".bloom-editable.bloom-postAudioSplit",
    );
    const splitBefore = await splitBoxes.count();
    const dialog = await openAdjustTimingsDialog(page);
    await clickOkInAdjustTimings(dialog);
    await expect(
        splitBoxes,
        "OK in Adjust Timings did not mark the text box as split into timed segments.",
    ).toHaveCount(splitBefore + 1, { timeout: slowed(30000) });
}

/**
 * Press the Talking Book tool's Adjust Timings... button for the text box the tool is on, and wait
 * until the dialog has loaded the box's recording and shows a region over its waveform for each
 * segment: only then are the times it would save its own rather than a first guess from the
 * lengths of the segments' text. Returns the dialog, which is drawn in the shell page.
 *
 * The box must hold a whole-text-box recording. The button is found by its picture, since it has
 * no id and its label is localized.
 */
export async function openAdjustTimingsDialog(page: Page): Promise<Locator> {
    const button = toolboxFrame(page).locator(
        'button:has(img[src*="adjustTimings.svg"])',
    );
    await expect(
        button,
        "Adjust Timings... is disabled; it needs a text box recorded as a whole.",
    ).toBeEnabled({ timeout: slowed(30000) });
    // The button itself ignores the pointer (pointer-events: none); its picture takes the click.
    await button.locator("img").click();

    const dialog = adjustTimingsDialog(page);
    await expect(
        dialog.locator("#waveform .playButton").first(),
        "The Adjust Timings dialog never showed the recording's segments.",
    ).toBeVisible({ timeout: slowed(60000) });
    return dialog;
}

/**
 * In the open Adjust Timings dialog, choose More > Re-run pause-based timing guesses, which splits
 * the text box again at its sentence ends and segment markers, guesses each segment's end from the
 * lengths of their text, and moves each guess to the quietest moment of the recording nearby.
 * Waits until the dialog has drawn the regions of the new split over the waveform, which it does
 * only after it has made those moves (AdjustTimingsControl's decode handler). The dialog draws only
 * the regions scrolled into view, so the wait is for the first of them, not for all.
 */
export async function rerunPauseBasedTimingGuesses(
    page: Page,
    dialog: Locator,
): Promise<void> {
    // The regions are drawn afresh for the new split; mark the ones there now, so the wait below
    // cannot be satisfied by them.
    const playButtons = dialog.locator("#waveform .playButton");
    await playButtons.evaluateAll((buttons) =>
        buttons.forEach((b) => b.setAttribute("data-e2e-before-rerun", "")),
    );

    await dialog.locator("#timingsMenuAnchor").click();
    const rerun = await getUiString(
        page,
        "EditTab.Toolbox.TalkingBookTool.AdjustTimings.Dialog.Rerun",
        "Re-run pause-based timing guesses",
    );
    await page.getByRole("menuitem").filter({ hasText: rerun }).click();
    await expect(
        playButtons.and(page.locator(":not([data-e2e-before-rerun])")).first(),
        "After Re-run pause-based timing guesses, the Adjust Timings dialog never showed the new segments.",
    ).toBeVisible({ timeout: slowed(60000) });
}

/** One section the Adjust Timings dialog shows over the recording's waveform. */
export interface IAdjustTimingsRegion {
    /** The section's text, as the dialog labels it. */
    text: string;
    /** Where the section starts and ends, as fractions (0 to 1) of the recording's length. */
    start: number;
    end: number;
}

/**
 * The sections the open Adjust Timings dialog shows over the waveform, in order, once it shows
 * `expectedCount` of them. The dialog draws only the sections scrolled into view (wavesurfer's
 * regions plugin), and each region follows the scroll only once the plugin has set it up, so a scan
 * made too early misses some; this scans again until one scan finds `expectedCount` sections.
 */
export async function readAdjustTimingsRegions(
    dialog: Locator,
    expectedCount: number,
): Promise<IAdjustTimingsRegion[]> {
    let regions: IAdjustTimingsRegion[] = [];
    await expect
        .poll(
            // The sections' labels, so that a failure shows where the split went wrong.
            async () => {
                regions = await scanAdjustTimingsRegions(dialog);
                return regions.map((r) => r.text);
            },
            {
                message: `The Adjust Timings dialog never showed ${expectedCount} sections over its waveform.`,
                timeout: slowed(30000),
            },
        )
        .toHaveLength(expectedCount);
    return regions;
}

/**
 * One scan of the sections the open Adjust Timings dialog shows over the waveform, in order: it
 * scrolls the waveform from end to end, collecting each section as it appears, and scrolls back to
 * the start.
 */
async function scanAdjustTimingsRegions(
    dialog: Locator,
): Promise<IAdjustTimingsRegion[]> {
    return dialog.locator("#waveform").evaluate((waveform) => {
        const root = (waveform.firstElementChild as HTMLElement | null)
            ?.shadowRoot;
        const scroller = root?.querySelector<HTMLElement>('[part~="scroll"]');
        if (!root || !scroller)
            throw new Error(
                "The Adjust Timings dialog's waveform has no scrolling area to read its sections from.",
            );
        const found = new Map<string, IAdjustTimingsRegion>();
        const collect = () => {
            root.querySelectorAll<HTMLElement>('[part~="region"]').forEach(
                (region) => {
                    const id = region.getAttribute("part") ?? "";
                    const content = region.querySelector(
                        '[part~="region-content"]',
                    );
                    found.set(id, {
                        text: content?.textContent ?? "",
                        start: parseFloat(region.style.left) / 100,
                        end: 1 - parseFloat(region.style.right) / 100,
                    });
                },
            );
        };
        // The regions plugin adds and removes the regions' elements inside wavesurfer's own
        // handler of the scroll event, so each dispatch below has updated them by the time it
        // returns.
        const step = Math.max(1, Math.floor(scroller.clientWidth / 2));
        for (let x = 0; ; x += step) {
            scroller.scrollLeft = x;
            scroller.dispatchEvent(new Event("scroll"));
            collect();
            if (x >= scroller.scrollWidth - scroller.clientWidth) break;
        }
        scroller.scrollLeft = 0;
        scroller.dispatchEvent(new Event("scroll"));
        return Array.from(found.values()).sort((a, b) => a.start - b.start);
    });
}

/**
 * Put the cursor in one language's box of the first group `groupSelector` picks, just before the
 * first place its text (as shown, markers and all) reads `textAfter`, by clicking in the box and
 * moving there with the arrow keys, as a person would.
 *
 * An arrow key does not always move the cursor by one character: where a line wraps at a space,
 * the browser collapses the space, and one press can step over it. So after the presses the
 * caret's place is read back, and the cursor is moved on or back until it stands where it should.
 */
export async function putCursorBefore(
    page: Page,
    groupSelector: string,
    languageTag: string,
    textAfter: string,
): Promise<Locator> {
    const box = await clickInGroup(page, groupSelector, languageTag);
    const text = await box.evaluate((e) => (e as HTMLElement).innerText);
    const offset = text.indexOf(textAfter);
    if (offset < 0)
        throw new Error(
            `The "${languageTag}" box of "${groupSelector}" does not read "${textAfter}" anywhere; it reads "${text}".`,
        );
    await page.keyboard.press("Control+Home");
    for (let i = 0; i < offset; i++) await page.keyboard.press("ArrowRight");

    /** The caret's place, and where it should be, as offsets in the box's textContent. */
    const caretAndTarget = () =>
        box.evaluate((e, wanted) => {
            const selection = e.ownerDocument.getSelection();
            if (!selection || !selection.focusNode) return undefined;
            const before = e.ownerDocument.createRange();
            before.setStart(e, 0);
            before.setEnd(selection.focusNode, selection.focusOffset);
            return {
                caret: before.toString().length,
                target: (e.textContent ?? "").indexOf(wanted),
            };
        }, textAfter);
    for (let tries = 0; ; tries++) {
        const place = await caretAndTarget();
        if (!place || place.target < 0)
            throw new Error(
                `Could not read where the cursor is in the "${languageTag}" box of "${groupSelector}".`,
            );
        if (place.caret === place.target) break;
        if (tries >= 5)
            throw new Error(
                `The arrow keys did not bring the cursor before "${textAfter}" in the "${languageTag}" box of "${groupSelector}": it stands at ${place.caret}, not ${place.target}, of "${text}".`,
            );
        await page.keyboard.press(
            place.caret < place.target ? "ArrowRight" : "ArrowLeft",
        );
    }
    return box;
}

/**
 * Type a segment marker ("|") on the keyboard in one language's box of the first group
 * `groupSelector` picks, just before where its text reads `textAfter`, and wait until the box
 * shows it there.
 */
export async function typeSegmentMarkerBefore(
    page: Page,
    groupSelector: string,
    languageTag: string,
    textAfter: string,
): Promise<void> {
    const box = await putCursorBefore(
        page,
        groupSelector,
        languageTag,
        textAfter,
    );
    await page.keyboard.type("|");
    await expect(
        box,
        `Typing "|" did not put a segment marker before "${textAfter}".`,
    ).toContainText(`|${textAfter}`, {
        timeout: slowed(15000),
        useInnerText: true,
    });
}

/**
 * Put a segment marker ("|") in one language's box of the first group `groupSelector` picks, just
 * before where its text reads `textAfter`, with the Talking Book tool's Advanced > Insert Segment
 * Marker button, and wait until the box shows it there.
 */
export async function insertSegmentMarkerBefore(
    page: Page,
    groupSelector: string,
    languageTag: string,
    textAfter: string,
): Promise<void> {
    const box = await putCursorBefore(
        page,
        groupSelector,
        languageTag,
        textAfter,
    );
    await clickInsertSegmentMarker(page);
    await expect(
        box,
        `Insert Segment Marker did not put a segment marker before "${textAfter}".`,
    ).toContainText(`|${textAfter}`, {
        timeout: slowed(15000),
        useInnerText: true,
    });
}

/**
 * How one language's box of the first group `groupSelector` picks is split for playback: the text
 * of each of its segments (bloom-highlightSegment), and its data-audiorecordingendtimes as written
 * ("" when it has none).
 */
export async function readSegmentTimings(
    page: Page,
    groupSelector: string,
    languageTag: string,
): Promise<{ segments: string[]; endTimes: string }> {
    return editablePageFrame(page)
        .locator(groupSelector)
        .first()
        .locator(`.bloom-editable[lang="${languageTag}"]`)
        .evaluate((element) => ({
            segments: Array.from(
                element.querySelectorAll(".bloom-highlightSegment"),
            ).map((s) => s.textContent ?? ""),
            endTimes: element.getAttribute("data-audiorecordingendtimes") ?? "",
        }));
}

/** Press OK in the open Adjust Timings dialog, which saves its times on the text box, and wait for it to close. */
export async function clickOkInAdjustTimings(dialog: Locator): Promise<void> {
    await dialog.getByTestId("dialog-ok").click();
    await expect(dialog).toBeHidden({ timeout: slowed(30000) });
}

/** The Adjust Timings dialog, drawn in the shell page. */
function adjustTimingsDialog(page: Page): Locator {
    return page.getByRole("dialog").filter({ has: page.locator("#waveform") });
}

/**
 * Press the Talking Book tool's Advanced > Insert Segment Marker button, which puts a "|" where the
 * cursor is in the page. The caller puts the cursor there first.
 */
export async function clickInsertSegmentMarker(page: Page): Promise<void> {
    await openAdvancedSection(page);
    const button = toolboxFrame(page).locator("#insert-segment-marker-button");
    await expect(
        button,
        "Insert Segment Marker is disabled; it needs the cursor in a text box.",
    ).toBeEnabled({ timeout: slowed(30000) });
    await button.click();
}

/** A stretch of a recording, in seconds from its start. */
export interface ITimeSpan {
    start: number;
    end: number;
}

/**
 * The pauses in the recording `mp3Path`: each stretch of at least `minSeconds` in which no sample
 * is louder than a hundredth of the loudest one. Decoded by the browser Bloom runs, which is the
 * decoder the Adjust Timings dialog reads the recording with. Also returns the recording's length.
 */
export async function findPausesInRecording(
    page: Page,
    mp3Path: string,
    minSeconds: number,
): Promise<{ duration: number; pauses: ITimeSpan[] }> {
    const base64 = fs.readFileSync(Path.resolve(mp3Path)).toString("base64");
    return page.evaluate(
        async ({ base64, minSeconds }) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const context = new OfflineAudioContext(1, 44100, 44100);
            const audio = await context.decodeAudioData(bytes.buffer);
            const samples = audio.getChannelData(0);
            let loudest = 0;
            for (const s of samples) loudest = Math.max(loudest, Math.abs(s));
            const quiet = loudest / 100;
            const pauses: { start: number; end: number }[] = [];
            let runStart = -1;
            for (let i = 0; i <= samples.length; i++) {
                const isQuiet =
                    i < samples.length && Math.abs(samples[i]) <= quiet;
                if (isQuiet && runStart < 0) runStart = i;
                if (!isQuiet && runStart >= 0) {
                    if ((i - runStart) / audio.sampleRate >= minSeconds)
                        pauses.push({
                            start: runStart / audio.sampleRate,
                            end: i / audio.sampleRate,
                        });
                    runStart = -1;
                }
            }
            return { duration: audio.duration, pauses };
        },
        { base64, minSeconds },
    );
}

/**
 * Expand the Talking Book tool's Advanced section, which holds the recording modes and Import
 * Recording. It starts collapsed, and its contents are in the DOM but not visible until then.
 * Does nothing if it is already open.
 */
export async function openAdvancedSection(page: Page): Promise<void> {
    const importButton = toolboxFrame(page).locator("#import-recording-button");
    if (await importButton.isVisible()) return;
    // The section is a TriangleCollapse, whose control is a button carrying the word "Advanced"
    // (Common.Advanced, in the UI language) and nothing else to find it by -- no id, no test id.
    const advanced = await getUiString(page, "Common.Advanced", "Advanced");
    await toolboxFrame(page)
        .getByRole("button", { name: advanced, exact: true })
        .first()
        .click();
    await importButton.waitFor({ state: "visible", timeout: slowed(30000) });
}

/** The toolbox's own frame. The Edit tab hosts it in an iframe named "toolbox". */
function toolboxFrame(page: Page) {
    const frame = page.frame({ name: "toolbox" });
    if (!frame)
        throw new Error(
            "There is no 'toolbox' frame, so the Edit tab is not showing. " +
                `Frames: ${page
                    .frames()
                    .map((f) => f.name() || "(main)")
                    .join(", ")}.`,
        );
    return frame;
}

/** The hidden check box behind the toolbox hamburger; it reports whether the toolbox is open. */
function toolboxToggle(page: Page): Locator {
    return page.locator("#pure-toggle-right");
}

/**
 * How many of the Talking Book tool's sentence markers on the page being shown sit inside another
 * one. Always 0 in a healthy book. A nested marker is the damage BL-10291 did (fixed in 5.1): text
 * copied from a marked sentence and pasted back with the tool open brought its marker inside the
 * existing one, which threw script errors and made each later paste slower.
 */
export async function countNestedNarrationSentences(
    page: Page,
): Promise<number> {
    return editablePageFrame(page)
        .locator(".audio-sentence .audio-sentence")
        .count();
}

/**
 * Wait until the Talking Book tool has marked all of the text on the page being shown, i.e. the
 * text inside its sentence markers adds up to `text`. The tool re-marks a text box a moment after
 * it changes, so this is how a test waits out that pass before judging what it produced.
 */
export async function waitForNarrationSentencesToCover(
    page: Page,
    text: string,
): Promise<void> {
    await expect
        .poll(
            async () =>
                (await getNarrationSentences(page)).map((s) => s.text).join(""),
            {
                timeout: slowed(30000),
                message: `The Talking Book tool never marked all of "${text}" as recordable sentences.`,
            },
        )
        .toBe(text);
}

/** One narration the toolbox's player played to its end. */
export interface INarrationPlay {
    /** The base name of the file it played, which is the id of the text it narrates. */
    file: string;
    /** The length of the audio, in seconds. */
    duration: number;
}

/**
 * Press the tool's Check button, which plays the narration of the current segment or text box,
 * and wait until playback is over. Returns every narration the player played to its end meanwhile.
 *
 * Waits first for Check to be enabled: the tool enables it only once Bloom has answered that the
 * current segment has a recording, so a click made before then does nothing.
 */
export async function playCurrentNarration(
    page: Page,
): Promise<INarrationPlay[]> {
    const button = checkButton(page);
    await expect(
        button,
        "The Talking Book tool's Check button never became enabled, so the current segment has no recording that Bloom knows of.",
    ).toBeEnabled({ timeout: slowed(30000) });

    await recordPlays(page);
    await button.locator("img").click();

    // Over means at least one narration played to its end, and the button is back to Check: it
    // shows a play picture again, not the pause picture it shows while anything is playing. Read
    // the plays only then, so that one still playing is not missed. The poll returns what it saw,
    // so that a failure shows whether nothing played to its end or the button did not come back.
    await expect
        .poll(
            async () => {
                const plays = await getPlays(page);
                const checkPictures = await button
                    .locator("img")
                    .evaluateAll((imgs) =>
                        imgs.map((img) => img.getAttribute("src") ?? ""),
                    );
                return {
                    over:
                        plays.length > 0 &&
                        checkPictures.length === 1 &&
                        /\/play_(enabled|expected)\.svg$/.test(
                            checkPictures[0],
                        ),
                    playedToTheEnd: plays,
                    checkPictures,
                };
            },
            {
                timeout: slowed(60000),
                message:
                    "Check never finished playing a narration: either none played to its end (playedToTheEnd), or the button did not go back to one Check button showing a play picture (checkPictures).",
            },
        )
        .toMatchObject({ over: true });
    return await getPlays(page);
}

/**
 * The length, in seconds, of the audio in an mp3 file, as the toolbox's browser decodes it. For
 * telling apart which of several files a narration play came from.
 */
export async function measureMp3Duration(
    page: Page,
    mp3Path: string,
): Promise<number> {
    const base64 = fs.readFileSync(Path.resolve(mp3Path)).toString("base64");
    return await toolboxFrame(page).evaluate(async (data) => {
        const audio = new Audio(`data:audio/mpeg;base64,${data}`);
        await new Promise<void>((resolve, reject) => {
            audio.addEventListener("loadedmetadata", () => resolve());
            audio.addEventListener("error", () =>
                reject(new Error("The browser could not read the mp3.")),
            );
        });
        return audio.duration;
    }, base64);
}

/**
 * The length, in seconds, that Bloom noted (data-duration) for the whole-text-box recording of the
 * `languageTag` box of the first group that `groupSelector` finds, or null when it noted none.
 */
export async function getWholeBoxRecordedLength(
    page: Page,
    groupSelector: string,
    languageTag: string,
): Promise<number | null> {
    const value = await editablePageFrame(page)
        .locator(groupSelector)
        .first()
        .locator(`.bloom-editable[lang="${languageTag}"]`)
        .getAttribute("data-duration");
    return value ? parseFloat(value) : null;
}

/**
 * The tool's Check button. It has no id and its label is localized, so it is found by its picture,
 * which changes with its state (play_enabled, play_expected, and pause_yellow while playing). The
 * button itself ignores the pointer; its picture takes the click.
 */
function checkButton(page: Page): Locator {
    return toolboxFrame(page).locator(
        ["play_enabled.svg", "play_expected.svg", "pause_yellow.svg"]
            .map((p) => `button:has(img[src$="/${p}"])`)
            .join(", "),
    );
}

/**
 * Have the player note every narration it plays to its end, so that getPlays can read them back.
 * Starts the notes afresh. The player may be in any frame, so every frame listens.
 */
async function recordPlays(page: Page): Promise<void> {
    for (const frame of page.frames()) {
        await frame.evaluate(() => {
            interface IWindowWithPlays {
                e2eEndedPlays?: { url: string; duration: number }[];
                e2eListeningForPlays?: boolean;
            }
            const w = window as unknown as IWindowWithPlays;
            w.e2eEndedPlays = [];
            if (w.e2eListeningForPlays) return;
            w.e2eListeningForPlays = true;
            // "ended" does not bubble, so listen while it is on its way down to the player.
            document.addEventListener(
                "ended",
                (event) => {
                    const media = event.target as HTMLMediaElement;
                    w.e2eEndedPlays?.push({
                        url: media.currentSrc || media.src,
                        duration: media.duration,
                    });
                },
                true,
            );
        });
    }
}

/** The narrations that recordPlays noted as played to their end. */
async function getPlays(page: Page): Promise<INarrationPlay[]> {
    const plays: INarrationPlay[] = [];
    for (const frame of page.frames()) {
        const inFrame = await frame.evaluate(
            () =>
                (
                    window as unknown as {
                        e2eEndedPlays?: { url: string; duration: number }[];
                    }
                ).e2eEndedPlays ?? [],
        );
        for (const { url, duration } of inFrame) {
            // The tool plays a narration through Bloom's audio/wavFile API, which names the file
            // in its `id` parameter.
            const parsed = new URL(url);
            const path = decodeURIComponent(
                parsed.searchParams.get("id") ?? parsed.pathname,
            );
            const file = path.split(/[\/]/).pop() ?? path;
            plays.push({ file: file.replace(/\.[^.]*$/, ""), duration });
        }
    }
    return plays;
}

/**
 * The Talking Book tool's numbered and other buttons, by their English labels: the ones that
 * record (Speak), play the current segment (Check), split a whole-text-box recording (Adjust
 * Timings, shown only in whole-text-box mode), move the current segment, delete its recording, or
 * play the page.
 */
export type TalkingBookButtonName =
    | "Speak"
    | "Check"
    | "Adjust Timings"
    | "Next"
    | "Back"
    | "Clear"
    | "Listen";

const BUTTON_LABEL: Record<
    TalkingBookButtonName,
    { key: string; english: string }
> = {
    Speak: {
        key: "EditTab.Toolbox.TalkingBookTool.SpeakLabel",
        english: "Speak",
    },
    Check: {
        key: "EditTab.Toolbox.TalkingBookTool.CheckLabel",
        english: "Check",
    },
    "Adjust Timings": {
        key: "EditTab.Toolbox.TalkingBookTool.AdjustTimings",
        english: "Adjust Timings...",
    },
    Next: { key: "EditTab.Toolbox.TalkingBookTool.NextLabel", english: "Next" },
    Back: { key: "EditTab.Toolbox.TalkingBookTool.Back", english: "Back" },
    Clear: { key: "EditTab.Toolbox.TalkingBookTool.Clear", english: "Clear" },
    Listen: {
        key: "EditTab.Toolbox.TalkingBookTool.Listen",
        english: "Listen to the whole page",
    },
};

/**
 * Every control of the Talking Book tool that acts on the page's text, except the microphone
 * switcher: its buttons (TalkingBookButtonName) and the controls of its Advanced section that
 * record or mark text. The Advanced section's two switches, which only show or hide things on the
 * page, are not among them.
 */
export type TalkingBookControl =
    | TalkingBookButtonName
    | "Insert Segment Marker"
    | "By Sentence"
    | "By Whole Text Box"
    | "Import Recording";

/**
 * Whether each of the Talking Book tool's controls (TalkingBookControl) can be used now: one
 * withheld for want of a subscription cannot (isRecordingModeWithheldBySubscription). Adjust Timings, which the tool shows only in whole-text-box mode, is left out when it is not shown;
 * every other control must be there, and its absence throws. Opens the Advanced section, where the
 * controls after the buttons are.
 */
export async function getTalkingBookControlStates(
    page: Page,
): Promise<Partial<Record<TalkingBookControl, boolean>>> {
    const states: Partial<Record<TalkingBookControl, boolean>> = {};
    for (const name of Object.keys(BUTTON_LABEL) as TalkingBookButtonName[]) {
        const button = await talkingBookButton(page, name);
        const count = await button.count();
        if (count === 0 && name === "Adjust Timings") continue;
        if (count !== 1)
            throw new Error(
                `The Talking Book tool should show one "${name}" button, but ${count} were found.`,
            );
        states[name] = await button.isEnabled();
    }
    await openAdvancedSection(page);
    for (const name of [
        "Insert Segment Marker",
        "By Sentence",
        "By Whole Text Box",
        "Import Recording",
    ] as const)
        states[name] = await canBeUsed(await advancedControlInput(page, name));
    return states;
}

/**
 * The button of one of the Talking Book tool's controls. The controls have no id; each is a row
 * whose button sits beside the localized label (TalkingBookToolControls.tsx TalkingBookButton).
 */
async function talkingBookButton(
    page: Page,
    which: TalkingBookButtonName,
): Promise<Locator> {
    const { key, english } = BUTTON_LABEL[which];
    const label = await getUiString(page, key, english);
    const exactly = new RegExp(
        `^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`,
    );
    return toolboxFrame(page)
        .locator("span")
        .filter({ hasText: exactly })
        .locator("xpath=../..")
        .locator("button");
}

/** Whether the Talking Book tool's `which` button is enabled. */
export async function isTalkingBookButtonEnabled(
    page: Page,
    which: TalkingBookButtonName,
): Promise<boolean> {
    const button = await talkingBookButton(page, which);
    await expect(
        button,
        `The Talking Book tool should show one "${which}" button.`,
    ).toHaveCount(1, { timeout: slowed(30000) });
    return button.isEnabled();
}

/**
 * Click the Talking Book tool's `which` button the way a person does. Only the button's picture
 * takes clicks (TalkingBookButton turns pointer events off on the rest), so that is what is clicked.
 */
export async function clickTalkingBookButton(
    page: Page,
    which: TalkingBookButtonName,
): Promise<void> {
    const button = await talkingBookButton(page, which);
    await expect(
        button,
        `The Talking Book tool's "${which}" button should be enabled.`,
    ).toBeEnabled({ timeout: slowed(30000) });
    await button.locator("img").click();
}

/** What a recording did in a frame being noted: it started playing, or it played to its end. */
export interface IRecordingEvent {
    event: "play" | "ended";
    /** The recording's id (see getRecordingEvents). */
    id: string;
}

/**
 * Start noting, in `frame`, each recording that starts playing from here on, however it was
 * started (a call to play() or autoplay), and each that plays to its end. Pass the toolbox's frame
 * for the Talking Book tool, whose audio element lives there (audioRecording.ts getMediaPlayer), or
 * Bloom Player's frame for a preview. Called again, it empties the record. Read it with
 * getRecordingEvents.
 */
export async function startNotingRecordingEvents(frame: Frame): Promise<void> {
    await frame.evaluate(() => {
        const w = window as unknown as {
            e2eRecordingEvents?: { event: string; url: string }[];
        };
        if (w.e2eRecordingEvents) {
            w.e2eRecordingEvents.length = 0;
            return;
        }
        const events: { event: string; url: string }[] = [];
        w.e2eRecordingEvents = events;
        // A media element's events do not bubble, so they are caught on their way down.
        for (const type of ["play", "ended"])
            document.addEventListener(
                type,
                (e) => {
                    if (e.target instanceof HTMLMediaElement)
                        events.push({
                            event: type,
                            url: e.target.currentSrc || e.target.src,
                        });
                },
                true,
            );
    });
}

/**
 * What the recordings in `frame` did since startNotingRecordingEvents, in order. A recording is
 * played from a URL that ends in `audio/<id>.mp3`, or, in the Talking Book tool, `audio/<id>.wav`,
 * which Bloom answers with the recording it has (audioRecording.ts currentAudioUrl); the id is
 * taken from it.
 */
export async function getRecordingEvents(
    frame: Frame,
): Promise<IRecordingEvent[]> {
    const events = await frame.evaluate(
        () =>
            (
                window as unknown as {
                    e2eRecordingEvents?: { event: string; url: string }[];
                }
            ).e2eRecordingEvents,
    );
    if (!events)
        throw new Error(
            "Nothing is noting the recordings played in this frame; call startNotingRecordingEvents first.",
        );
    return events.map(({ event, url }) => {
        const match = /audio\/([^/?&]+)\.(?:wav|mp3)(?:[?&]|$)/.exec(
            decodeURIComponent(url),
        );
        return {
            event: event as IRecordingEvent["event"],
            id: match ? match[1] : url,
        };
    });
}
