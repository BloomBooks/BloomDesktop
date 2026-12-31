// Drive and read Bloom's UI-language menu (the language chooser at the top right of the top bar,
// and the same menu in the Choose Collection dialog), including the "Show translations which have
// not been approved yet" item at its bottom.
//
// Two quirks of this surface shape the helpers that change the language:
//
//  - Choosing a language makes Bloom REOPEN THE WHOLE PROJECT ("many UI surfaces don't fully
//    refresh their localized strings without a full workspace reload" - WorkspaceView.cs). The
//    WebView2 shell page is destroyed and a new one created in the same process, so every
//    language change ends by re-finding the shell page (bloomApp.reattachToShell).
//  - Changing the unapproved-translations setting makes a production Bloom restart itself
//    entirely. In e2e mode Bloom skips that self-restart (it would relaunch without the --e2e,
//    --automation and --user-settings-folder arguments; see
//    ToggleShowingOnlyApprovedTranslations), so the helper applies the saved setting with the
//    fixture's own bloomApp.restart().
//
// Both settings are user settings, not collection settings. The launch fixture gives every Bloom
// it starts a user-settings folder of its own (see fixtures/launchBloom.ts), so a test may change
// them freely: nothing it saves reaches the developer's own Bloom or the next run.
//
// Two things here are unlike the rest of the helper layer, and both are deliberate.
//
// The menu's language entries carry no test id. LocalizableMenuItem uses the localization id as
// its test id, and a language entry has no localization id to use -- its label is a language name,
// not a localized string. So the only handle on an entry is its visible text. That is normally the
// smell this suite avoids, but for these entries the text IS the contract: the React menu sends
// the chosen entry back to C# by display name (see WorkspaceView.HandleUiLanguageAction), so a
// label that did not match what workspace/uiLanguages reports would be an entry nobody could
// select. Asserting on it is therefore testing the round trip, not settling for a weak selector.
//
// Second, the pseudo-locale's own label is deliberately not localizable (see
// WorkspaceView.kPseudoLocalizationMenuText): it has to stay recognizable while the rest of the UI
// is pseudolocalized, so that whoever turned it on can find their way back out. Matching it by
// text is safe in a way that matching a real language's name would not be.

import { expect, type Locator, type Page } from "@playwright/test";
import type { IChooserBloomApp, IBloomApp } from "../fixtures/bloomTest";
import { apiGet, apiGetJson, apiPost, type BloomAddress } from "./api";
import { waitForCollectionReady } from "./collection";
import { waitForActiveTab } from "./workspace";
import { slowed } from "../fixtures/slowMode";

/**
 * What the pseudo-locale is called in the menu. Bloom hard-codes this (it is not localizable, and
 * Palaso has no useful name for a pseudo-locale), so a test may match on it. See BL-16748.
 */
export const kPseudoEnglishUiLanguage = "Pseudo-English (i18n test)";

/**
 * One visible string per mechanism that puts localized text into Bloom's web UI, plus the
 * language-menu button's own label. expectUiStrings asserts all of them, so a test that switches
 * the UI language proves every localization pathway reacted, not just one component.
 */
export interface IUiLanguageStrings {
    /** The factory "Templates" collection heading - localized by the useL10n hook. */
    templates: string;
    /** The "Sources For New Books" heading - a LocalizableElement class component. */
    sources: string;
    /**
     * The Edit workspace tab - a <Span> LocalizableElement inside the top bar. Omit it when the
     * collection has no selected book: the top bar hides the tab entirely then.
     */
    editTab?: string;
    /** The "Basic Book" button caption - localized in C# and delivered as API data. */
    basicBook: string;
    /** The UI-language menu button's label - C#-localized data (workspace/uiLanguageLabel). */
    languageMenuButton: string;
}

/**
 * The UI language names Bloom is currently offering, in the order the menu shows them: real
 * languages sorted by name, then the pseudo-locale last when this build offers it.
 *
 * These are display names rather than language tags because that is what the menu round-trips;
 * see the note at the top of this file.
 */
