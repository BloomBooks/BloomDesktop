// Make a book and put text in it, so a test can build the book it needs instead of shipping one.
//
// A test that carries its own prepared book inherits somebody else's assumptions: the next person
// to edit that book changes what the test means, without reading it. So the default is that a test
// creates its own collection (see ILaunchBloomOptions.collectionSpec) and makes its own book here.
//
// Making the book is setup, not the behavior any of these tests measures, so this takes the fast
// reliable path through Bloom's API wherever there is one, per the UI-vs-API policy in README.md.
// The text itself goes in through the real editor, because there is no API that writes it.

import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { apiGet, apiGetJson, apiPost } from "./api";
import { copyToClipboard, pasteFromClipboard } from "./clipboard";
import {
    isPageLayoutUpdateUnderwayOrDue,
    kPageLayoutUpdateTimeout,
    makeBookLookOlder,
    readPageLayoutUpdateLevel,
} from "./pageLayoutUpdate";
import {
    chooseFromSelectedBookMenuByTestId,
    listEditableBooks,
    selectBook,
    waitForCollectionReady,
    type IBookInfo,
    type ICollectionInfo,
} from "./collection";
import {
    markEditablePage,
    readUnlessDocumentReplaced,
    waitForEditablePageReload,
} from "./pageThumbnails";
import { waitForToolboxFrame } from "./toolbox";
import { switchTab } from "./workspace";
import { slowed } from "../fixtures/slowMode";
import type { IBloomApp } from "../fixtures/bloomTest";

/** What editView/topBar/contentLanguageUsage replies with. */
interface IContentLanguageUsage {
    languages: {
        id: string;
        label: string;
        isUsedForContent: boolean;
    }[];
}

/**
 * Make a new book in the editable collection from one of Bloom's factory templates, e.g.
 * "Basic Book", and return its folder. Bloom lands in the Edit tab, showing the new book's cover.
 *
 * This is the same action as selecting the template in Sources For New Books and clicking
 * MAKE A BOOK USING THIS SOURCE.
 */
export async function makeBookFromTemplate(
    page: Page,
    templateTitle: string,
): Promise<string> {
    return makeBookFromSourceBook(page, "Templates", templateTitle);
}

/**
 * Make a new book in the editable collection from a book in one of the collections under Sources
 * For New Books, and return its folder. `sourceCollectionName` is the collection's heading there,
 * e.g. "Sample Shells" (the shell books Bloom installs) or "Templates". Bloom lands in the Edit
 * tab, showing the new book's cover.
 *
 * This is the same action as selecting the book in Sources For New Books and clicking MAKE A BOOK
 * USING THIS SOURCE. A book that is not a template (a shell) gives a derivative: Bloom records the
 * source's copyright and license as the original's.
 */
export async function makeBookFromSourceBook(
    page: Page,
    sourceCollectionName: string,
    bookTitle: string,
): Promise<string> {
    await selectSourceBook(page, sourceCollectionName, bookTitle);
    return makeBookFromSelectedBook(page, bookTitle);
}

/**
 * Make a Basic Book with this title in English and one "Just Text" page whose English text is the
 * title followed by a period, leave it saved, and return its folder. Bloom is left in the Edit tab, on the cover.
 */
export async function makeBasicBookWithText(
    page: Page,
    title: string,
): Promise<string> {
    await makeBookFromTemplate(page, "Basic Book"); // lands on the cover in the Edit tab
    await typeInGroup(page, ".bookTitle", "en", title);
    await addPage(page, "Just Text");
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    await typeInGroup(page, ".bloom-translationGroup", "en", `${title}.`);
    // Leave the content page (back to the cover) so Bloom saves what was typed.
    await goToPage(page, (await getPages(page))[0].id);
    return findBookFolder(page, title);
}

/**
 * Make a new book from one of Bloom's factory templates the way a person does: select it in
 * Sources For New Books and click the book pane's MAKE A BOOK USING THIS SOURCE button (found by
 * its test id, not its words). Returns the new book's folder; Bloom lands in the Edit tab, showing
 * the new book's cover.
 *
 * makeBookFromTemplate gets the same result through the API, for a test whose subject is not the
 * making of the book.
 */
export async function makeBookFromTemplateWithItsButton(
    page: Page,
    templateTitle: string,
): Promise<string> {
    await selectSourceBook(page, "Templates", templateTitle);
    return clickMakeBookUsingThisSource(page, templateTitle);
}

/**
 * Make a new book from the book at `bookFolder` in the source collection whose id is
 * `collectionId` (one that a Bloom Pack installed, for example) the way a person does: select it
 * in Sources For New Books and click the book pane's MAKE A BOOK USING THIS SOURCE button. It takes
 * the collection's id rather than its name because an installed collection has the name of the
 * collection that it was made from, which can be the editable one. Returns the new book's folder;
 * Bloom lands in the Edit tab, showing the new book's cover.
 */
export async function makeBookFromSourceBookWithItsButton(
    page: Page,
    collectionId: string,
    bookFolder: string,
): Promise<string> {
    await switchTab(page, "collection");
    await waitForCollectionReady(page);
    await selectBookOfSourceCollection(page, collectionId, bookFolder);
    return clickMakeBookUsingThisSource(page, Path.basename(bookFolder));
}

/**
 * Click the book pane's MAKE A BOOK USING THIS SOURCE button (found by its test id, not its words)
 * for the source book that is selected, and wait for the new book. `sourceName` only names the
 * source in the failure message. Returns the new book's folder.
 */
async function clickMakeBookUsingThisSource(
    page: Page,
    sourceName: string,
): Promise<string> {
    // Only the book pane's button: the book menu has an entry with the same test id.
    const button = page.locator(
        'button[data-testid="CollectionTab.MakeBookUsingThisTemplate"]',
    );
    return makeBookFromSelectedBook(page, sourceName, async () => {
        await expect(
            button,
            `The book pane offers no enabled "Make a book using this source" button for "${sourceName}".`,
        ).toBeEnabled({ timeout: slowed(30000) });
        // The click starts a request that ends with Bloom reloading the shell document into the
        // Edit tab, so wait only for the click itself; makeBookFromSelectedBook waits for the book.
        await button.click({ noWaitAfter: true });
    });
}

/** Show the Collections tab and select one book of a source collection there. */
export async function selectSourceBook(
    page: Page,
    sourceCollectionName: string,
    bookTitle: string,
): Promise<void> {
    // A person makes a book from the Collections tab, and so does this. Selecting the template
    // while the Edit tab is showing a book has been seen to leave the Edit tab showing the
    // template, which has no page to edit, once the new book is made (every time the book being
    // left had a reader tool turned on), so a test making its second book would hang here.
    await switchTab(page, "collection");
    await waitForCollectionReady(page);
    const { collectionId, book } = await findSourceBook(
        page,
        sourceCollectionName,
        bookTitle,
    );
    await selectBookOfSourceCollection(page, collectionId, book.folderPath);
}

/** Select the book at `bookFolder` of the source collection whose id is `collectionId`. */
async function selectBookOfSourceCollection(
    page: Page,
    collectionId: string,
    bookFolder: string,
): Promise<void> {
    await apiPost(
        page,
        `collections/selected-book?path=${encodeURIComponent(bookFolder)}` +
            `&collection-id=${encodeURIComponent(collectionId)}`,
    );
}

