// Drive and read the Publish tab: its destination chooser, and its two language check box lists.
//
// There are two lists, rendered by the same component (LanguageSelectionSettingsGroup) and told
// apart only by a test id: "Text Languages", which controls which languages of the text a
// publication carries, and "Talking Book Languages", which controls whose narration it carries.
// Every reader here takes which list it means as its first argument after `page`.
//
// Both lists appear on the Web screen and on the BloomPUB screen, and both screens write the same
// settings (BookInfo.PublishSettings.BloomLibrary.TextLangs and .AudioLangs). So "does the other
// screen agree" is a real question a test can ask, not a formality.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { apiGetJson, apiPost, getUiString } from "./api";
import { isPreviewOnLastPage, waitForPreviewTurnToFinish } from "./bloomPlayer";
import { readImageFileSize, type IPixelSize } from "./images";
import { waitForLanguageChooser } from "./languageChooser";
import { kPageLayoutUpdateTimeout } from "./pageLayoutUpdate";
import { switchTab } from "./workspace";
import { slowed } from "../fixtures/slowMode";

/** The publish destinations, by the label each one shows in the left-hand column. */
export type PublishDestination =
    | "PDF & Print"
    | "Web"
    | "BloomPUB"
    | "Apps"
    | "ePUB"
    | "Audio or Video";

/**
 * What publish/languagesInBook says about one language of the book. This is Bloom's own view of
 * the same state the check boxes show, so a test can assert on it instead of scraping the DOM.
 * Mirrors C#'s LanguagePublishInfo.
 */
export interface ILanguagePublishInfo {
    code: string;
    name: string;
    /** False when at least one content-page translation group lacks this language. */
    complete: boolean;
    includeText: boolean;
    containsAnyAudio: boolean;
    includeAudio: boolean;
    /** True when the book currently shows this language, which forces it into the publication. */
    required: boolean;
}

/**
 * Which of the Publish tab's two language lists a helper means. "text" is the Text Languages
 * list; "audio" is the Talking Book Languages list.
 */
export type LanguageGroup = "text" | "audio";

/** The test id each list's container carries; see LanguageSelectionSettingsGroup.tsx. */
const groupTestIds: Record<LanguageGroup, string> = {
    text: "text-languages-group",
    audio: "audio-languages-group",
};

/** The name each list shows itself under, for failure messages. */
const groupNames: Record<LanguageGroup, string> = {
    text: "Text Languages",
    audio: "Talking Book Languages",
};

/** One row of a language list, as a reader of the screen sees it. */
export interface ILanguageRow {
    /** The language's name, as the row shows it: the collection's name for it, or its autonym. */
    name: string;
    /**
     * True when the row carries the "(incomplete translation)" sub-label. Only the text list ever
     * shows it; an audio row's is always false, whatever the translation is like.
     */
    incomplete: boolean;
    checked: boolean;
    /**
     * True when the box cannot be clicked. In the text list that means the book shows the
     * language, so it is required; in the audio list it means the book has no narration in that
     * language, or its text is not being published.
     */
    disabled: boolean;
}

// The testId of each destination in PublishTabPane.tsx's publishTabs; its tab's data-testid is
// "publish-destination-<testId>".
const kPublishDestinationTestIds: Record<PublishDestination, string> = {
    "PDF & Print": "pdf",
    Web: "web",
    BloomPUB: "bloompub",
    Apps: "apps",
    ePUB: "epub",
    "Audio or Video": "video",
};

/**
 * One of the destinations down the left of the Publish tab. Found by its test id rather than its
 * accessible name: each destination carries a tooltip, and while the tooltip is open (the pointer
 * resting on the destination just clicked, for one) MUI names the destination after the tooltip's
 * text instead, so a lookup by name stops finding it.
 */
export function publishDestinationTab(
    page: Page,
    destination: PublishDestination,
): Locator {
    return page.getByTestId(
        `publish-destination-${kPublishDestinationTestIds[destination]}`,
    );
}

/**
 * Go to the Publish tab and click one of its destinations, without waiting for what that screen
 * shows. Each screen's own module waits for its own content; they do not all show the same things
 * (the Web screen, for one, shows no Text Languages list for a book that has no text).
 */
export async function selectPublishDestination(
    page: Page,
    destination: PublishDestination,
): Promise<void> {
    await switchTab(page, "publish");
    const target = publishDestinationTab(page, destination);
    await target.waitFor({ state: "visible", timeout: slowed(30000) });
    await target.click();
}

/**
 * The title in the banner at the top of a Publish destination's screen (PublishScreenBanner.tsx),
 * such as "Publish as BloomPUB", localized.
 */
export function publishScreenBannerTitle(page: Page): Locator {
    return page.locator("#publishScreenBanner h4");
}

/**
 * The messages of the progress dialog that the ePUB and BloomPUB screens show while they save or
 * share a book (PublishProgressDialogInner.tsx). It is not the shared progress box, so it has no
 * "progress-box-log" test id.
 */