export async function getOfferedUiLanguages(page: Page): Promise<string[]> {
    return apiGetJson<string[]>(page, "workspace/uiLanguages");
}

/**
 * The language tag Bloom is currently showing its UI in, e.g. "en", "es-ES" or "qps-ploc", as
 * Bloom's localization manager has it.
 */
export async function getCurrentUiLanguageTag(
    page: BloomAddress,
): Promise<string> {
    return (await apiGet(page, "i18n/uilang")).body.trim();
}

/** Whether "Show translations which have not been approved yet" is on. */
export async function getShowUnapprovedTranslations(
    page: Page,
): Promise<boolean> {
    const response = await apiGet(page, "workspace/showUnapprovedTranslations");
    return response.body.trim() === "true";
}

/**
 * The exact text the UI-language menu shows for a language tag - the language's name in its own
 * language, with an English subtitle only for non-Latin scripts (so plain "français", but
 * "ไทย (Thai)"). Bloom identifies a language by this text when one is chosen, so helpers ask for
 * it rather than guessing. Accepts a regional variant: Bloom's Spanish localization is es-ES.
 */
export async function getMenuTextForLanguageTag(
    page: Page,
    tag: string,
): Promise<{ menuText: string; resolvedTag: string }> {
    const parsed = await apiGetJson<{
        languages: Array<{ label: string; tag: string }>;
    }>(page, "uiLanguages");
    const found = parsed.languages.find(
        (language) =>
            language.tag === tag || language.tag.startsWith(tag + "-"),
    );
    if (!found) {
        throw new Error(
            `Bloom has no localization for language tag "${tag}". It has: ` +
                parsed.languages.map((language) => language.tag).join(", "),
        );
    }
    return { menuText: found.label, resolvedTag: found.tag };
}

/**
 * Open the UI-language menu by clicking its real button (top right of the workspace's top bar,
 * or in the Choose Collection dialog), and return a locator for the open menu once it is showing.
 * Close it with closeUiLanguageMenu, or by choosing an entry.
 */
export async function openUiLanguageMenu(page: Page): Promise<Locator> {
    // A menu left open by an earlier failure would swallow the click on the button (its modal
    // backdrop covers the screen), so close one with Escape - but ONLY when a menu is actually
    // open. An unconditional Escape closes the Choose Collection dialog itself when this runs
    // there, and with nothing chosen that quits Bloom.
    if ((await page.locator("ul[role='menu']:visible").count()) > 0) {
        await page.keyboard.press("Escape");
    }
    await page.locator("#uiLanguageMenuButton").click();
    const menu = page.locator("ul[role='menu']:visible");
    await expect(menu, "the UI language menu should open").toHaveCount(1, {
        timeout: slowed(10000),
    });
    return menu;
}

/** Close the UI language menu without choosing anything. */
export async function closeUiLanguageMenu(page: Page): Promise<void> {
    await page.keyboard.press("Escape");
    await expect
        .poll(async () => page.getByRole("menuitem").count(), {
            timeout: slowed(30000),
            message: "The UI language menu never closed.",
        })
        .toBe(0);
}

/**
 * The entries showing in the open UI language menu, top to bottom, as the user reads them. This
 * includes the two command entries below the languages ("Help us translate Bloom (web)" and the
 * show-unapproved toggle); use getOfferedUiLanguages for the languages alone.
 */
export async function getUiLanguageMenuEntries(page: Page): Promise<string[]> {
    return page.getByRole("menuitem").allInnerTexts();
}

/**
 * The open menu's entry for one language, matched on its whole label: a substring match would
 * also find "Pseudo-English (i18n test)" when looking for "English".
 */
function languageMenuItem(menu: Locator, menuText: string): Locator {
    const escaped = menuText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return menu.locator("li[role='menuitem']").filter({
        hasText: new RegExp(`^\\s*${escaped}\\s*$`),
    });
}

