// The Talking Book tool finds the sentences and the segment markers ("|") of text that is heavily
// formatted, so that each recorded segment plays with the right words highlighted: one at a time
// with Check and Next, and all in order with "Listen to the whole page". Formatting puts extra
// markup (<strong>, colored <span>s) in the text, here across sentence ends and across markers,
// and the tool has to see through it to split the text and to put its highlight on the words.
//
// Automates the manual test "Record and Play Heavily Formatted Text" (Test Case ID 804).
//
// A person records with a microphone; the test gives each segment the Talking Book tool marked a
// recording file, as a recording would (addNarration in helpers/talkingBook.ts). Which segment
// played is read from the file each play starts: Bloom names a narration file after the id of the
// segment it narrates. The highlight is read at that moment from the page's CSS highlight
// registry, where the tool paints the current segment (audioHighlightManager.ts).
//
// Page 2 puts a "|" inside a colored span that follows a bold run holding another span, which the
// tool once failed to split there (BL-17203).

import type { Frame, Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import {
    chooseSelectionTextColor,
    selectTextIn,
    toggleSelectionFormatting,
} from "../helpers/selectionToolbar";
import {
    addNarration,
    getNarrationSentences,
    openToolboxWithTalkingBook,
    setRecordingMode,
    type INarrationSentence,
} from "../helpers/talkingBook";
import { toolboxFrame } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "talking-book-formatted-text",
        languages: ["en"],
    },
});

const kGroup = ".bloom-translationGroup";

/** Colors of the selection toolbar's text palette, as "#rrggbb". */
const kRed = "#ff1616";
const kBlue = "#004aad";

/**
 * The text of each content page, the formatting given to stretches of it, and the segments the
 * Talking Book tool should find in it. Several formatted stretches run across a sentence end or a
 * segment marker, so that the markup and the segment boundaries cross.
 */
interface IFormattedPage {
    text: string;
    formatting: { text: string; bold?: boolean; color?: string }[];
    segments: string[];
}

const kPages: IFormattedPage[] = [
    {
        text: "The big dog ran home. It saw a red cat | and a blue bird. Then it slept.",
        formatting: [
            { text: "big", bold: true },
            { text: "ran home. It saw", color: kRed },
            { text: "cat | and", bold: true },
            { text: "blue bird", bold: true, color: kBlue },
        ],
        segments: [
            "The big dog ran home.",
            "It saw a red cat |",
            "and a blue bird.",
            "Then it slept.",
        ],
    },
    {
        text: "One small frog jumped. Two green ducks | swam far | away. Three fish hid.",
        formatting: [
            { text: "One small frog", color: kBlue },
            { text: "green ducks | swam far", bold: true },
            { text: "far | away. Three", color: kRed },
            { text: "hid", bold: true },
        ],
        segments: [
            "One small frog jumped.",
            "Two green ducks |",
            "swam far |",
            "away.",
            "Three fish hid.",
        ],
    },
];

/** Text as a reader compares it: whitespace folded, and no zero-width characters. */
function normalize(text: string): string {
    return text
        .replace(/[​﻿]/g, "")
        .replace(/[\s ]+/g, " ")
        .trim();
}

/** One play of a narration file, as the toolbox's player started it. */
interface IPlay {
    /** The base name of the file, which is the id of the segment it narrates. */
    file: string;
    /** The text the tool was highlighting as the current segment when the play started. */
    highlighted: string;
}

/**
 * Have the toolbox's player note every narration it starts (the file, and the text highlighted at
 * that moment) and every one it plays to its end, so that a test can read back what was heard and
 * what was highlighted while it was (see getPlays). Starts the notes afresh.
 */
async function recordPlays(page: Page): Promise<void> {
    for (const frame of page.frames()) await recordPlaysIn(frame);
}