/**
 * One book of a source collection (e.g. "Templates" or "Sample Shells"), with the id of that
 * collection. Throws, listing what Bloom does offer, when there is no such collection or book.
 */
export async function findSourceBook(
    page: Page,
    sourceCollectionName: string,
    bookTitle: string,
): Promise<{ collectionId: string; book: IBookInfo }> {
    // collections/list leaves out every source collection whose books have not been read yet,
    // and Bloom reads the factory collections in the background after the collection opens. So
    // wait for the collection to be listed rather than reading the list once.
    let collections: ICollectionInfo[] = [];
    let source: ICollectionInfo | undefined;
    try {
        // The message is built after the wait fails, so that it can name what WAS listed. A
        // message passed to expect.poll would be built before the first poll, when nothing is.
        await expect
            .poll(
                async () => {
                    collections = await apiGetJson<ICollectionInfo[]>(
                        page,
                        "collections/list",
                    );
                    source = collections.find(
                        (c) => c.name === sourceCollectionName,
                    );
                    return !!source;
                },
                { timeout: slowed(60000) },
            )
            .toBe(true);
    } catch {
        throw new Error(
            `Bloom never listed a "${sourceCollectionName}" source collection, so there is no ` +
                `"${bookTitle}" to make a book from. Collections: ` +
                collections.map((c) => c.name).join(", "),
        );
    }
    if (!source)
        throw new Error(
            `Bloom listed "${sourceCollectionName}" a moment ago and then lost it.`,
        );
    const books = await apiGetJson<IBookInfo[]>(
        page,
        `collections/books?collection-id=${encodeURIComponent(source.id)}`,
    );
    // Bloom lists a factory-installed book (a template or a Sample Shell) by its folder name
    // translated into the UI language (CollectionApi.HandleBooksRequest), so with a Spanish UI
    // "Basic Book" is listed as "Libro básico". A book is also found by its folder name.
    const book =
        books.find((b) => b.title === bookTitle) ??
        books.find((b) => Path.basename(b.folderPath) === bookTitle);
    if (!book)
        throw new Error(
            `There is no book called "${bookTitle}" in "${sourceCollectionName}". ` +
                `It has: ${books.map((b) => b.title).join(", ")}.`,
        );
    return { collectionId: source.id, book };
}

/**
 * The "Templates" source collection's entry for one factory template, e.g. "Basic Book", with the
 * id of that collection. Throws, listing what Bloom does offer, when there is no such template.
 */
async function findFactoryTemplate(
    page: Page,
    templateTitle: string,
): Promise<{ collectionId: string; template: IBookInfo }> {
    const { collectionId, book } = await findSourceBook(
        page,
        "Templates",
        templateTitle,
    );
    return { collectionId, template: book };
}

/**
 * Make a new book from a book that is already in the editable collection, and return the new
 * book's folder. Bloom lands in the Edit tab, showing the new book's cover.
 *
 * For a template book in the collection this is the collection tab's "Make a book using this
 * template". The same command derives a book from any book Bloom has selected, which is how a test
 * stands in for "make a derivative of a book someone else made": the book is in this collection,
 * but whatever it was made from need not be.
 */
export async function makeBookFromBookInCollection(
    page: Page,
    bookFolder: string,
): Promise<string> {
    // A person does this from the Collection tab. Asked from the Edit tab, Bloom makes the book
    // and reports it selected, but the Edit tab never loads a page of it.
    await switchTab(page, "collection");
    await selectBook(page, bookFolder);
    return makeBookFromSelectedBook(page, Path.basename(bookFolder));
}

/**
 * Make a new book from a template book in the editable collection the way a person does: right-click
 * its tile on the Collections tab and choose "Make a book using this source" (found by its test id,
 * not its words). Returns the new
 * book's folder; Bloom lands in the Edit tab, showing the new book's cover. Fails, naming what the
 * menu offered, when the menu has no such command, as it has none for a book that is not a
 * template.
 *
 * makeBookFromBookInCollection gets the same result through the API, for a test whose subject is
 * not the menu.
 */
export async function makeBookFromBookInCollectionWithItsMenu(
    page: Page,
    bookFolder: string,
): Promise<string> {
    await switchTab(page, "collection");
    await selectBook(page, bookFolder);
    return makeBookFromSelectedBook(page, Path.basename(bookFolder), () =>
        chooseFromSelectedBookMenuByTestId(
            page,
            "CollectionTab.MakeBookUsingThisTemplate",
        ),
    );
}

/**
 * Ask Bloom to make a book from whatever book is selected, and wait for the new book to exist.
 * `sourceName` only names the source in the failure message. `askBloom` makes the request; by
 * default it goes straight to the API.
 */
async function makeBookFromSelectedBook(
    page: Page,
    sourceName: string,
    askBloom: () => Promise<unknown> = () =>
        apiPost(page, "app/makeFromSelectedBook"),
): Promise<string> {
    const before = await listEditableBooks(page);
    await askBloom();

    // Bloom makes the book, selects it, and switches to the Edit tab. Wait for the book to exist
    // rather than for the tab, so the folder we return is real.
    let made: IBookInfo | undefined;
    await expect
        .poll(
            async () => {
                made = (await listEditableBooks(page)).find(
                    (b) =>
                        !before.some((old) => old.folderPath === b.folderPath),
                );
                return !!made;
            },
            {
                timeout: slowed(90000),
                message: `Bloom never added a book made from "${sourceName}".`,
            },
        )
        .toBe(true);
    await waitForEditablePage(page);
    return made!.folderPath;
}

/**
 * The folder of one of Bloom's factory templates, e.g. "Basic Book", as installed with this Bloom.
 * A test reads the template's files from here to check the dialog against the disk, or to show
 * that Bloom left them alone.
 */
export async function getFactoryTemplateFolder(
    page: Page,
    templateTitle: string,
): Promise<string> {
    const { template } = await findFactoryTemplate(page, templateTitle);
    return Path.normalize(template.folderPath);
}

/**
 * The labels of the pages a factory template offers to the Add Page dialog, in the template's own
 * order, read from the template's HTML file on disk. This is the dialog's oracle: it comes from
 * the file, not from Bloom's server or from the dialog.
 *
 * A template page is a .bloom-page with an id and data-page="extra"; its label is its .pageLabel
 * text. That is the same filter the dialog applies (see TemplateBookPages.tsx). Pages that a
 * template restricts to one orientation are left out, because which of those the dialog shows
 * depends on the book's layout, so a template with such a page needs this helper taught about it.
 */
export async function getFactoryTemplatePageLabels(
    page: Page,
    templateTitle: string,
): Promise<string[]> {
    const folder = await getFactoryTemplateFolder(page, templateTitle);
    const htmlFiles = fs
        .readdirSync(folder)
        .filter((name) => /\.html?$/i.test(name));
    if (htmlFiles.length !== 1)
        throw new Error(
            `Expected one HTML file in ${folder}, found: ${htmlFiles.join(", ") || "(none)"}.`,
        );
    const html = fs.readFileSync(Path.join(folder, htmlFiles[0]), "utf8");
    // Parse in the browser: Node has no HTML parser, and the page's DOMParser is the same one the
    // dialog uses to read the template.
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return Array.from(
            dom.querySelectorAll('.bloom-page[id][data-page="extra"]'),
        )
            .filter((p) => !p.hasAttribute("data-initial-page-orientation"))
            .map(
                (p) => p.querySelector(".pageLabel")?.textContent?.trim() ?? "",
            );
    }, html);
}