/**
 * Change Bloom's UI language the way a user does: open the language menu and click the language.
 * Bloom then reopens the whole project, so this waits out the reload, re-finds the shell page
 * (bloomApp.page from here on), and returns once Bloom reports the new language and the
 * collection is ready. Returns the new shell page.
 */
export async function chooseUiLanguage(
    bloomApp: IBloomApp,
    languageTag: string,
): Promise<Page> {
    const { menuText, resolvedTag } = await getMenuTextForLanguageTag(
        bloomApp.page,
        languageTag,
    );
    return chooseUiLanguageMenuEntry(bloomApp, menuText, resolvedTag);
}

/** The language tag Bloom reports while its UI is in Pseudo-English. */
export const kPseudoEnglishUiLanguageTag = "qps-ploc";

/**
 * Change Bloom's UI language to Pseudo-English the way a user does: open the language menu and
 * click "Pseudo-English (i18n test)". Every string that goes through Bloom's localization then
 * comes back in square brackets with its vowels doubled, so a string still in plain English is
 * one that never asked for a translation. Returns the new shell page, as chooseUiLanguage does.
 *
 * Separate from chooseUiLanguage because Bloom does not list the pseudo-locale among its
 * localizations (the uiLanguages endpoint), only in the menu, under a name it hard-codes.
 */
export async function choosePseudoEnglishUiLanguage(
    bloomApp: IBloomApp,
): Promise<Page> {
    return chooseUiLanguageMenuEntry(
        bloomApp,
        kPseudoEnglishUiLanguage,
        kPseudoEnglishUiLanguageTag,
    );
}

/**
 * Click the UI-language menu's entry reading `menuText`, wait out the project reopen that
 * follows, and return the new shell page once Bloom reports `resolvedTag` as its UI language and
 * the collection is ready.
 */
async function chooseUiLanguageMenuEntry(
    bloomApp: IBloomApp,
    menuText: string,
    resolvedTag: string,
): Promise<Page> {
    const page = bloomApp.page;
    const menu = await openUiLanguageMenu(page);
    const item = languageMenuItem(menu, menuText);
    await expect(
        item,
        `expected exactly one menu item matching "${menuText}"`,
    ).toHaveCount(1);

    const pageClosed = page.waitForEvent("close", { timeout: slowed(60000) });
    // If the click fails for a reason other than the teardown race below, we rethrow and never
    // await pageClosed; pre-handling its rejection keeps that from surfacing as an unrelated
    // unhandled-rejection error.
    pageClosed.catch(() => undefined);
    // The click makes Bloom tear the page down, sometimes before Playwright finishes its click
    // protocol; a "page closed" error here means the click landed, not that it failed. (If it
    // genuinely never landed, the pageClosed wait below times out.)
    await item.click().catch((error) => {
        if (!/closed/i.test(String(error))) {
            throw error;
        }
    });
    await pageClosed;

    const newPage = await bloomApp.reattachToShell();
    await expect
        .poll(() => getCurrentUiLanguageTag(newPage), {
            timeout: slowed(60000),
            message: `Bloom never reported the UI language as "${resolvedTag}" after choosing "${menuText}".`,
        })
        .toBe(resolvedTag);
    await waitForCollectionReady(newPage);
    await waitForActiveTab(newPage, "collection");
    return newPage;
}

/**
 * Turn "Show translations which have not been approved yet" on or off the way a user does: the
 * checkbox item at the bottom of the UI-language menu. In production this restarts Bloom; in e2e
 * mode Bloom saves the setting without restarting itself (see the helper module comment), so this
 * applies it with the fixture's restart and returns the new shell page. No-op when the setting
 * already has the wanted value.
 */