export function publishProgressMessages(page: Page): Locator {
    return publishProgressDialog(page).dialog.locator(".progress-messages");
}

/**
 * The progress dialog that the ePUB, BloomPUB and Audio or Video screens show while they make or
 * save a book (PublishProgressDialogInner.tsx), and its Close button, which is its only filled
 * button; the button's label is localized, so it is found by how it is drawn.
 */
export function publishProgressDialog(page: Page): {
    dialog: Locator;
    close: Locator;
} {
    const dialog = page.locator(".MuiDialog-root.progress-dialog");
    return {
        dialog,
        close: dialog.locator(
            ".MuiDialogActions-root button.MuiButton-contained",
        ),
    };
}

/**
 * Wait until the publish progress dialog is done: gone, or offering its Close button. Bloom closes
 * it by itself when the work is done, unless the work gave a note, a warning or an error; then it
 * stays open, offering Close, so that a person can read it. `name` names the dialog in the
 * failure message. Returns the dialog and its Close button.
 */
export async function waitForPublishProgressDialogToFinish(
    page: Page,
    name = "The publish progress dialog",
): Promise<{ dialog: Locator; close: Locator }> {
    const { dialog, close } = publishProgressDialog(page);
    await expect
        .poll(
            async () =>
                (await dialog.count()) === 0 || (await close.isVisible()),
            {
                timeout: slowed(60000),
                message: `${name} neither went away nor offered its Close button.`,
            },
        )
        .toBe(true);
    return { dialog, close };
}

/**
 * Close the publish progress dialog once it offers its Close button, if it has not gone by itself.
 */
