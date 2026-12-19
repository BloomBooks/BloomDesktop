// The Talking Book tool's playback order: the "Show playback order buttons" switch in its Advanced
// section, and the number with - and + buttons that Bloom then puts at the top of each text box
// group on the page (audioRecording.ts showPlaybackOrderUi, react_components/playbackOrderControls).
//
// The number is the group's place in the order the page's recordings play in. Bloom saves it as the
// group's tabindex; a page whose groups have none plays them in document order.

import * as Path from "node:path";
import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { editablePageFrame } from "./bookMaking";
import {
    openAdvancedSection,
    talkingBookSwitch,
    type TalkingBookSwitch,
} from "./talkingBook";
import { toolboxFrame } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** Whether one of the Talking Book tool's switches is on. Opens the Advanced section first. */
export async function isTalkingBookSwitchOn(
    page: Page,
    which: TalkingBookSwitch,
): Promise<boolean> {
    await openAdvancedSection(page);
    return (await talkingBookSwitch(page, which)).isChecked();
}

/**
 * Turn the "Show playback order buttons" switch on, the way a person clicks it, and wait until
 * Bloom has put its number at the top of `expectedGroups` groups on the page.
 */
export async function showPlaybackOrderButtons(
    page: Page,
    expectedGroups: number,
): Promise<void> {
    await openAdvancedSection(page);
    const input = await talkingBookSwitch(page, "Show Playback Order");
    if (await input.isChecked())
        throw new Error(
            '"Show playback order buttons" was already on, so turning it on would turn it off.',
        );
    await input.click();
    await expect(
        input,
        'Clicking "Show playback order buttons" did not turn it on.',
    ).toBeChecked({ timeout: slowed(30000) });
    await expect(
        editablePageFrame(page).locator(
            ".bloom-playbackOrderControlsContainer .playbackOrderNumber",
        ),
        `After "Show playback order buttons" was turned on, the page should show the playback ` +
            `order of its ${expectedGroups} text box groups.`,
    ).toHaveCount(expectedGroups, { timeout: slowed(30000) });
}

/**
 * Turn the "Show playback order buttons" switch off, the way a person clicks it, and wait until
 * Bloom has taken the numbers off the page. While they show, the tool neither records nor moves
 * its current segment.
 */