async function recordPlaysIn(frame: Frame): Promise<void> {
    await frame.evaluate(() => {
        interface IWindowWithPlays {
            e2eStartedPlays?: { url: string; highlighted: string }[];
            e2eEndedPlays?: number;
            e2eListeningForPlays?: boolean;
        }
        const w = window as unknown as IWindowWithPlays;
        w.e2eStartedPlays = [];
        w.e2eEndedPlays = 0;
        if (w.e2eListeningForPlays) return;
        w.e2eListeningForPlays = true;

        // The page being edited is a sibling frame named "page"; its CSS highlight registry holds
        // the ranges the tool paints as the current segment (audioHighlightManager.ts).
        const findPageWindow = (from: Window): Window | undefined => {
            for (let i = 0; i < from.frames.length; i++) {
                const child = from.frames[i];
                // A frame of another origin cannot be looked into; the page is not one of those.
                let name: string;
                try {
                    name = child.name;
                } catch {
                    continue;
                }
                if (name === "page") return child;
                const found = findPageWindow(child);
                if (found) return found;
            }
            return undefined;
        };
        const highlightedText = (): string => {
            const pageWindow = findPageWindow(window.top!);
            if (!pageWindow) return "(no page frame)";
            const highlights = (
                pageWindow as unknown as {
                    CSS: { highlights?: Map<string, Iterable<Range>> };
                }
            ).CSS.highlights;
            const current = highlights?.get("bloom-audio-current");
            if (!current) return "";
            return Array.from(current)
                .map((range) => range.toString())
                .join(" ");
        };
        // "play" and "ended" do not bubble, so listen while they are on their way down to the
        // player.
        document.addEventListener(
            "play",
            (event) => {
                const media = event.target as HTMLMediaElement;
                w.e2eStartedPlays?.push({
                    url: media.currentSrc || media.src,
                    highlighted: highlightedText(),
                });
            },
            true,
        );
        document.addEventListener(
            "ended",
            () => {
                w.e2eEndedPlays = (w.e2eEndedPlays ?? 0) + 1;
            },
            true,
        );
    });
}

/** The plays that recordPlays noted, and how many of them played to their end. */
async function getPlays(
    page: Page,
): Promise<{ started: IPlay[]; ended: number }> {
    const notes = {
        started: [] as { url: string; highlighted: string }[],
        ended: 0,
    };
    for (const frame of page.frames()) {
        const inFrame = await frame.evaluate(() => {
            const w = window as unknown as {
                e2eStartedPlays?: { url: string; highlighted: string }[];
                e2eEndedPlays?: number;
            };
            return {
                started: w.e2eStartedPlays ?? [],
                ended: w.e2eEndedPlays ?? 0,
            };
        });
        notes.started.push(...inFrame.started);
        notes.ended += inFrame.ended;
    }
    return {
        started: notes.started.map(({ url, highlighted }) => {
            // The tool plays a narration through Bloom's audio/wavFile API, which names the file
            // in its `id` parameter.
            const parsed = new URL(url);
            const path = decodeURIComponent(
                parsed.searchParams.get("id") ?? parsed.pathname,
            );
            const file = path.split(/[\\/]/).pop() ?? path;
            return {
                file: file.replace(/\.[^.]*$/, ""),
                highlighted: normalize(highlighted),
            };
        }),
        ended: notes.ended,
    };
}

/** Wait until `count` plays have played to their end, and return what was played. */
async function waitForPlays(
    page: Page,
    count: number,
    what: string,
): Promise<IPlay[]> {
    let plays: { started: IPlay[]; ended: number } = { started: [], ended: 0 };
    try {
        await expect
            .poll(
                async () => {
                    plays = await getPlays(page);
                    return plays.ended;
                },
                { timeout: slowed(60000) },
            )
            .toBeGreaterThanOrEqual(count);
    } catch {
        throw new Error(
            `${what} played ${plays.ended} of ${count} narration(s) to the end. Plays started: ${JSON.stringify(plays.started)}.`,
        );
    }
    expect(
        plays.ended,
        `${what} played more narrations than expected: ${JSON.stringify(plays.started)}`,
    ).toBe(count);
    return plays.started;
}