/**
 * The folder of the book with this title, in the collection Bloom has open.
 *
 * A test cannot hold on to the folder it got when it made the book: Bloom renames a book's folder
 * to match its title, so the folder changes the first time the book is saved with a new title.
 */
export async function findBookFolder(
    page: Page,
    title: string,
    timeoutMs = slowed(30000),
): Promise<string> {
    // The collection learns a new title when the book is saved, a moment after the page it was
    // typed on is left, so keep asking for a while before giving up.
    let books: IBookInfo[] = [];
    let book: IBookInfo | undefined;
    try {
        await expect
            .poll(
                async () => {
                    books = await listEditableBooks(page);
                    book = books.find((b) => b.title === title);
                    return !!book;
                },
                { timeout: timeoutMs },
            )
            .toBe(true);
    } catch {
        throw new Error(
            `The collection has no book called "${title}". It has: ` +
                books.map((b) => `"${b.title}"`).join(", ") +
                ".",
        );
    }
    return book!.folderPath;
}

/**
 * Which of the collection's languages the book shows, by tag, as the Edit tab's
 * Monolingual/Bilingual/Trilingual dropdown has them. The reading side of setContentLanguages.
 */
export async function getContentLanguages(page: Page): Promise<string[]> {
    const usage = await apiGetJson<IContentLanguageUsage>(
        page,
        "editView/topBar/contentLanguageUsage",
    );
    return usage.languages
        .filter((language) => language.isUsedForContent)
        .map((language) => language.id);
}

/**
 * Set exactly which of the collection's languages the book shows, by the same route as the Edit
 * tab's Monolingual/Bilingual/Trilingual dropdown. Any language can be turned off, Language 1
 * included, as long as one other stays on.
 *
 * Each change makes Bloom save the page and then reload it, but only if Bloom is editing the page
 * at that moment. If the change arrives while the page is still loading, or while an earlier save
 * is still running, Bloom neither saves nor reloads (EditingModel.SaveThen), and the book records
 * the new languages while the Edit tab goes on showing the old ones. So before each change this
 * waits for the page to be ready for editing, and after it this waits for the reload to finish.
 */
export async function setContentLanguages(
    page: Page,
    tags: string[],
): Promise<void> {
    // Each change makes Bloom reload the page, so this is a page-changing request and must not
    // arrive while the Edit tab is still loading one. See waitForEditTabSettled.
    await waitForEditTabSettled(page);
    const usage = await apiGetJson<IContentLanguageUsage>(
        page,
        "editView/topBar/contentLanguageUsage",
    );
    // Turn the wanted languages on before turning any off: Bloom refuses to turn off the only
    // language that is on, so going from Language 1 alone to Language 2 alone needs Language 2 on
    // first.
    const turnOnFirst = [...usage.languages].sort(
        (a, b) => Number(tags.includes(b.id)) - Number(tags.includes(a.id)),
    );
    for (const language of turnOnFirst) {
        const wanted = tags.includes(language.id);
        if (language.isUsedForContent === wanted) continue;
        await waitForEditablePage(page);
        const pageId = await editablePageFrame(page)
            .locator(".bloom-page")
            .getAttribute("id");
        if (!pageId)
            throw new Error(
                "The page in the Edit tab has no id, so its reload cannot be awaited.",
            );
        await markEditablePage(page);
        await apiPost(
            page,
            "editView/topBar/contentLanguageUsageChange",
            JSON.stringify({
                languageTag: language.id,
                isUsedForContent: wanted,
            }),
            "application/json",
        );
        await expect
            .poll(
                async () =>
                    (
                        await apiGetJson<IContentLanguageUsage>(
                            page,
                            "editView/topBar/contentLanguageUsage",
                        )
                    ).languages.find((l) => l.id === language.id)
                        ?.isUsedForContent,
                {
                    timeout: slowed(30000),
                    message: `Bloom never reported ${language.id} as ${wanted ? "shown" : "hidden"}.`,
                },
            )
            .toBe(wanted);
        await waitForEditablePageReload(page, pageId);
    }
    await waitForEditTabSettled(page);
}

/**
 * The bar of controls the Edit tab shows above the page frame (AbovePageControls.tsx): the Change
 * Layout switch, a cover's layout menu, a game page's tabs. It is in the Edit tab's own document,
 * not in the page frame.
 */
export function abovePageControls(page: Page): Locator {
    return page.locator(".above-page-controls");
}

/**
 * Give the page being edited, a page of a template book, a label of its own, the way the template's
 * author does: type it in the label box at the start of the bar above the page.
 * Returns once the page holds the new label. The Add Page dialog lists the template's pages under
 * their labels.
 */
export async function renameTemplatePage(
    page: Page,
    label: string,
): Promise<void> {
    const box = abovePageControls(page).locator(".template-page-label");
    await expect(
        box,
        "The bar above the page offers no label box, so this is not a page of a template book.",
    ).toBeVisible({ timeout: slowed(30000) });
    await box.fill(label);
    await expect
        .poll(
            () =>
                editablePageFrame(page)
                    .locator(".bloom-page .pageLabel")
                    .first()
                    .textContent(),
            {
                timeout: slowed(15000),
                message: `The page never took the label "${label}" typed in the bar.`,
            },
        )
        .toBe(label);
}

/** The Edit tab's frame holding the page being edited. Throws if the Edit tab is not showing. */
export function editablePageFrame(page: Page): Frame {
    const frame = page.frame({ name: "page" });
    if (!frame)
        throw new Error(
            "There is no 'page' frame, so Bloom is not showing a page in the Edit tab. " +
                `Frames: ${page
                    .frames()
                    .map((f) => f.name() || "(main)")
                    .join(", ")}.`,
        );
    return frame;
}

/** Wait until Bloom's Edit tab reports that it is editing a page (the e2e/isEditingPage hook). */
export async function waitForBloomEditing(
    page: Page,
    timeoutMs: number,
    message: string,
): Promise<void> {
    await expect
        .poll(async () => (await apiGet(page, "e2e/isEditingPage")).body, {
            timeout: timeoutMs,
            message,
        })
        .toBe("true");
}

/**
 * Wait until the Edit tab is showing a page, and Bloom has finished loading that page and is
 * editing it. Not every page has a text box (the "Image For Thumbnail" page a new template starts
 * on has none), so this waits for the page itself; a helper that types waits for its own box.
 *
 * The second half matters: while the Edit tab is still navigating to a page, Bloom silently ignores
 * any command that begins with saving it (add a page, duplicate, delete, jump elsewhere). The page
 * can look ready in the DOM a moment before Bloom is, so this asks Bloom as well, through the e2e
 * hook that reports its editing state.
 *
 * It also waits for the iframe element itself to have a size in Bloom's window. The other checks
 * look at the document inside the frame, and that document can be fully laid out while the iframe
 * has no box yet, because switching back to the Edit tab rebuilds the view around it. Playwright
 * cannot measure an element inside an iframe that has no box, even when the page's own script
 * reports a perfectly good rectangle for it. Without this wait, a helper that measures an inline
 * image would fail in a test that is about something else.
 *
 * It waits for the toolbox's frame as well, which loads on its own and can come after the page.
 *
 * Finally, Bloom reports that it is editing before the page's own script has decided which
 * language boxes to show. Until it has, every box on the page is hidden, so an inline image inside
 * one is in the DOM but has no box on the screen, and measuring it fails in the same misleading
 * way. So when the page has text boxes, this waits until one of them is showing.
 */