export async function setShowUnapprovedTranslations(
    bloomApp: IBloomApp,
    value: boolean,
): Promise<Page> {
    const page = bloomApp.page;
    if ((await getShowUnapprovedTranslations(page)) === value) {
        return page;
    }
    const menu = await openUiLanguageMenu(page);
    // The item is located by its checkbox - the only one in the menu - because its label text
    // changes with the UI language.
    const item = menu.locator("li[role='menuitem']").filter({
        has: page.locator("input[type='checkbox']"),
    });
    await expect(
        item,
        "expected exactly one menu item with a checkbox (the unapproved-translations toggle)",
    ).toHaveCount(1);
    await item.click();
    await expect
        .poll(() => getShowUnapprovedTranslations(page), {
            timeout: slowed(15000),
            message:
                "the unapproved-translations setting never changed after clicking its menu item",
        })
        .toBe(value);
    // The already-rendered UI still shows the strings from before the change; restarting Bloom
    // is what makes every surface reflect it, exactly as the production self-restart would.
    const newPage = await bloomApp.restart();
    // Wait for the restarted Bloom to be usable before returning - the collection loaded and
    // the Collections tab (where a fresh Bloom lands) active - so no caller needs its own wait.
    await waitForCollectionReady(newPage);
    await waitForActiveTab(newPage, "collection");
    return newPage;
}

/**
 * Put the UI language and the unapproved-translations setting into the given state through the
 * API - the fast path for test setup, not the user's path. A freshly launched Bloom starts from
 * default user settings, and its default UI language follows the operating system's, so a test
 * whose assertions assume a particular starting language says so with this.
 *
 * Quirk this absorbs: choosing a language silently does nothing unless the language is in the
 * menu, and the menu only lists languages clearing a completeness threshold - counted over
 * approved strings while unapproved translations are hidden, over translated strings while they
 * are shown. So a target language that is not currently listed (e.g. Turkish while unapproved
 * translations are hidden) needs the setting turned on first; the setting then gets its final
 * value afterwards.
 *
 * Limitation: the visible UI is not refreshed for a final unapproved-translations value that
 * differs from what the last project reopen saw. That is harmless when the strings a test then
 * checks read the same either way (English, say); a test that needs the UI to reflect the change
 * uses setShowUnapprovedTranslations.
 */
export async function setUiStateViaApi(
    bloomApp: IBloomApp,
    languageTag: string,
    showUnapproved: boolean,
): Promise<void> {
    // In e2e mode this saves the setting without restarting Bloom, and the menu's language list
    // recomputes its threshold from the saved setting immediately.
    const postShowUnapproved = async (value: boolean): Promise<void> => {
        await apiPost(
            bloomApp.page,
            "workspace/showUnapprovedTranslations",
            value ? "true" : "false",
            "application/json",
        );
    };

    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== languageTag) {
        const { menuText, resolvedTag } = await getMenuTextForLanguageTag(
            bloomApp.page,
            languageTag,
        );
        if (resolvedTag !== languageTag) {
            throw new Error(
                `setUiStateViaApi needs the exact language tag ("${resolvedTag}"), not "${languageTag}": ` +
                    `it must compare what i18n/uilang reports against the target.`,
            );
        }
        if (!(await getOfferedUiLanguages(bloomApp.page)).includes(menuText)) {
            await postShowUnapproved(true);
        }
        const pageClosed = bloomApp.page.waitForEvent("close", {
            timeout: slowed(60000),
        });
        // Pre-handled so a failed POST below, which leaves this never awaited, cannot surface
        // later as an unhandled rejection charged to some other test.
        pageClosed.catch(() => undefined);
        await apiPost(
            bloomApp.page,
            "workspace/uiLanguageAction",
            JSON.stringify({ action: "setLanguage", languageName: menuText }),
            "application/json",
        );
        // Choosing a language reopens the project: wait out the page teardown and re-attach.
        await pageClosed;
        const newPage = await bloomApp.reattachToShell();
        await expect
            .poll(() => getCurrentUiLanguageTag(newPage), {
                timeout: slowed(60000),
                message: `Bloom never reported the UI language as "${languageTag}" while setting the UI state.`,
            })
            .toBe(languageTag);
        await waitForCollectionReady(newPage);
    }

    await postShowUnapproved(showUnapproved);
}