/** The text the tool is highlighting as the current segment on the page being edited. */
async function getHighlightedText(page: Page): Promise<string> {
    const text = await editablePageFrame(page).evaluate(() => {
        const highlights = (
            CSS as unknown as {
                highlights?: Map<string, Iterable<Range>>;
            }
        ).highlights;
        const current = highlights?.get("bloom-audio-current");
        if (!current) return "";
        return Array.from(current)
            .map((range) => range.toString())
            .join(" ");
    });
    return normalize(text);
}

/**
 * One of the tool's buttons, found by its picture: the buttons have no id, their labels are
 * localized, and the button itself ignores the pointer, so its picture takes the click. A button's
 * picture changes with its state, so each is matched by any of its pictures.
 */
function toolButton(page: Page, pictures: string[]): Locator {
    return toolboxFrame(page)
        .locator(
            pictures.map((p) => `button:has(img[src$="/${p}"])`).join(", "),
        )
        .locator("img");
}
const checkButton = (page: Page) =>
    toolButton(page, [
        "play_enabled.svg",
        "play_expected.svg",
        "pause_yellow.svg",
    ]);
const nextButton = (page: Page) =>
    toolButton(page, ["next_enabled.svg", "next_expected.svg"]);
const listenButton = (page: Page) =>
    toolButton(page, ["listen_enabled.svg", "listen_active.svg"]);

/** Wait until the tool highlights `text` as the current segment. */
async function expectHighlighted(
    page: Page,
    text: string,
    why: string,
): Promise<void> {
    await expect
        .poll(() => getHighlightedText(page), {
            timeout: slowed(30000),
            message: why,
        })
        .toBe(text);
}

/**
 * Play the page's segments one at a time, as a person does with Check and Next, and check that
 * each plays its own recording with its own words highlighted.
 */
async function checkSegmentsOneAtATime(
    page: Page,
    segments: INarrationSentence[],
): Promise<void> {
    await recordPlays(page);
    for (let i = 0; i < segments.length; i++) {
        const segment = segments[i];
        const text = normalize(segment.text);
        if (i > 0) await nextButton(page).click();
        await expectHighlighted(
            page,
            text,
            `The tool should highlight segment ${i + 1}, "${text}", before it is played.`,
        );
        await checkButton(page).click();
        const plays = await waitForPlays(page, i + 1, `Check on "${text}"`);
        expect(
            plays[i],
            `Check should play the recording of "${text}" with that segment highlighted.`,
        ).toEqual({ file: segment.id, highlighted: text });
        await expectHighlighted(
            page,
            text,
            `After its recording played, "${text}" should still be the highlighted segment.`,
        );
    }
}

/**
 * Click "Listen to the whole page" and check that it plays every segment's recording, in the order
 * of the text, each with its own words highlighted.
 */
async function checkListenToWholePage(
    page: Page,
    segments: INarrationSentence[],
): Promise<void> {
    await recordPlays(page);
    await listenButton(page).click();
    const plays = await waitForPlays(
        page,
        segments.length,
        "Listen to the whole page",
    );
    expect(
        plays,
        "Listen to the whole page should play each segment in order, with its words highlighted as it plays.",
    ).toEqual(
        segments.map((s) => ({ file: s.id, highlighted: normalize(s.text) })),
    );
}

/** Give the stretches of the box's text their formatting with the selection toolbar. */
async function formatText(
    page: Page,
    box: Locator,
    formatting: IFormattedPage["formatting"],
): Promise<void> {
    for (const { text, bold, color } of formatting) {
        await selectTextIn(page, box, text);
        if (bold)
            expect(
                await toggleSelectionFormatting(page, "bold"),
                `bold should be on for "${text}"`,
            ).toBe(true);
        if (color) await chooseSelectionTextColor(page, color);
    }
    await waitForSnapshotStreamIdle(page);
}

/**
 * How much of the page's text is inside bold or colored markup, and how many such elements there
 * are; a check that the formatting the test is about really went in.
 */
async function countFormattingMarkup(page: Page): Promise<number> {
    return editablePageFrame(page)
        .locator(
            `${kGroup} .bloom-editable[lang="en"] :is(strong, b, span[style*="color"])`,
        )
        .count();
}