export async function waitForEditablePage(
    page: Page,
    timeoutMs = slowed(90000),
): Promise<void> {
    await expect
        .poll(
            async () => {
                const frame = page.frame({ name: "page" });
                if (!frame) return 0;
                return frame
                    .locator(".bloom-page")
                    .count()
                    .catch(() => 0);
            },
            {
                timeout: timeoutMs,
                message: "The Edit tab never showed a page.",
            },
        )
        .toBeGreaterThan(0);
    await waitForBloomEditing(
        page,
        timeoutMs,
        "Bloom never finished loading the page in the Edit tab (its editing state never became Editing).",
    );
    await waitForToolboxFrame(page, timeoutMs);
    await expect
        .poll(
            async () => {
                const box = await page
                    .locator("iframe#page")
                    .boundingBox()
                    .catch(() => null);
                return box ? Math.min(box.width, box.height) : 0;
            },
            {
                timeout: timeoutMs,
                message:
                    "The Edit tab's page frame never got a box of its own in Bloom's window, so " +
                    "nothing inside it can be measured.",
            },
        )
        .toBeGreaterThan(0);
    // With all pages showing, the Edit tab covers the page frame, taking its clicks, until the new
    // page shows (showPageLoadingCover in pageFrame.ts).
    await expect(
        page.locator("#page-loading-cover"),
        "The Edit tab never took away the cover it puts over the pages while it changes pages.",
    ).toHaveCount(0);
    // The page's script (updateLanguageVisibility) adds bloom-visibility-code-on to each box it
    // decides to show, and the CSS hides every box that lacks it.
    const groupCount = await editablePageFrame(page)
        .locator(".bloom-page .bloom-translationGroup")
        .count()
        .catch(() => 0);
    if (groupCount === 0) return;
    await expect
        .poll(
            async () =>
                await editablePageFrame(page)
                    .locator(
                        ".bloom-page .bloom-editable.bloom-visibility-code-on",
                    )
                    .count()
                    .catch(() => 0),
            {
                timeout: timeoutMs,
                message:
                    "The page's script never decided which language boxes to show, so every box " +
                    "on the page is still hidden.",
            },
        )
        .toBeGreaterThan(0);
}

/** What the Edit tab is doing now, as e2e/editState reports it. */
export async function getEditTabState(page: Page): Promise<IEditTabState> {
    return apiGetJson<IEditTabState>(page, "e2e/editState");
}

/** What e2e/editState replies with: what the Edit tab is doing. */
interface IEditTabState {
    /** A name from Bloom's State enum: NoPage, Navigating, Editing. */
    state: string;
    /** The page that state is about, or "". */
    pageId: string;
    /** Whether the Edit tab is the tab being shown. */
    visible: boolean;
    /** How many times the page now shown has told Bloom its DOM had loaded. */
    pageLoadAnnouncements: number;
}

/**
 * How long the Edit tab must report the same page, with no new announcement, before this counts
 * as settled. It has to cover the gap between the two announcements of one page load, which has
 * been seen to reach a second. John approved this wait on 2026-09-03, as
 * src/BloomBrowserUI/AGENTS.md asks.
 */
const kEditTabQuietPeriodMs = 1500;

/**
 * Wait until the Edit tab is settled on a page: showing it, in the Editing state, and done
 * announcing that the page has loaded.
 *
 * Ask this before any request that changes the page. The Edit tab refuses such a request while it
 * navigates, and a page announces itself to Bloom more than once, so the Editing state can show
 * between two announcements of one load, before the page has finished arriving. Waiting for the
 * Editing state alone is therefore not enough. The condition this waits for is that the page and
 * the count of announcements have both held still for kEditTabQuietPeriodMs, so it returns as
 * soon as that holds.
 *
 * The DOM cannot show when the new page has arrived. Bloom leaves the previous page in the frame
 * while it loads the next one, so a test looking at the frame sees a settled Edit tab throughout.
 *
 * With all pages showing, the Edit tab keeps the page being left in a frame renamed
 * "page-outgoing" until the new page has drawn the pages around it (see loadPageIntoFrame in
 * pageFrame.ts), seconds after Bloom is editing the new page. page.frame({ name: "page" }) can
 * still return that departing frame, so the Edit tab is not settled until it has gone.
 *
 * After a change that moves things on every page (a new page size or theme), Bloom shows the page
 * and then brings every page up to date behind a progress box, which empties the editor and then
 * shows the page again. That counts as not settled, from the moment the change is recorded until
 * the page is back.
 */
export async function waitForEditTabSettled(
    page: Page,
    timeoutMs = slowed(90000) + kPageLayoutUpdateTimeout,
): Promise<void> {
    let lastReading = "";
    let unchangedSince = 0;
    await expect
        .poll(
            async () => {
                const now = await getEditTabState(page);
                if (!now.visible || now.state !== "Editing") {
                    lastReading = "";
                    return now.state;
                }
                const reading = `${now.pageId} ${now.pageLoadAnnouncements}`;
                if (reading !== lastReading) {
                    lastReading = reading;
                    unchangedSince = Date.now();
                }
                const quietFor = Date.now() - unchangedSince;
                if (quietFor < kEditTabQuietPeriodMs)
                    return `Editing, but page ${now.pageId} last announced itself ${quietFor}ms ago`;
                if ((await page.locator("#page-outgoing").count()) > 0)
                    return "Editing, but All Pages still shows the page being left";
                if (await isPageLayoutUpdateUnderwayOrDue(page)) {
                    // The update will empty the editor and load the page again when it is done.
                    lastReading = "";
                    return "Editing, but Bloom is about to bring the book's pages up to date";
                }
                return "Editing";
            },
            {
                // Poll often, so that the wait is only as long as the quiet period needs.
                intervals: [250],
                timeout: timeoutMs,
                message:
                    "The Edit tab never settled on a page, so a request to change pages could be lost.",
            },
        )
        .toBe("Editing");
}

/**
 * If a change that moves things on the pages has made Bloom's page layout update due, or it is
 * running, wait until it is over and the Edit tab has settled on the page again (see
 * waitForEditTabSettled). Otherwise return at once.
 */
export async function waitForAnyPageLayoutUpdate(page: Page): Promise<void> {
    if (await isPageLayoutUpdateUnderwayOrDue(page))
        await waitForEditTabSettled(page);
}

/** One page of the selected book, as e2e/pages reports it. */
export interface IBookPage {
    /** The page's id, which is what editView/jumpToPage takes. */
    id: string;
    /** The page list's caption for the page: its number, or its name for front and back matter. */
    caption: string;
    /** False for the cover, the credits page, and the rest of the front and back matter. */
    isContentPage: boolean;
}