export async function closePublishProgressDialog(
    page: Page,
    destination: PublishDestination,
): Promise<void> {
    const { dialog, close } = await waitForPublishProgressDialogToFinish(
        page,
        `The ${destination} progress dialog`,
    );
    if ((await dialog.count()) > 0) await close.click();
    await expect(
        dialog,
        `The ${destination} progress dialog should be gone.`,
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/**
 * Go to the Publish tab, open one of its destinations, and wait for its Text Languages list. A
 * book must already be selected. Use this for the screens whose subject is those lists; the Web
 * screen has its own opener in helpers/libraryPublish.ts.
 *
 * It waits for the TEXT list even when the caller is after the audio one, because the audio list
 * is shown only for a book that has narration -- waiting for it would hang on a book that has
 * none, which is a state several tests need to read.
 */
export async function openPublishDestination(
    page: Page,
    destination: PublishDestination,
): Promise<void> {
    await selectPublishDestination(page, destination);
    await languagesGroup(page, "text").waitFor({
        state: "visible",
        timeout: slowed(60000),
    });
}

/**
 * Go to the Publish tab, choose one of its destinations, and wait until Publish shows that
 * destination's screen. A book's pages need bringing up to date after a change of page size or
 * appearance (the page layout update, which loads every page off-screen behind a progress dialog),
 * and Publish holds the chosen destination back until that is done, so when this returns the
 * update has finished. Use it when the screen's contents are not the point; a book with no text,
 * for one, shows no Text Languages list for openPublishDestination to wait for.
 */
export async function openPublishDestinationScreen(
    page: Page,
    destination: PublishDestination,
): Promise<void> {
    await selectPublishDestination(page, destination);
    await expect(
        publishDestinationTab(page, destination),
        `Publish never showed its ${destination} screen; it may still be bringing the book's pages up to date.`,
    ).toHaveAttribute("aria-selected", "true", {
        timeout: kPageLayoutUpdateTimeout,
    });
}

/**
 * Go to the Publish tab and wait until it has decided what to show: either its list of
 * destinations, or the notice that this book cannot be published at this subscription tier.
 *
 * The tab shows a blank screen until publish/getInitialPublishTabInfo answers, so a test that
 * looked at once could see neither.
 */
export async function openPublishTab(page: Page): Promise<void> {
    await switchTab(page, "publish");
    await expect
        .poll(
            async () =>
                (await getPublishDestinationsOffered(page)).length > 0 ||
                (await isPublishingBlockedNoticeShowing(page)),
            {
                timeout: slowed(60000),
                message:
                    "The Publish tab showed neither a destination to publish to nor a notice " +
                    "saying why it cannot be published.",
            },
        )
        .toBe(true);
}

/**
 * The destinations the Publish tab is offering, by the label each shows. Empty when the tab is
 * showing something instead of its destinations, which is what happens when the book uses a
 * feature above the collection's subscription tier: the notice replaces the whole list.
 */
export async function getPublishDestinationsOffered(
    page: Page,
): Promise<string[]> {
    // The destination strip is react-tabs' own tab list, told apart from the workspace's tabs by
    // that class. One member of it is deliberately invisible: it is the "nothing chosen yet" tab.
    return page
        .locator(".react-tabs__tab-list .react-tabs__tab:not(.invisible_tab)")
        .evaluateAll((tabs) =>
            tabs.map((tab) => (tab.textContent ?? "").trim()).filter(Boolean),
        );
}

/**
 * True while the Publish tab is showing the notice that says the book uses a feature the
 * collection's subscription tier does not include. Found by its test id, because every word of it
 * is localized (PublishingBookRequiresHigherTierNotice.tsx).
 */
export async function isPublishingBlockedNoticeShowing(
    page: Page,
): Promise<boolean> {
    return (
        (await page
            .locator('[data-testid="publishing-blocked-notice"]')
            .count()) > 0
    );
}

/**
 * The notice that says the book uses a feature the collection's subscription tier does not
 * include, for a test that checks a person can see it (`toBeVisible`), not only that it is there.
 */
export function publishingBlockedNotice(page: Page): Locator {
    return page.locator('[data-testid="publishing-blocked-notice"]');
}

/** What the notice says, for a failure message. Empty when it is not showing. */
export async function getPublishingBlockedNoticeText(
    page: Page,
): Promise<string> {
    const notice = page.locator('[data-testid="publishing-blocked-notice"]');
    if ((await notice.count()) === 0) return "";
    return (await notice.first().innerText()).replace(/\s+/g, " ").trim();
}

/** One of the two language lists, told apart from the other by its test id. */
export function languagesGroup(page: Page, group: LanguageGroup): Locator {
    return page.getByTestId(groupTestIds[group]);
}

/** Every row of one language list, in the order the screen shows them. */
export async function getLanguageRows(
    page: Page,
    group: LanguageGroup,
): Promise<ILanguageRow[]> {
    await languagesGroup(page, group).waitFor({
        state: "visible",
        timeout: slowed(60000),
    });
    return page.evaluate((testId) => {
        const group = document.querySelector(`[data-testid="${testId}"]`);
        if (!group) return [];
        return [...group.querySelectorAll('input[type="checkbox"]')].map(
            (input) => {
                const box = input as HTMLInputElement;
                const label = box.closest("label");
                const lines = (label?.innerText ?? "")
                    .split("\n")
                    .map((line) => line.trim())
                    .filter(Boolean);
                return {
                    name: lines[0] ?? "",
                    incomplete: lines.some((line) =>
                        line.includes("incomplete translation"),
                    ),
                    checked: box.checked,
                    disabled: box.disabled,
                };
            },
        );
    }, groupTestIds[group]);
}

/**
 * Wait until one language list settles into `expected`. The lists are filled from
 * publish/languagesInBook after the screen mounts, so reading one once races that fetch.
 */
export async function expectLanguageRows(
    page: Page,
    group: LanguageGroup,
    expected: ILanguageRow[],
    message: string,
): Promise<void> {
    await expect
        .poll(async () => JSON.stringify(await getLanguageRows(page, group)), {
            timeout: slowed(30000),
            message: `${message} (the ${groupNames[group]} list)`,
        })
        .toBe(JSON.stringify(expected));
}

/**
 * Wait until one language list holds exactly `expected`, in any order.
 *
 * Use this where the position of a row is not part of the behavior being tested. Where it is,
 * such as an incomplete language sorting last, use expectLanguageRows instead.
 */
export async function expectLanguageRowsInAnyOrder(
    page: Page,
    group: LanguageGroup,
    expected: ILanguageRow[],
    message: string,
): Promise<void> {
    const byName = (rows: ILanguageRow[]) =>
        JSON.stringify([...rows].sort((a, b) => a.name.localeCompare(b.name)));
    await expect
        .poll(async () => byName(await getLanguageRows(page, group)), {
            timeout: slowed(30000),
            message: `${message} (the ${groupNames[group]} list)`,
        })
        .toBe(byName(expected));
}

/**
 * Click one language's check box in one list, by the name its row shows. This is the action under
 * test wherever a test is about what a person's choice does.
 */
export async function clickLanguage(
    page: Page,
    group: LanguageGroup,
    name: string,
): Promise<void> {
    const row = languageRow(page, group, name);
    await row.waitFor({ state: "visible", timeout: slowed(30000) });
    await row.locator('input[type="checkbox"]').click();
}

/** One list's row for one language, found the way a reader finds it: by the name it shows. */
function languageRow(page: Page, group: LanguageGroup, name: string): Locator {
    return languagesGroup(page, group)
        .locator("label")
        .filter({ hasText: name })
        .first();
}

/**
 * Whether the check mark beside Features: Talking Book is showing. Bloom turns it on exactly when
 * some language's narration is going into the publication.
 *
 * It reads an attribute rather than the check mark itself: the mark is always in the DOM and is
 * merely CSS-hidden when off (see PublishFeaturesGroup.tsx, which carries the attribute for us).
 */
export async function isTalkingBookFeatureOn(page: Page): Promise<boolean> {
    const feature = page.getByTestId("feature-talking-book");
    await feature.waitFor({ state: "visible", timeout: slowed(30000) });
    return (await feature.getAttribute("data-feature-on")) === "true";
}

/**
 * Wait until the Features: Talking Book check mark is `expected`. The Features group is filled
 * from the same fetch as the language lists, so reading it right after a click races that fetch.
 */
export async function expectTalkingBookFeature(
    page: Page,
    expected: boolean,
    message: string,
): Promise<void> {
    await expect
        .poll(async () => isTalkingBookFeatureOn(page), {
            timeout: slowed(30000),
            message,
        })
        .toBe(expected);
}

/**
 * openBloomPubPreview, then close Bloom's progress dialog if it stayed open, as a person does
 * before reading the book, so that a click on the preview reaches bloom-player. Which warnings
 * keep the dialog open depends on the machine (BL-17621), so a test that clicks in the preview
 * must not leave it to chance. A test that reads the dialog's messages uses openBloomPubPreview.
 *
 * The preview is the publication itself, so it is where a test can see whether clearing a
 * language's check box really kept that language out.
 */
export async function showBloomPubPreview(page: Page): Promise<Frame> {
    const player = await openBloomPubPreview(page);
    await closePublishProgressDialog(page, "BloomPUB");
    return player;
}

/**
 * Click PREVIEW on the BloomPUB screen and wait for bloom-player to show the book, and for Bloom's
 * progress dialog to be done with it.
 *
 * Bloom hands bloom-player the book while its "Creating Digital Book" progress dialog is still
 * open, so the book can be showing while the dialog still covers it, and a click on the preview
 * then lands on the dialog instead (BL-17473). The dialog closes by itself, unless making the
 * preview gave a note, a warning or an error; then it stays open, offering Close, and the caller
 * reads it and closes it (closePublishProgressDialog) before it clicks in the preview.
 */
export async function openBloomPubPreview(page: Page): Promise<Frame> {
    await page.locator('[aria-label="refresh preview"]').click();
    let player: Frame | undefined;
    await expect
        .poll(
            async () => {
                player = page
                    .frames()
                    .find((f) => f.url().includes("bloomplayer.htm"));
                if (!player) return 0;
                // The book's own pages, not the language chooser: bloom-player offers that button
                // only for a book with more than one language, so waiting for it left a
                // single-language book's preview looking as though it had never loaded.
                return player
                    .locator(".bloom-page")
                    .count()
                    .catch(() => 0);
            },
            {
                timeout: slowed(120000),
                message: "The BloomPUB preview never showed the book.",
            },
        )
        .toBeGreaterThan(0);
    await waitForPublishProgressDialogToFinish(page);
    return player!;
}

/**
 * Turn the BloomPUB preview's device sideways with its landscape orientation button, as a person
 * does to see a Motion Book move, and wait until the device frame is drawn in landscape. The
 * buttons show only once the screen knows that the book can rotate (subscriptionFeatures.ts
 * getMotionPreviewOffered), so call this after showBloomPubPreview. The screen keeps the chosen
 * orientation when it rebuilds the preview.
 */
export async function turnBloomPubPreviewToLandscape(
    page: Page,
): Promise<void> {
    await page
        .locator(".deviceAndControls .orientation-button.landscape")
        .click();
    await expect(
        page.locator(".deviceAndControls .deviceFrame.fullSize"),
        "The BloomPUB preview's device never turned to landscape.",
    ).toHaveClass(/\blandscape\b/, { timeout: slowed(30000) });
}

/**
 * Click the BloomPUB screen's refresh button again, as a person does to rebuild the preview, and
 * return bloom-player's frame once it is showing the rebuilt book and Bloom's progress dialog is
 * closed, as in showBloomPubPreview. `player` is the frame the preview
 * showed before; the rebuilt book is recognized by being a different document, so nothing read
 * from the old one is mistaken for the new.
 */
export async function refreshBloomPubPreview(
    page: Page,
    player: Frame,
): Promise<Frame> {
    await player.evaluate(() => {
        (window as unknown as { e2eStalePreview?: boolean }).e2eStalePreview =
            true;
    });
    await page.locator('[aria-label="refresh preview"]').click();
    let rebuilt: Frame | undefined;
    await expect
        .poll(
            async () => {
                for (const frame of page.frames()) {
                    if (!frame.url().includes("bloomplayer.htm")) continue;
                    const ready = await frame
                        .evaluate(
                            () =>
                                !(
                                    window as unknown as {
                                        e2eStalePreview?: boolean;
                                    }
                                ).e2eStalePreview &&
                                document.querySelectorAll(".bloom-page")
                                    .length > 0,
                        )
                        .catch(() => false);
                    if (ready) {
                        rebuilt = frame;
                        return true;
                    }
                }
                return false;
            },
            {
                timeout: slowed(120000),
                message: "The BloomPUB preview never showed the rebuilt book.",
            },
        )
        .toBe(true);
    await closePublishProgressDialog(page, "BloomPUB");
    return rebuilt!;
}

/**
 * Turn the pages of a BloomPUB preview (the frame showBloomPubPreview returns) forward with
 * bloom-player's own next-page button until it is showing the book page with id `pageId`, and
 * return that page. bloom-player finishes a page only when it is the one showing (a text box gets
 * its scroll bar then), so a test of how a page looks to a reader goes to it first.
 *
 * Only forward: the preview opens on the cover, so every other page is ahead of it.
 */
export async function showPreviewPage(
    player: Frame,
    pageId: string,
): Promise<Locator> {
    const shown = player.locator(
        `.swiper-slide-active .bloom-page[id="${pageId}"]`,
    );
    const next = player.locator(".swiper-button-next").first();
    const idOfShownPage = async () =>
        player
            .locator(".swiper-slide-active .bloom-page")
            .first()
            .getAttribute("id");
    // A book has far fewer pages than this; the bound only stops a preview that is not turning.
    for (let turns = 0; turns < 500; turns++) {
        if ((await shown.count()) > 0) return shown;
        if (await isPreviewOnLastPage(player))
            throw new Error(
                `The BloomPUB preview reached its last page without showing page "${pageId}".`,
            );
        const before = await idOfShownPage();
        await next.click();
        await expect
            .poll(idOfShownPage, {
                timeout: slowed(30000),
                message:
                    "The BloomPUB preview's next-page button did not turn the page.",
            })
            .not.toBe(before);
        // A second turn asked for while the first is still sliding goes wrong
        // (waitForPreviewTurnToFinish says how).
        await waitForPreviewTurnToFinish(player);
    }
    throw new Error(
        `The BloomPUB preview never showed page "${pageId}", after 500 page turns.`,
    );
}

/**
 * The text box holding `text` on a page of a BloomPUB preview (a page showPreviewPage returned):
 * the language box that the reader sees, whose text contains `text`.
 */
export function getPreviewTextBox(previewPage: Locator, text: string): Locator {
    return previewPage
        .locator(".bloom-editable.bloom-visibility-code-on")
        .filter({ hasText: text });
}

/**
 * Open bloom-player's "Languages in this book:" menu with its Choose Language button.
 *
 * bloom-player opens the menu in the middle of its screen. In a short window, such as the
 * nightly's, that is below the bottom of the publish screen's scrolling panel, and Playwright's own
 * scrolling does not move that panel for an element inside the preview's scaled iframe, so a click
 * in the menu times out or misses. The whole iframe fits in the panel, so this scrolls the iframe
 * into view first, which brings the menu into view with it.
 */
export async function openPreviewLanguageMenu(player: Frame): Promise<void> {
    await (
        await player.frameElement()
    ).evaluate((iframe) =>
        (iframe as Element).scrollIntoView({ block: "nearest" }),
    );
    await player.locator('[aria-label="Choose Language"]').click();
}

/**
 * The languages bloom-player offers in its "Languages in this book:" menu, in the order shown.
 * Each is the name the language calls itself, which is not the name the check box list shows.
 *
 * The menu is closed again, so the preview is left as it was found.
 */
export async function getPreviewLanguages(player: Frame): Promise<string[]> {
    await openPreviewLanguageMenu(player);
    const options = player.locator('[aria-label="languages"] label');
    await options.first().waitFor({ state: "visible", timeout: slowed(30000) });
    const names = (await options.allInnerTexts()).map((t) => t.trim());
    await player.getByRole("button", { name: "Close" }).click();
    return names;
}

/**
 * The tags of the languages bloom-player offers in its "Languages in this book:" menu, sorted.
 * The menu is closed again, so the preview is left as it was found.
 */
export async function getPreviewLanguageTags(player: Frame): Promise<string[]> {
    await openPreviewLanguageMenu(player);
    const options = player.locator(
        '[aria-label="languages"] input[type="radio"]',
    );
    await options
        .first()
        .waitFor({ state: "attached", timeout: slowed(30000) });
    const tags = await options.evaluateAll((inputs) =>
        inputs.map((input) => (input as HTMLInputElement).value),
    );
    await player.getByRole("button", { name: "Close" }).click();
    return tags.sort();
}

/**
 * Choose the language with this tag in bloom-player's "Languages in this book:" menu, the way a
 * reader does: open the menu and click the language's radio button, which closes the menu.
 */
export async function choosePreviewLanguage(
    player: Frame,
    languageTag: string,
): Promise<void> {
    await openPreviewLanguageMenu(player);
    const menu = player.locator('[aria-label="languages"]');
    await menu
        .locator(`input[type="radio"][value="${languageTag}"]`)
        .click({ timeout: slowed(30000) });
    await expect(
        menu,
        `bloom-player's language menu did not close after ${languageTag} was chosen.`,
    ).toBeHidden({ timeout: slowed(30000) });
}

/**
 * The text boxes a reader sees on a page of a BloomPUB preview (a page showPreviewPage returned),
 * from the top of the page down (Bloom orders a group's boxes with CSS, not by their order in the
 * document), each with its language and its text, with each run of white space made one space.
 */
export async function getShownPreviewTexts(
    previewPage: Locator,
): Promise<{ lang: string; text: string }[]> {
    return previewPage.locator(".bloom-editable[lang]").evaluateAll((boxes) =>
        boxes
            .filter(
                (box) =>
                    box.getAttribute("lang") !== "z" &&
                    (box as HTMLElement).getClientRects().length > 0 &&
                    getComputedStyle(box).visibility !== "hidden",
            )
            .map((box) => ({
                top: box.getBoundingClientRect().top,
                lang: box.getAttribute("lang") ?? "",
                text: (box as HTMLElement).innerText
                    .replace(/\s+/g, " ")
                    .trim(),
            }))
            .sort((a, b) => a.top - b.top)
            .map(({ lang, text }) => ({ lang, text })),
    );
}

/**
 * Stage the selected book as a BloomPUB, exactly as clicking PREVIEW on the BloomPUB screen does,
 * and return the folder the staged files landed in. That folder holds the same set of files an
 * unzipped .bloompub does, so it is where a test can see what a publication really carries --
 * which audio files, in particular, since a language left out of the Talking Book list has its
 * mp3s removed from the staged copy rather than merely unreferenced.
 *
 * Saving a real .bloompub instead would need the native save dialog, which no test can dismiss
 * (see AUTOMATION-DEBT.md). The Publish tab must already be open on this book.
 */
export async function stageBloomPub(page: Page): Promise<string> {
    const response = await apiPost(page, "e2e/makeBloomPubPreview");
    // Bloom answers with the localhost URL of the staged .htm; the file's real path is the URL
    // path, escaped for HTTP (Extensions.ToLocalhost). The folder is what a caller wants.
    const url = response.body.trim();
    const prefix = url.match(/^https?:\/\/[^/]+\/bloom\//);
    if (!prefix)
        throw new Error(
            `Staging a BloomPUB answered "${url}", which is not a localhost /bloom/ URL.`,
        );
    const path = decodeURIComponent(url.substring(prefix[0].length));
    return Path.dirname(path);
}

/**
 * The base names of the narration files a staged BloomPUB carries, sorted. Each name is the id of
 * the sentence it narrates, so a caller compares these against the ids it seeded (see
 * helpers/talkingBook.ts).
 */
export function getStagedNarrationIds(stagedFolder: string): string[] {
    const audioFolder = Path.join(stagedFolder, "audio");
    if (!fs.existsSync(audioFolder)) return [];
    return fs
        .readdirSync(audioFolder)
        .filter((name) => name.toLowerCase().endsWith(".mp3"))
        .map((name) => Path.basename(name, Path.extname(name)))
        .sort();
}

/** What Bloom itself says about the languages in the selected book. */
export async function getLanguagesInBook(
    page: Page,
): Promise<ILanguagePublishInfo[]> {
    return apiGetJson<ILanguagePublishInfo[]>(page, "publish/languagesInBook");
}

/**
 * The tooltip text shown for one row, after hovering it the way a reader would. Bloom's tooltip
 * needs a real pointer over the row; it is not in the DOM until then (see hoverForTooltip).
 */
export async function getTooltipForLanguage(
    page: Page,
    group: LanguageGroup,
    name: string,
): Promise<string> {
    const tooltip = await hoverForTooltip(page, languageRow(page, group, name));
    return (await tooltip.innerText()).trim();
}

/**
 * Hover `target` and return its tooltip once it shows. The pointer moves off everything first and
 * the previous tooltip has to go, because reading a tooltip while the last one is still leaving
 * returns the last one's words.
 *
 * The screen can still move under the pointer after Playwright hovers `target` (Publish's banner
 * changes height when its translated text arrives), leaving the pointer on a neighbor whose
 * tooltip then shows. So this hovers again until `target` is still under the pointer when a
 * tooltip shows. The steps of one attempt are short enough that two attempts fit within a
 * caller's own 30-second poll.
 */
export async function hoverForTooltip(
    page: Page,
    target: Locator,
): Promise<Locator> {
    const tooltip = page.locator('[role="tooltip"]');
    const attemptStepMs = slowed(5000);
    await expect(async () => {
        await page.mouse.move(0, 0);
        await expect(
            tooltip,
            "The tooltip from what was hovered before never went away.",
        ).toHaveCount(0, { timeout: attemptStepMs });
        await target.hover({ timeout: attemptStepMs });
        await tooltip
            .first()
            .waitFor({ state: "visible", timeout: attemptStepMs });
        expect(
            await target.evaluate((element) => element.matches(":hover")),
            "the pointer is still over what was hovered when its tooltip shows",
        ).toBe(true);
    }).toPass({ timeout: slowed(30000) });
    return tooltip.first();
}

/** The Sign Language row of a Publish screen's Features list, as a person sees it. */
export interface ISignLanguageFeature {
    /** Whether the Sign Language checkbox can be changed. */
    enabled: boolean;
    checked: boolean;
    /** The words of its tooltip, e.g. "The videos in this book contain American Sign Language". */
    tooltip: string;
}

/**
 * The Sign Language row of the Features list on the Publish screen showing (BloomPUB, Web, ...).
 * The tooltip needs a real pointer over the row, so this reads it through hoverForTooltip, to be
 * sure it reads this tooltip and not a previous one.
 */
export async function getSignLanguageFeature(
    page: Page,
): Promise<ISignLanguageFeature> {
    const checkbox = page.getByRole("checkbox", {
        name: await getSignLanguageLabel(page),
    });
    await checkbox.waitFor({ state: "attached", timeout: slowed(30000) });
    const tooltip = await hoverSignLanguageFeature(page);
    return {
        enabled: await checkbox.isEnabled(),
        checked: await checkbox.isChecked(),
        tooltip: (await tooltip.innerText()).trim(),
    };
}

/**
 * Wait until the Sign Language row of the Publish screen showing is as expected. Use this rather
 * than a bare expect on getSignLanguageFeature: the row is filled in from requests the screen makes
 * after it shows (whether the book has video, the sign language's name), and after a sign
 * language is chosen the checkbox asks Bloom for its value again.
 */
export async function expectSignLanguageFeature(
    page: Page,
    expected: ISignLanguageFeature,
): Promise<void> {
    await expect
        .poll(() => getSignLanguageFeature(page), {
            timeout: slowed(30000),
            message: "The Sign Language feature never showed as expected.",
        })
        .toEqual(expected);
}

/**
 * Open the language chooser from the link in the Sign Language row's tooltip on a Publish screen,
 * the way a person sets the collection's sign language from there: the link is the sign
 * language's name, or "no sign language selected" when the collection has none. Returns once the
 * chooser shows (see helpers/languageChooser.ts to drive it).
 */
export async function openSignLanguageChooserFromPublish(
    page: Page,
): Promise<void> {
    const tooltip = await hoverSignLanguageFeature(page);
    await tooltip.locator("a, .MuiLink-root").first().click();
    await waitForLanguageChooser(page);
}

/**
 * The collection's sign language as the Publish tab knows it, `{ tag, name }`, both "" for none.
 * Poll this after choosing one: the choice reaches Bloom after the chooser closes.
 */
export async function getCollectionSignLanguage(
    page: Page,
): Promise<{ tag: string; name: string }> {
    return apiGetJson<{ tag: string; name: string }>(
        page,
        "publish/collectionSignLanguage",
    );
}

/** The Game row of a Publish screen's Features list, as a person sees it. */
export interface IGameFeature {
    /** Whether the check mark beside the Game label shows. */
    checked: boolean;
    /** Whether the row is dimmed, as Bloom shows a feature this book's publication will not have. */
    disabled: boolean;
    /** The words of its tooltip, e.g. "This book has games." */
    tooltip: string;
}

/**
 * The Game row of the Features list on the Publish screen showing (Web, BloomPUB).
 *
 * The row is never a real check box (PublishFeaturesGroup.tsx gives it BloomCheckbox's hideBox),
 * so there is no input to ask. What a person sees is read instead: the check mark is always in the
 * DOM and is either visible or `visibility: hidden`, and a disabled row's label is dimmed to
 * kBloomDisabledOpacity.
 */
export async function getGameFeature(page: Page): Promise<IGameFeature> {
    const label = page.getByText(await getGameLabel(page), { exact: true });
    await label.waitFor({ state: "visible", timeout: slowed(30000) });
    const row = page.locator(".bloom-checkbox").filter({ has: label });
    const checked = await row.locator('[data-testid="CheckIcon"]').isVisible();
    const opacity = await row
        .locator(".bloom-checkbox-label")
        .evaluate((e) => Number(getComputedStyle(e).opacity));
    const tooltip = await hoverForTooltip(page, label);
    return {
        checked,
        disabled: opacity < 1,
        tooltip: (await tooltip.innerText()).trim(),
    };
}

/**
 * Wait until the Game row of the Publish screen showing is as expected. The row is filled in from
 * requests the screen makes after it shows (whether the book has games, what the subscription
 * allows), so reading it once races them.
 */
export async function expectGameFeature(
    page: Page,
    expected: IGameFeature,
    message: string,
): Promise<void> {
    await expect
        .poll(() => getGameFeature(page), { timeout: slowed(30000), message })
        .toEqual(expected);
}

/**
 * What the Game row's tooltip says, in the UI language: the book has games it may publish, it has
 * none, or it has games that need the subscription tier `needsTier`, e.g. { needsTier: "Pro" }.
 * The tier is named by the caller, not asked of Bloom, so a tooltip naming the wrong tier fails.
 */
export async function getGameTooltipText(
    page: Page,
    tooltip: "hasGames" | "noGames" | { needsTier: string },
): Promise<string> {
    if (tooltip === "hasGames")
        return getUiString(
            page,
            "PublishTab.Feature.Games.Present",
            "This book has games.",
        );
    if (tooltip === "noGames")
        return getUiString(
            page,
            "PublishTab.Feature.Games.None",
            "This book does not have any games.",
        );
    // Bloom names a tier by this key (FeatureStatus.ToJson); "LocalCommunity" is the one tier
    // whose English name is not its id.
    const tierName = await getUiString(
        page,
        `Subscription.Tier.${tooltip.needsTier}`,
        tooltip.needsTier.replace("LocalCommunity", "Local Community"),
    );
    const sentence = await getUiString(
        page,
        "Subscription.RequiredTierForFeatureSentence",
        'This feature requires a Bloom subscription tier of at least "{0}".',
    );
    return sentence.replace("{0}", tierName);
}

/**
 * The Game row's label in the UI language. A test Bloom starts in the Windows UI language, so the
 * row is found by what Bloom calls it, not by its English name.
 */
function getGameLabel(page: Page): Promise<string> {
    return getUiString(page, "PublishTab.Game", "Game");
}

/**
 * What the Sign Language row's tooltip says, in the UI language, when the book has no videos, when
 * the collection has no sign language (the words of its link without the braces around them), or
 * when its videos are in the sign language named `signLanguageName`.
 */
export async function getSignLanguageTooltipText(
    page: Page,
    tooltip: "noVideos" | "noSignLanguage" | { signLanguageName: string },
): Promise<string> {
    if (tooltip === "noSignLanguage")
        return (
            await getUiString(
                page,
                "PublishTab.Feature.SignLanguage.Unknown",
                "This is disabled because this collection has {no sign language selected}.",
            )
        ).replace(/[{}]/g, "");
    if (tooltip === "noVideos")
        return getUiString(
            page,
            "PublishTab.Feature.SignLanguage.NoVideos",
            "This is disabled because this book does not have any videos.",
        );
    const present = await getUiString(
        page,
        "PublishTab.Feature.SignLanguage.Present",
        "The videos in this book contain {N}",
    );
    return present.replace("{N}", tooltip.signLanguageName);
}

/**
 * The Sign Language row's label in the UI language. A test Bloom starts in the Windows UI
 * language, so the row is found by what Bloom calls it, not by its English name.
 */
export function getSignLanguageLabel(page: Page): Promise<string> {
    return getUiString(page, "PublishTab.Upload.SignLanguage", "Sign Language");
}

/** Hover the Sign Language row and return its tooltip once it shows. */
async function hoverSignLanguageFeature(page: Page): Promise<Locator> {
    return hoverForTooltip(
        page,
        page
            .getByText(await getSignLanguageLabel(page), { exact: true })
            .first(),
    );
}

/**
 * Whether `publishedName` is the name a BloomPUB gives the book's picture file `bookName`. A
 * picture Bloom resized or converted is published under a new name: the book's name with a suffix
 * for what was done to it ("_r" resized, "_t" or "_tf" made transparent), perhaps a number to keep
 * it unique, and perhaps another extension (BloomPubMaker.CompressImages). Any other picture keeps
 * its name.
 */
export function isPublishedNameOf(
    publishedName: string,
    bookName: string,
): boolean {
    const base = Path.basename(bookName, Path.extname(bookName));
    const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return (
        publishedName === bookName ||
        new RegExp(`^${escaped}_(r|t|tf)\\d*\\.(jpe?g|png)$`, "i").test(
            publishedName,
        )
    );
}

/**
 * The size in pixels of one picture in a staged BloomPUB (see stageBloomPub), by the name of its
 * file in the book. This is the picture as a reader's device gets it, after Bloom has reduced it to
 * the book's BloomPUB image resolution.
 *
 * The picture is found by the name the BloomPUB gives it (isPublishedNameOf). Fails, listing the
 * pictures the BloomPUB does carry, unless exactly one file matches.
 */
export function getStagedImageSize(
    stagedFolder: string,
    imageFileName: string,
): IPixelSize {
    const pictures = fs
        .readdirSync(stagedFolder)
        .filter((name) => /\.(jpe?g|png)$/i.test(name));
    const matches = pictures.filter((name) =>
        isPublishedNameOf(name, imageFileName),
    );
    if (matches.length !== 1)
        throw new Error(
            `The staged BloomPUB has ${matches.length} pictures that could be ${imageFileName}` +
                ` (${matches.join(", ")}). It has: ${pictures.join(", ")}.`,
        );
    return readImageFileSize(Path.join(stagedFolder, matches[0]));
}