/**
 * How each visible character of the box's text looks: the character, whether it is bold, and its
 * color, read from the styles that the browser computes. Marking segments wraps the text in new
 * spans and splits formatted runs, so the markup changes; what each character looks like must not.
 */
async function getFormattingByCharacter(page: Page): Promise<string[]> {
    return editablePageFrame(page)
        .locator(`${kGroup} .bloom-editable[lang="en"]`)
        .first()
        .evaluate((box) => {
            const result: string[] = [];
            const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const style = getComputedStyle(node.parentElement!);
                const bold = parseInt(style.fontWeight, 10) >= 600;
                for (const ch of node.textContent ?? "") {
                    if (/[\s​﻿]/.test(ch)) continue;
                    result.push(
                        `${ch} ${bold ? "bold" : "plain"} ${style.color}`,
                    );
                }
            }
            return result;
        });
}

test("heavily formatted text with segment markers records and plays segment by segment [Test Case ID 804]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const made = await step(
        "Make pages of text with sentences, segment markers, bold words and colored words",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", kPages.length);
            const contentPages = await getContentPages(page);
            expect(contentPages.length).toBe(kPages.length);
            const formattingByPage: string[][] = [];
            for (let i = 0; i < kPages.length; i++) {
                await goToPage(page, contentPages[i].id);
                await typeInGroup(page, kGroup, "en", kPages[i].text);
                const box = await clickInGroup(page, kGroup, "en");
                await formatText(page, box, kPages[i].formatting);
                expect(
                    await countFormattingMarkup(page),
                    "the box should hold the bold and color markup the toolbar gave it",
                ).toBeGreaterThanOrEqual(kPages[i].formatting.length);
                formattingByPage.push(await getFormattingByCharacter(page));
            }
            return { bookFolder, contentPages, formattingByPage };
        },
    );
    if (!made) throw new Error("The book was not made.");
    const { bookFolder, contentPages, formattingByPage } = made;

    const segmentsByPage = await step(
        "Record the text of each page",
        async () => {
            const all: INarrationSentence[][] = [];
            for (let i = 0; i < kPages.length; i++) {
                await goToPage(page, contentPages[i].id);
                await openToolboxWithTalkingBook(page);
                await setRecordingMode(page, "By Sentence");
                let segments: INarrationSentence[] = [];
                await expect
                    .poll(
                        async () => {
                            segments = (
                                await getNarrationSentences(page)
                            ).filter((s) => s.languageTag === "en");
                            return segments.map((s) => normalize(s.text));
                        },
                        {
                            timeout: slowed(30000),
                            message: `The Talking Book tool should split page ${i + 1}'s formatted text at its sentence ends and its segment markers.`,
                        },
                    )
                    .toEqual(kPages[i].segments);
                expect(
                    await getFormattingByCharacter(page),
                    "marking the segments should leave every character as bold and as colored as it was",
                ).toEqual(formattingByPage[i]);
                await addNarration(page, bookFolder, "en");
                all.push(segments);
            }
            // A recording made with the microphone makes the tool load it into its player; a
            // file put in place does not, and the player keeps the failed load of the first
            // segment from before it had a recording. Leaving the Edit tab unloads the toolbox,
            // player and all, so coming back finds the recordings as a person's would be found.
            await switchTab(page, "collection");
            await switchTab(page, "edit");
            return all;
        },
    );
    if (!segmentsByPage) throw new Error("The pages were not recorded.");

    for (let i = 0; i < kPages.length; i++) {
        await step(
            `Play page ${i + 1} one segment at a time, then listen to the whole page`,
            async () => {
                await goToPage(page, contentPages[i].id);
                await openToolboxWithTalkingBook(page);
                const segments = segmentsByPage[i];
                expect(
                    (await getNarrationSentences(page)).map((s) => s.id),
                    "coming back to the page should keep the ids of the recorded segments",
                ).toEqual(segments.map((s) => s.id));
                await checkSegmentsOneAtATime(page, segments);
                await checkListenToWholePage(page, segments);
            },
        );
    }
});