/**
 * The pages of the selected book, in order.
 *
 * This asks Bloom rather than reading the page-list thumbnails, because the thumbnails do not say
 * which pages are front or back matter, and a test that guessed from their markup would break the
 * first time that markup changed.
 */
export async function getPages(page: Page): Promise<IBookPage[]> {
    return apiGetJson<IBookPage[]>(page, "e2e/pages");
}

/** The book's content pages: everything except the front and back matter. */
export async function getContentPages(page: Page): Promise<IBookPage[]> {
    return (await getPages(page)).filter((p) => p.isContentPage);
}

/** One template page the Add Page dialog offers, as e2e/templatePages reports it. */
interface ITemplatePage {
    id: string;
    /** The label the Add Page dialog shows for the thumbnail, e.g. "Basic Text & Image". */
    label: string;
    /** The template book that holds the page. The addPage API needs it as well as the id. */
    templateBookPath: string;
    /** The title of that template book, which is the group heading in the Add Page dialog. */
    templateBookTitle: string;
}

/**
 * Add content pages to the selected book, by the same route as the Add Page dialog: pick the
 * template page with this label, then insert it `times` times.
 *
 * The pages on offer are the ones the dialog would show, in its order: the book's own template
 * first, then Basic Book and the other installed templates. The first page with the label wins,
 * so a label the book's own template has always comes from there; pass `templateBookTitle` to
 * insist on a particular template, e.g. "Basic Book" for a fresh template book of your own, which
 * has no pages of its own yet.
 *
 * A book made from a template starts with front and back matter only, because every page of a
 * template book is a template page. So a test that needs a content page adds one.
 *
 * Some template pages come in two versions with one label, one laid out for each orientation
 * (data-initial-page-orientation, in the Games template). The Add Page dialog offers only the one
 * for the book's orientation (PageChooserDialog.tsx); pass `orientation` to pick the same one.
 * Without it the first version wins.
 */
export async function addPage(
    page: Page,
    templatePageLabel: string,
    times = 1,
    templateBookTitle?: string,
    orientation?: "portrait" | "landscape",
): Promise<void> {
    const templates = await apiGetJson<ITemplatePage[]>(
        page,
        "e2e/templatePages",
    );
    // Compare trimmed: a template book writes its page label as HTML, so a label defined over
    // several lines (every page in the Games template) arrives wrapped in newlines and indentation.
    const wanted = templatePageLabel.trim();
    const template = templates.find(
        (t) =>
            t.label.trim() === wanted &&
            (!templateBookTitle || t.templateBookTitle === templateBookTitle) &&
            (!orientation ||
                isTemplatePageForOrientation(
                    t.templateBookPath,
                    t.id,
                    orientation,
                )),
    );
    if (!template)
        throw new Error(
            `No template offers a page called "${templatePageLabel}"` +
                (templateBookTitle ? ` in "${templateBookTitle}"` : "") +
                `. On offer: ` +
                templates
                    .map((t) => `${t.templateBookTitle}: ${t.label.trim()}`)
                    .join(", ") +
                ".",
        );
    const before = (await getPages(page)).length;
    // Bloom drops an add that comes before the Edit tab is editing (see below), and a test that
    // has just switched to the Edit tab gets here before then.
    await waitForBloomEditing(
        page,
        slowed(90000),
        `The Edit tab was never ready to add the "${templatePageLabel}" page(s): its editing state never became Editing.`,
    );
    await apiPost(
        page,
        "addPage",
        JSON.stringify({
            templateBookPath: template.templateBookPath,
            pageId: template.id,
            numberToAdd: times,
            // The Add Page dialog always sends these three, and the API reads all of them, so
            // leaving one out makes it throw. See PageChooserDialog.tsx.
            convertWholeBook: false,
            allowDataLoss: false,
            dataToolId: "",
        }),
        "application/json",
    );
    // Bloom answers this request 200 even when it drops the add because the Edit tab was not yet
    // ready for one (see AUTOMATION-DEBT.md), so the page count is the only honest confirmation.
    await expect
        .poll(async () => (await getPages(page)).length, {
            timeout: slowed(60000),
            message: `Bloom never added the "${templatePageLabel}" page(s).`,
        })
        .toBe(before + times);
    await waitForEditTabSettled(page);
}

/**
 * Whether the Add Page dialog offers this template page in a book of this orientation: a page with
 * no data-initial-page-orientation is offered in both (PageChooserDialog.tsx). Reads the template
 * book's file.
 */
function isTemplatePageForOrientation(
    templateBookPath: string,
    pageId: string,
    orientation: "portrait" | "landscape",
): boolean {
    const html = fs.readFileSync(templateBookPath, "utf8");
    // The page's opening tag: from the "<div" before its id to the ">" that closes the tag.
    const idAt = html.indexOf(`id="${pageId}"`);
    if (idAt < 0)
        throw new Error(
            `The template book ${templateBookPath} has no page with id ${pageId}.`,
        );
    const tag = html.slice(
        html.lastIndexOf("<div", idAt),
        html.indexOf(">", idAt),
    );
    const match = /data-initial-page-orientation="([^"]*)"/.exec(tag);
    return !match || match[1] === orientation;
}

/**
 * Add one content page with this template label, as addPage does (which says what the last two
 * parameters are for), and return the new page's id.
 */
export async function addPageAndGetId(
    page: Page,
    templatePageLabel: string,
    templateBookTitle?: string,
    orientation?: "portrait" | "landscape",
): Promise<string> {
    const before = new Set((await getContentPages(page)).map((p) => p.id));
    await addPage(page, templatePageLabel, 1, templateBookTitle, orientation);
    const added = (await getContentPages(page)).filter(
        (p) => !before.has(p.id),
    );
    expect(
        added.length,
        `Adding a "${templatePageLabel}" page should add one page`,
    ).toBe(1);
    return added[0].id;
}

/**
 * The id of the page the Edit tab is showing, or undefined when it is not showing one. A test uses
 * this to check where Bloom took it, e.g. that "Click to fix" on a missing title opened the cover.
 */
export async function getShownPageId(page: Page): Promise<string | undefined> {
    const frame = page.frame({ name: "page" });
    if (!frame) return undefined;
    return (
        (await frame
            .locator(".bloom-page")
            .first()
            .getAttribute("id")
            .catch(() => null)) ?? undefined
    );
}

/**
 * Leave the page being edited and come back to it, which saves it and builds its editing surfaces
 * again. Use it when something on the page has been left in a state the page cannot get out of by
 * itself, such as a drawing surface that stays over the page until the page is rebuilt.
 *
 * Throws if the book has only one page, because then there is nowhere to go and back from.
 */
export async function reloadPageBeingEdited(page: Page): Promise<void> {
    const wasShowing = await getShownPageId(page);
    if (!wasShowing)
        throw new Error(
            "The Edit tab is not showing a page, so there is none to reload.",
        );
    const other = (await getPages(page)).find((p) => p.id !== wasShowing);
    if (!other)
        throw new Error(
            "The book has only one page, so there is nowhere to go and come back from.",
        );
    await goToPage(page, other.id);
    await goToPage(page, wasShowing);
}