/**
 * Assert that the workspace shows these strings - one per localization pathway (see
 * IUiLanguageStrings). The caller is on the Collections tab; every string this checks lives
 * there or in the top bar.
 */
export async function expectUiStrings(
    page: Page,
    strings: IUiLanguageStrings,
): Promise<void> {
    await expect(
        page.locator("#uiLanguageMenuButton"),
        `language menu button should show "${strings.languageMenuButton}"`,
    ).toContainText(strings.languageMenuButton, {
        ignoreCase: true,
        timeout: slowed(30000),
    });
    await expect(
        page
            .getByRole("heading", {
                level: 2,
                name: strings.templates,
                exact: true,
            })
            .first(),
        `Templates collection heading (useL10n) should read "${strings.templates}"`,
    ).toBeVisible({ timeout: slowed(30000) });
    await expect(
        page.getByRole("heading", { level: 1, name: strings.sources }).first(),
        `book-sources heading (LocalizableElement) should read "${strings.sources}"`,
    ).toBeVisible({ timeout: slowed(30000) });
    if (strings.editTab !== undefined) {
        await expect(
            page.getByRole("tab", { name: strings.editTab, exact: true }),
            `Edit tab (top bar Span) should read "${strings.editTab}"`,
        ).toBeVisible({ timeout: slowed(30000) });
    }
    await expect(
        page
            .locator(".bookButton")
            .filter({ hasText: strings.basicBook })
            .first(),
        `Basic Book button (C#-localized API data) should read "${strings.basicBook}"`,
    ).toBeVisible({ timeout: slowed(30000) });
}

// ---------------------------------------------------------------------------------------------
// The Choose Collection dialog (shown at startup when Bloom has no collection to reopen).
// It renders the same UiLanguageMenu as the workspace, so openUiLanguageMenu and the reading
// helpers above work on its page too. What differs: it is its own WebView2 page (no workspace
// tab strip), and choosing a language makes Bloom close the dialog and construct a NEW one
// (see CollectionChooserApi.CloseForLanguageChange), so a language change ends by re-finding
// the dialog's page over a fresh CDP connection.
// ---------------------------------------------------------------------------------------------

/** The strings a chooser test verifies after a language change, all approved in French. */
export interface IChooserStrings {
    /** The dialog's own <h1> - OpenCreateNewCollectionsDialog.OpenAndCreateWindowTitle. */
    title: string;
    /** The "Create New Collection" button - OpenCreateNewCollectionsDialog.CreateNewCollection. */
    createButton: string;
    /** The UI-language menu button's label (C#-localized data). */
    languageMenuButton: string;
}

/**
 * Change the UI language from inside the Choose Collection dialog, the way a user does: open
 * the dialog's language menu and click the language. Bloom then closes the dialog and opens a
 * brand-new one so every string re-fetches, so this waits out the teardown, re-attaches
 * (chooserApp.page from here on), and returns the new dialog page once Bloom reports the new
 * language.
 */
export async function chooseUiLanguageInChooser(
    chooserApp: IChooserBloomApp,
    languageTag: string,
): Promise<Page> {
    const { menuText, resolvedTag } = await clickUiLanguageInChooser(
        chooserApp.page,
        languageTag,
    );
    const newPage = await chooserApp.reattachToChooser();
    await expect
        .poll(() => getCurrentUiLanguageTag(newPage), {
            timeout: slowed(60000),
            message: `Bloom never reported the UI language as "${resolvedTag}" after choosing "${menuText}" in the chooser.`,
        })
        .toBe(resolvedTag);
    return newPage;
}

/**
 * The first half of chooseUiLanguageInChooser: in the Choose Collection dialog whose document is
 * `page`, open the language menu and click the language whose tag is `languageTag`, then return
 * once Bloom has closed the dialog to open it again in that language. Returns the menu entry that
 * was clicked and the tag that Bloom reports for it. For a Bloom whose new dialog a test cannot
 * reach over CDP (helpers/webPageOverUia.ts).
 */