export async function hidePlaybackOrderButtons(page: Page): Promise<void> {
    await openAdvancedSection(page);
    const input = await talkingBookSwitch(page, "Show Playback Order");
    if (!(await input.isChecked()))
        throw new Error(
            '"Show playback order buttons" was already off, so turning it off would turn it on.',
        );
    await input.click();
    await expect(
        input,
        'Clicking "Show playback order buttons" did not turn it off.',
    ).not.toBeChecked({ timeout: slowed(30000) });
    await expect(
        editablePageFrame(page).locator(
            ".bloom-playbackOrderControlsContainer",
        ),
        'After "Show playback order buttons" was turned off, the page should show no playback order.',
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/** The playback order controls Bloom put at the top of the group that `groupSelector` picks. */
function playbackOrderControls(page: Page, groupSelector: string): Locator {
    return editablePageFrame(page)
        .locator(groupSelector)
        .locator(":scope > .bloom-playbackOrderControlsContainer");
}

/**
 * The playback order number shown at the top of the group that `groupSelector` picks, while the
 * playback order buttons are showing. Throws when the group shows none.
 */
export async function getPlaybackOrderNumber(
    page: Page,
    groupSelector: string,
): Promise<number> {
    const shown = playbackOrderControls(page, groupSelector).locator(
        ".playbackOrderNumber",
    );
    await expect(
        shown,
        `The group "${groupSelector}" shows no playback order number.`,
    ).toHaveCount(1, { timeout: slowed(30000) });
    await expect(shown).toBeVisible();
    const text = (await shown.innerText()).trim();
    const value = Number(text);
    if (!Number.isInteger(value))
        throw new Error(
            `The group "${groupSelector}" shows "${text}" as its playback order, not a number.`,
        );
    return value;
}

/**
 * Click the + (later) or - (earlier) button beside the playback order number of the group that
 * `groupSelector` picks, the way a person does, and wait until Bloom shows the group one place
 * later or earlier.
 */
export async function clickPlaybackOrderButton(
    page: Page,
    groupSelector: string,
    which: "later" | "earlier",
): Promise<void> {
    const before = await getPlaybackOrderNumber(page, groupSelector);
    const after = which === "later" ? before + 1 : before - 1;
    // The controls are the - button, the number, then the + button.
    const buttons = playbackOrderControls(page, groupSelector).locator(
        "button.playbackOrderButton",
    );
    await expect(
        buttons,
        `The group "${groupSelector}" should show a - and a + playback order button.`,
    ).toHaveCount(2, { timeout: slowed(30000) });
    const button = which === "later" ? buttons.nth(1) : buttons.nth(0);
    await expect(
        button,
        `The playback order "${which === "later" ? "+" : "-"}" button of "${groupSelector}" is disabled.`,
    ).toBeEnabled();
    await button.click();
    await expect
        .poll(() => getPlaybackOrderNumber(page, groupSelector), {
            timeout: slowed(30000),
            message: `After its playback order "${which === "later" ? "+" : "-"}" button was clicked, the group "${groupSelector}" should be number ${after}.`,
        })
        .toBe(after);
}

/**
 * The playback order that the page shown in the Edit tab has set: the positive tabindex values of
 * its translation groups, in document order. Empty when nobody has set an order on the page, so
 * that it plays in document order (audioRecording.ts isPlaybackOrderSpecified).
 */
export async function getPlaybackOrderSetOnPage(page: Page): Promise<number[]> {
    return editablePageFrame(page)
        .locator(".bloom-translationGroup")
        .evaluateAll((groups) =>
            groups
                .map((group) => Number(group.getAttribute("tabindex")))
                .filter((value) => value > 0),
        );
}

/**
 * `groupSelectors` sorted by where the one element each picks in the Edit tab's page comes in the
 * page's document: the order a page plays in when no playback order was set. Throws when a
 * selector does not pick exactly one element.
 */
export async function getGroupsInDocumentOrder(
    page: Page,
    groupSelectors: string[],
): Promise<string[]> {
    return editablePageFrame(page).evaluate((selectors) => {
        const found = selectors.map((selector) => {
            const matches = document.querySelectorAll(selector);
            if (matches.length !== 1)
                throw new Error(
                    `"${selector}" picks ${matches.length} elements of the page, not 1.`,
                );
            return { selector, element: matches[0] };
        });
        return found
            .sort((a, b) =>
                a.element.compareDocumentPosition(b.element) &
                Node.DOCUMENT_POSITION_FOLLOWING
                    ? -1
                    : 1,
            )
            .map((item) => item.selector);
    }, groupSelectors);
}

/**
 * Have `frame` note the file of every audio or video that plays to its end, so that a test can
 * read back which narration was heard, in what order (see getPlayedSentences). A file that fails to
 * load never ends, so it is not noted. Notes nothing that finished before this was called.
 */
async function recordFinishedPlays(frame: Frame): Promise<void> {
    await frame.evaluate(() => {
        const w = window as unknown as {
            e2eFinishedFiles?: string[];
            e2eListeningForEnded?: boolean;
        };
        w.e2eFinishedFiles = [];
        if (w.e2eListeningForEnded) return;
        w.e2eListeningForEnded = true;
        // "ended" does not bubble, so listen while it is on its way down to the media element.
        document.addEventListener(
            "ended",
            (event) => {
                const media = event.target as HTMLMediaElement;
                w.e2eFinishedFiles?.push(media.currentSrc || media.src);
            },
            true,
        );
    });
}

/**
 * The base names of the files that media in `frame` played to the end since recordFinishedPlays,
 * in the order they finished.
 */
async function getFinishedFiles(frame: Frame): Promise<string[]> {
    const urls = await frame.evaluate(
        () =>
            (window as unknown as { e2eFinishedFiles?: string[] })
                .e2eFinishedFiles ?? [],
    );
    return urls.map((url) => {
        // The Edit tab plays a narration through Bloom's audio/wavFile API, which names the file
        // in its `id` parameter.
        const parsed = new URL(url);
        const path = decodeURIComponent(
            parsed.searchParams.get("id") ?? parsed.pathname,
        );
        return Path.basename(path, Path.extname(path));
    });
}

/** The text of the sentences narrated by these files, which are named by sentence id. */
export function textsOf(
    fileNames: string[],
    textById: Map<string, string>,
): string[] {
    return fileNames.map(
        (name) => textById.get(name) ?? `(no sentence ${name})`,
    );
}

/**
 * Wait until media in the frames have played `count` narration files to their end, and return
 * the sentences they narrate, in the order they were heard. The frames must have been passed to
 * recordFinishedPlays before the playing started.
 */
export async function getPlayedSentences(
    frames: Frame[],
    textById: Map<string, string>,
    count: number,
    where: string,
): Promise<string[]> {
    let played: string[] = [];
    try {
        await expect
            .poll(
                async () => {
                    played = [];
                    for (const frame of frames)
                        played.push(...(await getFinishedFiles(frame)));
                    return played.length;
                },
                { timeout: slowed(120000) },
            )
            .toBeGreaterThanOrEqual(count);
    } catch {
        throw new Error(
            `${where} did not play all ${count} narrations; it played ` +
                `${JSON.stringify(textsOf(played, textById))}.`,
        );
    }
    return textsOf(played, textById);
}

/**
 * Click the Talking Book tool's "Listen to the whole page", the way a person does, and return the
 * sentences that it plays, in the order heard, once it has played `count` narrations. `textById`
 * maps each narrated sentence's id, which names its recording, to its text. The tool must be the
 * expanded one, and the playback order buttons hidden.
 */
export async function listenToWholePage(
    page: Page,
    textById: Map<string, string>,
    count: number,
): Promise<string[]> {
    const frames = [editablePageFrame(page), toolboxFrame(page)];
    for (const frame of frames) await recordFinishedPlays(frame);
    await toolboxFrame(page)
        .locator('[data-testid="talking-book-listen"] img')
        .click();
    return getPlayedSentences(
        frames,
        textById,
        count,
        "Listen to the whole page",
    );
}