/**
 * Show a page in the Edit tab. This is also how a test SAVES what it typed: Bloom writes the page
 * it is leaving, so text typed into a box reaches the file only once the book moves off that page.
 * It first waits until Bloom has that page as it is now (waitForBloomToHavePageAsItIs), so a test
 * of leaving a page the moment it changes needs a way of leaving that does not wait.
 */
export async function goToPage(page: Page, pageId: string): Promise<void> {
    await waitForBloomToHavePageAsItIs(page);
    // Wait for the Edit tab first. A jump asked for while it is still loading a page is refused
    // (see waitForEditTabSettled), so ask at a moment when the tab acts on the jump at once.
    // Then ask, and ask again if the tab was busy after all. The tab answers with an error when
    // it cannot jump (EditingModel.JumpToPage), rather than dropping the jump and reporting
    // success as it used to, so a refusal is visible here instead of turning into a 60-second
    // wait for a page that is not coming. Three tries, because the wait above closes the window
    // for a refusal without quite shutting it: the tab can start loading the page list in the
    // moment between the wait finishing and this request arriving.
    let refusal: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await waitForEditTabSettled(page);
        refusal = undefined;
        await apiPost(page, "editView/jumpToPage", pageId, "text/plain").catch(
            (error) => {
                refusal = error;
            },
        );
        if (refusal === undefined) break;
    }
    if (refusal !== undefined)
        throw new Error(
            `The Edit tab refused to show page ${pageId} three times running: ${refusal}`,
        );
    const showing = async () =>
        (await page
            .frame({ name: "page" })
            ?.locator(`.bloom-page[id="${pageId}"]`)
            .count()
            .catch(() => 0)) ?? 0;
    try {
        await expect.poll(showing, { timeout: slowed(60000) }).toBe(1);
    } catch {
        // Say what the frame does hold. "Bloom never showed the page" on its own cannot tell a
        // page that never arrived from a page that arrived and was replaced by another one.
        const frame = page.frame({ name: "page" });
        const heldPageIds = frame
            ? await frame
                  .locator(".bloom-page")
                  .evaluateAll((pages) => pages.map((p) => p.id))
                  .catch(() => ["(could not read the frame)"])
            : [];
        // Read this the forgiving way. A shell document Bloom is not driving is one of the
        // failures this message exists to explain, and in exactly that case the request can
        // fail. Letting it throw here would replace the whole diagnostic with its own error.
        const drivenShell = await apiGet(page, "e2e/shellUrl")
            .then((response) => response.body)
            .catch((error) => `(could not be read: ${error})`);
        // The state the Edit tab is in says how far the jump got: still Navigating, or Editing
        // the page it already had.
        const editState = await apiGet(page, "e2e/editState")
            .then((response) => response.body)
            .catch((error) => `(could not be read: ${error})`);
        throw new Error(
            `Bloom never showed page ${pageId} in the Edit tab. ` +
                `The Edit tab is at ${editState}. ` +
                (frame
                    ? `The 'page' frame is at ${frame.url()} and holds [${heldPageIds.join(", ")}].`
                    : `There is no 'page' frame.`) +
                ` Bloom drives the shell at ${drivenShell}; ` +
                `this test is watching ${page.url()}. If those name different documents, the test ` +
                `attached to the wrong one and nothing Bloom does will ever appear (see AUTOMATION-DEBT.md).`,
        );
    }
    // The page being in the frame is not the whole of arriving: Bloom is still setting it up, and
    // it re-navigates the page list too. Leave the Edit tab settled, so whatever the test does
    // next is not working against a frame that is about to be replaced.
    await waitForEditTabSettled(page);
}

/**
 * One language's box of one translation group on the page being shown. `groupSelector` picks the
 * group, e.g. ".bookTitle" for the cover title; when the page has several groups that match,
 * `groupIndex` says which one, in document order. Waits for nothing.
 */
export function groupTextBox(
    page: Page,
    groupSelector: string,
    languageTag: string,
    groupIndex = 0,
): Locator {
    return editablePageFrame(page)
        .locator(groupSelector)
        .nth(groupIndex)
        .locator(`.bloom-editable[lang="${languageTag}"]`)
        .first();
}

/**
 * Click in one language's box of one translation group on the page being shown, so that it has the
 * focus, the way a person starts editing it. `groupSelector` picks the group, e.g. ".bookTitle" for
 * the cover title; when the page has several groups that match, `groupIndex` says which one, in
 * document order. Waits until the box has the focus, and returns it.
 *
 * Focusing a box is also what makes Bloom show the box's format gear (see helpers/formatDialog.ts).
 */
export async function clickInGroup(
    page: Page,
    groupSelector: string,
    languageTag: string,
    groupIndex = 0,
): Promise<Locator> {
    const box = groupTextBox(page, groupSelector, languageTag, groupIndex);
    await box.waitFor({ state: "visible", timeout: slowed(30000) });
    await box.click();
    await expect(
        box,
        `Clicking in the "${languageTag}" box of "${groupSelector}" did not give it the focus.`,
    ).toBeFocused({ timeout: slowed(15000) });
    return box;
}

/**
 * How many characters of a text box's text come before the caret, or -1 when there is no caret in
 * the box: when the selection is elsewhere, or is a stretch of selected text rather than a caret.
 * `box` is a box on the page being edited, such as the one clickInGroup returns.
 */
export async function getCaretOffset(box: Locator): Promise<number> {
    return box.evaluate((element) => {
        const selection = element.ownerDocument.getSelection();
        if (
            !selection ||
            selection.rangeCount === 0 ||
            !selection.isCollapsed ||
            !element.contains(selection.focusNode)
        )
            return -1;
        const range = element.ownerDocument.createRange();
        range.selectNodeContents(element);
        range.setEnd(selection.focusNode!, selection.focusOffset);
        return range.toString().length;
    });
}

/**
 * Wait until the page being shown has finished what it does by itself after loading, and Bloom has
 * received the page as it then stands. Use it where a test visits a page and moves on, and the
 * page's saved form matters.
 *
 * One fixed wait, for a specific reason: OverflowChecker.AdjustSizeOrMarkOverflowSoon checks each
 * text box exactly 1000 ms after the page loads (and may set its min-height), on a timer the delay
 * register does not track. A person reading the page lets it run; so does this. After that, wait
 * on state: the page's snapshot stream has nothing left to send (isSnapshotStreamIdle in
 * pageSnapshot.ts).
 */
export async function waitForPageToSettle(page: Page): Promise<void> {
    await page.waitForTimeout(1050);
    await waitForSnapshotStreamIdle(page);
}

/**
 * How long the page in the Edit tab may take to have nothing left to send Bloom: as long as
 * waitForEditablePage gives a page to load. Sending a change takes milliseconds, but a page that has
 * just loaded may still be loading when a test asks: Bloom reports that it is editing before
 * CKEditor has started on the page's text boxes and before the page has sent its first snapshot,
 * and on a busy machine Bloom can take tens of seconds to answer those requests.
 */
const kPageSendTimeoutMs = slowed(90000);