export async function clickUiLanguageInChooser(
    page: Page,
    languageTag: string,
): Promise<{ menuText: string; resolvedTag: string }> {
    const { menuText, resolvedTag } = await getMenuTextForLanguageTag(
        page,
        languageTag,
    );
    const menu = await openUiLanguageMenu(page);
    const item = languageMenuItem(menu, menuText);
    await expect(
        item,
        `expected exactly one menu item matching "${menuText}"`,
    ).toHaveCount(1);
    const pageClosed = page.waitForEvent("close", { timeout: slowed(60000) });
    pageClosed.catch(() => undefined);
    // See chooseUiLanguage: a "page closed" error means the click landed while the dialog was
    // already being torn down.
    await item.click().catch((error) => {
        if (!/closed/i.test(String(error))) {
            throw error;
        }
    });
    await pageClosed;
    return { menuText, resolvedTag };
}

/**
 * Assert the Choose Collection dialog shows these strings: its <h1> title (the useL10n hook),
 * the Create New Collection button (a BloomButton LocalizableElement), and the language menu
 * button's label (C#-localized data) - one string per localization pathway the dialog uses.
 */
export async function expectChooserStrings(
    page: Page,
    strings: IChooserStrings,
): Promise<void> {
    await expect(
        page.locator("#uiLanguageMenuButton"),
        `chooser language button should show "${strings.languageMenuButton}"`,
    ).toContainText(strings.languageMenuButton, {
        ignoreCase: true,
        timeout: slowed(30000),
    });
    await expect(
        page.locator("#draggable-dialog-title h1"),
        `chooser title should read "${strings.title}"`,
    ).toHaveText(strings.title, { timeout: slowed(30000) });
    await expect(
        page.getByRole("button", { name: strings.createButton }),
        `Create New Collection button should read "${strings.createButton}"`,
    ).toBeVisible({ timeout: slowed(30000) });
}

/**
 * Leave the chooser by opening chooserApp.collectionToOpen - the same call a click on one of
 * the dialog's collection cards makes (the test's collection is not among the cards, which show
 * the MRU and the default collections folder). The dialog closes and the workspace comes up;
 * this re-attaches to the workspace's shell page (chooserApp.page from here on) and returns it
 * once the collection is ready.
 */
export async function openCollectionFromChooser(
    chooserApp: IChooserBloomApp,
): Promise<Page> {
    const page = chooserApp.page;
    const pageClosed = page.waitForEvent("close", { timeout: slowed(60000) });
    pageClosed.catch(() => undefined);
    await apiPost(
        page,
        "workspace/openCollection",
        chooserApp.collectionToOpen,
    );
    await pageClosed;

    const newPage = await chooserApp.reattachToShell();
    await waitForCollectionReady(newPage);
    return newPage;
}

/**
 * What Bloom shows, in the UI language it is running in, for strings from its localization files.
 * `strings` maps each string's id (e.g. "EditTab.Table.PaintFormat.Command") to its English;
 * the answer maps the same ids to the wording in the UI language, which is the English where
 * there is no translation. This is the question every part of Bloom's web UI asks.
 *
 * For a test that has to find a control by its wording while Bloom is not in English.
 */
export async function getUiStrings<T extends Record<string, string>>(
    page: Page,
    strings: T,
): Promise<{ [id in keyof T]: string }> {
    const response = await apiPost(
        page,
        "i18n/loadStrings",
        new URLSearchParams(strings).toString(),
        "application/x-www-form-urlencoded",
    );
    return JSON.parse(response.body) as { [id in keyof T]: string };
}

/**
 * Whether `text` reads as Pseudo-English: Bloom's localization puts square brackets round every
 * string it hands out in that UI language, so wording that has letters in it and no brackets
 * round it never went through localization. Text with no letters at all (a number) counts as
 * fine, since there is nothing in it to translate.
 */
export function isPseudoEnglish(text: string): boolean {
    const trimmed = text.trim();
    if (!/\p{L}/u.test(trimmed)) return true;
    return trimmed.startsWith("[") && trimmed.endsWith("]");
}