/**
 * Wait until the page being edited has nothing left to send Bloom: no change waiting out the quiet
 * time, no gather under way, and no post unanswered (isSnapshotStreamIdle in pageSnapshot.ts).
 * Only for a page known to be loaded and editable; a frame still loading its page has no stream to
 * ask, and this fails rather than guess.
 */
export async function waitForSnapshotStreamIdle(page: Page): Promise<void> {
    await expect
        .poll(
            async () => {
                const idle = await readSnapshotStreamIdle(
                    editablePageFrame(page),
                );
                if (idle === undefined)
                    throw new Error(
                        "The page being edited has no snapshot stream: it is not an editable page, " +
                            "or it has not finished loading.",
                    );
                return idle;
            },
            {
                timeout: kPageSendTimeoutMs,
                message:
                    "The page being edited never finished sending itself to Bloom.",
            },
        )
        .toBe(true);
}

/**
 * Wait until Bloom has the page being edited as it is now, before a test leaves it (goToPage,
 * selectPage, switchTab). Bloom saves the page it is leaving from the last snapshot that page sent,
 * which comes a moment after each change (kQuietMs in pageSnapshot.ts), and no person leaves a page
 * that fast; a test can, after typing, an Undo or a drag. Unlike waitForSnapshotStreamIdle this
 * works at any moment: with no page frame, a page whose stream is not set up yet, or a page that a
 * reload replaces while this asks, there is no unsent change, so it returns.
 */
export async function waitForBloomToHavePageAsItIs(page: Page): Promise<void> {
    await expect
        .poll(
            async () => {
                const frame = page.frame({ name: "page" });
                if (!frame) return true;
                return (
                    (await readUnlessDocumentReplaced(() =>
                        readSnapshotStreamIdle(frame),
                    )) ?? true
                );
            },
            {
                // The page waits only kQuietMs (25 ms) before it sends a snapshot.
                intervals: [50],
                timeout: kPageSendTimeoutMs,
                message:
                    "The page being left never finished sending itself to Bloom.",
            },
        )
        .toBe(true);
}

/**
 * Whether the page in `frame` has nothing left to send Bloom (isSnapshotStreamIdle in
 * pageSnapshot.ts); undefined when its snapshot stream is not set up: not an editable page, or one
 * whose script has not run yet.
 */
function readSnapshotStreamIdle(frame: Frame): Promise<boolean | undefined> {
    return frame.evaluate(() => {
        const isIdle = (
            window as unknown as {
                editablePageBundle?: { isSnapshotStreamIdle?: () => boolean };
            }
        ).editablePageBundle?.isSnapshotStreamIdle;
        return typeof isIdle === "function" ? isIdle() : undefined;
    });
}

/**
 * Wait until Bloom has received the page being edited with `text` in it.
 *
 * Every save takes the page from the copy the browser sends Bloom a moment after typing settles
 * (its "snapshot"), so this is the wait a test needs between typing and an action that saves --
 * the moment a person takes before moving on. Acting within that moment saves the page as it was
 * just before the last keystroke, which is a deliberate trade, not a bug (see kQuietMs in
 * src/BloomBrowserUI/bookEdit/js/pageSnapshot.ts). Reads Bloom's e2e/pageSnapshotIncludes hook
 * rather than waiting a fixed time.
 */
export async function waitForBloomToHaveTyping(
    page: Page,
    text: string,
    timeoutMs = slowed(15000),
): Promise<void> {
    await expect
        .poll(
            async () =>
                (
                    await apiGet(
                        page,
                        `e2e/pageSnapshotIncludes?text=${encodeURIComponent(text)}`,
                    )
                ).body,
            {
                timeout: timeoutMs,
                message: `Bloom never received the page being edited with "${text}" in it.`,
            },
        )
        .toBe("true");
}

/**
 * Type text into one language's box of one translation group on the page being shown, the way a
 * person does. `groupSelector` picks the group, e.g. ".bookTitle" for the cover title; when the
 * page has several groups that match, `groupIndex` says which one, in document order.
 *
 * Pass an empty string to clear the box; that is how a test makes a translation incomplete. A
 * newline in `text` presses Enter, which starts a new paragraph, as it does for a person.
 * Nothing reaches the file until the book leaves this page — see goToPage.
 *
 * Returns once Bloom has the page with the text in it, unless `thenWaitForBloomToHaveIt` is false.
 */
export async function typeInGroup(
    page: Page,
    groupSelector: string,
    languageTag: string,
    text: string,
    groupIndex = 0,
    thenWaitForBloomToHaveIt = true,
): Promise<void> {
    // Click in, select what is there, and type over it. A box here is a CKEditor surface, and
    // filling it directly leaves part of the old text behind.
    const box = await clickInGroup(
        page,
        groupSelector,
        languageTag,
        groupIndex,
    );
    await box.press("Control+a");
    await box.press("Delete");
    // One insertion rather than a key press per character: the box has focus, and CKEditor and
    // Bloom's own markup code both work from the input event this raises, so the result is the
    // same and the cost does not grow with the length of the text.
    //
    // What this does NOT do is raise keydown, keypress or keyup. So a test that types here does
    // not exercise anything in Bloom that listens for a key rather than for input, and the
    // assertion below cannot tell the difference. A test whose subject IS a key press needs a
    // helper of its own that presses that key. (AUTOMATION-DEBT.md: "Typing in a text box raises
    // no key events".)
    if (text) await page.keyboard.insertText(text);
    // Bloom's editor reacts to typing; confirm the box holds what we meant before moving on, so a
    // later failure cannot be blamed on text that never arrived. innerText, rather than textContent,
    // so that a paragraph break reads back as the newline that made it.
    await expect(box).toHaveText(text, {
        timeout: slowed(15000),
        useInnerText: true,
    });
    // Then wait until the browser has sent Bloom the page with the text in it, the moment a person
    // takes before doing anything else. Every save takes the page from that copy, which goes a
    // moment after the last change (see kQuietMs in pageSnapshot.ts), and the text above went in
    // as one change, so a save straight after it would lose all of it. A test whose subject is an
    // action taken straight after typing passes false.
    if (thenWaitForBloomToHaveIt) await waitForSnapshotStreamIdle(page);
}

/**
 * Empty one language's box of one translation group and paste plain text into it, the way a person
 * does who copied the text in another program, clicked in the box, deleted what was there and
 * pressed Ctrl+V. `groupSelector` and `groupIndex` pick the group as for typeInGroup.
 *
 * The box is emptied with the keyboard before the paste, as typeInGroup empties it, so this says
 * nothing about a paste that replaces selected text; a test of that selects and pastes itself.
 *
 * The text goes through Bloom's clipboard and the page's paste handling (see pasteFromClipboard in
 * helpers/clipboard.ts), not through typing. Nothing reaches the file until the book leaves this
 * page -- see goToPage.
 *
 * Returns the box, once it shows the text and Bloom has the page with the text in it.
 */
export async function pasteTextInGroup(
    page: Page,
    groupSelector: string,
    languageTag: string,
    text: string,
    groupIndex = 0,
): Promise<Locator> {
    const box = await clickInGroup(
        page,
        groupSelector,
        languageTag,
        groupIndex,
    );
    await box.press("Control+a");
    await box.press("Delete");
    await copyToClipboard(page, { text });
    await pasteFromClipboard(page);
    await expect(
        box,
        `Pasting into the "${languageTag}" box of "${groupSelector}" did not put the text there.`,
    ).toHaveText(text, { timeout: slowed(15000), useInnerText: true });
    await waitForSnapshotStreamIdle(page);
    return box;
}

/**
 * The languages whose box is showing in the translation groups that `groupSelector` picks on the
 * page being edited, in document order. A box that Bloom hides (display: none) is left out, and so
 * is the "z" box, which is only a pattern Bloom copies to make the others.
 */
export async function getLanguagesShownInGroup(
    page: Page,
    groupSelector: string,
): Promise<string[]> {
    return getLanguagesShownIn(editablePageFrame(page).locator(groupSelector));
}

/**
 * The languages whose box is showing in the translation groups `groups`, in document order: the
 * same as getLanguagesShownInGroup, for a test that tells one group from another by its position
 * rather than by a selector.
 */
export async function getLanguagesShownIn(groups: Locator): Promise<string[]> {
    return groups
        .locator(".bloom-editable[lang]")
        .evaluateAll((boxes) =>
            boxes
                .filter(
                    (box) =>
                        box.getAttribute("lang") !== "z" &&
                        getComputedStyle(box).display !== "none",
                )
                .map((box) => box.getAttribute("lang") ?? ""),
        );
}

/**
 * Wait until the translation groups that `groupSelector` picks show exactly the boxes of these
 * languages, in any order. Fails with `message` when they do not within 30 seconds.
 */
export async function expectLanguagesShownInGroup(
    page: Page,
    groupSelector: string,
    languages: string[],
    message: string,
): Promise<void> {
    await expect
        .poll(
            async () =>
                (await getLanguagesShownInGroup(page, groupSelector)).sort(),
            { timeout: slowed(30000), message },
        )
        .toEqual([...languages].sort());
}

/**
 * The font one language's box of one translation group is shown in: the first family of its computed
 * font-family, without quotes, e.g. "Andika". This is how a test checks that a font chosen in the
 * Format dialog reached the text.
 */
export async function getFontFamilyInGroup(
    page: Page,
    groupSelector: string,
    languageTag: string,
): Promise<string> {
    const box = editablePageFrame(page)
        .locator(`${groupSelector} .bloom-editable[lang="${languageTag}"]`)
        .first();
    await box.waitFor({ state: "visible", timeout: slowed(30000) });
    const family = await box.evaluate(
        (element) => getComputedStyle(element).fontFamily,
    );
    return family
        .split(",")[0]
        .trim()
        .replace(/^["']|["']$/g, "");
}

/** One front or back matter page, as the Edit tab showed it. */
export interface IShownXmatterPage {
    /** The page list's caption for the page, e.g. "Front Cover". */
    caption: string;
    /**
     * Which front or back matter page this is, as the pack names it in data-xmatter-page:
     * "frontCover", "titlePage", "credits", "insideFrontCover", "insideBackCover",
     * "outsideBackCover", or a pack's own name such as "spConfigurationPage".
     */
    xmatterPage: string | null;
    /** The file names of the stylesheets the page was shown with, e.g. "Traditional-XMatter.css". */
    stylesheets: string[];
}

/**
 * Show every front and back matter page of the selected book in the Edit tab, in order, the way a
 * person flips through them, and report what was shown on each: which xmatter page it is and which
 * stylesheets Bloom gave it. The Edit tab must be showing.
 *
 * This is how a test checks which front/back matter pack a book has: the pack decides which pages
 * exist and in what order, and it puts its own <Pack>-XMatter.css on every page.
 */
export async function visitXmatterPages(
    page: Page,
): Promise<IShownXmatterPage[]> {
    const xmatterPages = (await getPages(page)).filter((p) => !p.isContentPage);
    if (xmatterPages.length === 0)
        throw new Error(
            "The selected book has no front or back matter pages at all.",
        );
    const shown: IShownXmatterPage[] = [];
    for (const xmatterPage of xmatterPages) {
        await goToPage(page, xmatterPage.id);
        const frame = editablePageFrame(page);
        const kind = await frame
            .locator(`.bloom-page[id="${xmatterPage.id}"]`)
            .getAttribute("data-xmatter-page");
        const hrefs = await frame
            .locator('link[rel="stylesheet"]')
            .evaluateAll((links) =>
                links.map((link) => link.getAttribute("href") ?? ""),
            );
        shown.push({
            caption: xmatterPage.caption,
            xmatterPage: kind,
            // Bloom serves a stylesheet by a path with a cache-busting query; keep the file name.
            stylesheets: hrefs.map((href) =>
                decodeURIComponent(href.split("?")[0].split("/").pop() ?? ""),
            ),
        });
    }
    return shown;
}

/**
 * Restart Bloom with the book in `bookFolder` made to look as if an older Bloom had saved it (it
 * records no pageLayoutUpdateLevel), show it in the Edit tab, and return the new shell page. The
 * Edit tab's One Page view leaves the page layout update of such a book for the All Pages view or
 * a Publish tool, so the book still needs the update when this returns; this checks that.
 *
 * Bloom reopens the book that was being edited when it quit, so this goes to the Collections tab
 * first.
 */
export async function reopenBookAsIfAnOlderBloomSavedIt(
    page: Page,
    bloomApp: IBloomApp,
    bookFolder: string,
): Promise<Page> {
    await switchTab(page, "collection");
    const newPage = await bloomApp.restart(() => makeBookLookOlder(bookFolder));
    await editBook(newPage, bookFolder);
    await waitForEditTabSettled(newPage);
    expect(
        readPageLayoutUpdateLevel(bookFolder),
        "test setup: the Edit tab's One Page view should have left the book needing the page layout update",
    ).toBe("missing");
    return newPage;
}

/**
 * Show a book in the Edit tab, the way a person does by selecting it in the collection and going
 * back to Edit, and wait until its page is ready to edit. Leaving the book that was being edited
 * this way is also what makes Bloom save it, so this is how a test leaves one book for another and
 * comes back to see what the first one remembered.
 *
 * `editTabTimeoutMs` is how long the switch to the Edit tab may take. Selecting a book makes the
 * Collections tab draw a preview of every page of it, and Bloom's window takes no click until that
 * is drawn, so a book of a hundred pages of pictures needs far longer than the default.
 */
export async function editBook(
    page: Page,
    bookFolder: string,
    editTabTimeoutMs?: number,
): Promise<void> {
    await switchTab(page, "collection");
    await selectBook(page, bookFolder);
    await switchTab(page, "edit", editTabTimeoutMs);
    await waitForEditablePage(page);
}

/**
 * Give the selected book a new title in `language`, the way a person does: in the Edit tab, type it
 * over the cover's title, then leave the cover, which saves the book and renames its folder after
 * the new title. Returns the book's folder under its new name. Ends in the Edit tab, on the page
 * after the cover.
 */
export async function retitleBook(
    page: Page,
    language: string,
    title: string,
): Promise<string> {
    await switchTab(page, "edit");
    await waitForEditTabSettled(page);
    const pages = await getPages(page);
    await goToPage(page, pages[0].id);
    await typeInGroup(page, ".bookTitle", language, title);
    await goToPage(page, pages[1].id);
    return findBookFolder(page, title);
}
