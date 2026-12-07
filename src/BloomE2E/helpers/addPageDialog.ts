// Drive and read the Add Page dialog: the one the Add Page button in the Edit tab's page list opens.
//
// The dialog is a React dialog that Bloom mounts into whichever document the Edit tab is showing,
// so these helpers find it by looking through every frame rather than assuming one. What the dialog
// shows is a list of groups, one per template book, each a row of thumbnails; the thumbnails carry
// no visible label, so the label and the template book of each one are read out of its image URL,
// which is how the dialog itself identifies them (see getTemplatePageImageSource in
// PageChooserDialog.tsx).
//
// helpers/bookMaking.ts has addPage(), the API route to the same result; a test that only needs a
// page in its book uses that. These helpers are for tests whose subject is the dialog.

import { expect, type Locator, type Page } from "@playwright/test";
import * as Path from "node:path";
import {
    getPages,
    waitForEditablePage,
    waitForEditTabSettled,
} from "./bookMaking";
import { slowed } from "../fixtures/slowMode";

/** One thumbnail in the Add Page dialog. */
export interface IAddPageThumbnail {
    /** The template page's label, e.g. "Basic Text & Image". */
    label: string;
    /** The folder of the template book the page comes from, as an OS path. */
    templateBookFolder: string;
    /** True when the browser has the image and it has a size; false while loading or on error. */
    thumbnailLoaded: boolean;
    /**
     * The size of the image the browser has for the thumbnail, in the image's own pixels; 0 while
     * it has none. A test tells which image Bloom served (a template author's own thumbnail, one
     * Bloom generated, or the placeholder Bloom shows while it generates one) by comparing this
     * with the size of the file it expects.
     */
    naturalWidth: number;
    naturalHeight: number;
    /** The URL the thumbnail's image is loaded from, as the browser resolved it. */
    imageUrl: string;
}

/**
 * One group of thumbnails in the Add Page dialog: one template book. The dialog groups by title,
 * so two template books of the same title share one group, and `templateBookFolder` is then the
 * folder of the first of them.
 */
export interface IAddPageGroup {
    /**
     * The group heading as shown. It is the template book's title, localized where Bloom has a
     * translation: Basic Book is headed "Basic Pages" in English. Identify a group by its folder.
     */
    title: string;
    /** The folder of the template book, as an OS path; its last segment is e.g. "Basic Book". */
    templateBookFolder: string;
    pages: IAddPageThumbnail[];
}

/**
 * Click the real Add Page button in the Edit tab's page list, and wait until the dialog is showing
 * its template pages with every thumbnail loaded. A book must be showing in the Edit tab.
 */
export async function openAddPageDialog(page: Page): Promise<void> {
    await waitForEditablePage(page);
    const pageList = page.frame({ name: "pageList" });
    if (!pageList)
        throw new Error(
            "There is no 'pageList' frame, so the Edit tab is not showing its page list. " +
                `Frames: ${page
                    .frames()
                    .map((f) => f.name() || "(main)")
                    .join(", ")}.`,
        );
    const button = pageList.getByRole("button", { name: "Add Page" });
    await button.waitFor({ state: "visible", timeout: slowed(30000) });
    await button.click();
    await findAddPageDialog(page);
    await waitForAddPageThumbnails(page);
}

// PageChooserDialog shows one of two titles: "Add Page..." when it is adding a page, and
// "Choose Different Layout..." when it is changing the layout of the current page. Otherwise
// the dialog is the same, so the helpers here accept either title.
const kPageChooserDialogTitles = /(Add Page|Choose Different Layout)/;

/**
 * Find the open page chooser dialog in whichever frame Bloom mounted it, whether it was opened to
 * add a page or to choose a different layout. Throws, naming the frames it looked in, if no
 * dialog appears within the timeout.
 */
async function findAddPageDialog(
    page: Page,
    timeoutMs = slowed(30000),
): Promise<Locator> {
    let found: Locator | undefined;
    await expect
        .poll(
            async () => {
                for (const frame of page.frames()) {
                    const dialog = frame
                        .locator('[role="dialog"]')
                        .filter({ hasText: kPageChooserDialogTitles });
                    if ((await dialog.count().catch(() => 0)) > 0) {
                        found = dialog.first();
                        return true;
                    }
                }
                return false;
            },
            {
                timeout: timeoutMs,
                message:
                    "The page chooser dialog never appeared. Frames: " +
                    page
                        .frames()
                        .map((f) => f.name() || "(main)")
                        .join(", "),
            },
        )
        .toBe(true);
    return found!;
}

/** True while the page chooser dialog is open in any frame, under either of its titles. */
async function isAddPageDialogOpen(page: Page): Promise<boolean> {
    for (const frame of page.frames()) {
        const count = await frame
            .locator('[role="dialog"]')
            .filter({ hasText: kPageChooserDialogTitles })
            .count()
            .catch(() => 0);
        if (count > 0) return true;
    }
    return false;
}

/**
 * Wait until the dialog has at least one group of thumbnails and every thumbnail image has loaded.
 * Fails naming the images that never loaded, which is what a broken template page looks like from
 * the dialog's side.
 */
async function waitForAddPageThumbnails(
    page: Page,
    timeoutMs = slowed(60000),
): Promise<void> {
    await expect
        .poll(
            async () => {
                const groups = await getAddPageDialogGroups(page);
                if (groups.length === 0) return "no groups yet";
                const pending = groups
                    .flatMap((g) => g.pages)
                    .filter((p) => !p.thumbnailLoaded)
                    .map((p) => `${p.label} (${p.templateBookFolder})`);
                return pending.length === 0 ? "" : pending.join(", ");
            },
            {
                timeout: timeoutMs,
                message:
                    "The Add Page dialog never showed all of its thumbnails loaded.",
            },
        )
        .toBe("");
}

/**
 * Every group the Add Page dialog is showing, in order, with the thumbnails in each. Reads the
 * dialog's DOM: the heading of each group and the image URL of each thumbnail, which names the
 * template book folder and the page label.
 */
export async function getAddPageDialogGroups(
    page: Page,
): Promise<IAddPageGroup[]> {
    const dialog = await findAddPageDialog(page);
    const raw = await dialog.evaluate((dialogElement) => {
        const result: {
            title: string;
            pages: {
                src: string;
                loaded: boolean;
                naturalWidth: number;
                naturalHeight: number;
                imageUrl: string;
            }[];
        }[] = [];
        for (const group of Array.from(
            dialogElement.querySelectorAll(".templateBookGroup"),
        )) {
            // The heading is the group's previous sibling: a Typography h6 holding a Span.
            const heading = group.previousElementSibling;
            const title = heading?.textContent?.trim() ?? "";
            const pages = Array.from(group.querySelectorAll("img")).map(
                (img) => ({
                    src: img.getAttribute("src") ?? "",
                    loaded: img.complete && img.naturalWidth > 0,
                    naturalWidth: img.naturalWidth,
                    naturalHeight: img.naturalHeight,
                    imageUrl: img.src,
                }),
            );
            result.push({ title, pages });
        }
        return result;
    });
    return raw.map((group) => {
        const pages = group.pages.map((p) => ({
            ...parseThumbnailSource(p.src),
            thumbnailLoaded: p.loaded,
            naturalWidth: p.naturalWidth,
            naturalHeight: p.naturalHeight,
            imageUrl: p.imageUrl,
        }));
        if (pages.length === 0)
            throw new Error(
                `The Add Page dialog group "${group.title}" has no thumbnails.`,
            );
        return {
            title: group.title,
            templateBookFolder: pages[0].templateBookFolder,
            pages,
        };
    });
}

/**
 * The colours of the picture that one Add Page thumbnail shows, at each of `points` (fractions of
 * the picture's width and height), read from the image the browser decoded for that <img>: what
 * the dialog is drawing now, whichever file it came from. `imageUrl` is the thumbnail's
 * `imageUrl` from getAddPageDialogGroups. Returns undefined when no loaded thumbnail has that URL
 * any more: when Bloom finishes making a thumbnail, the dialog gives its <img> a new URL, and the
 * new image loads after that, so a caller that polls reads the thumbnails again and retries.
 */
export async function readAddPageThumbnailColors(
    page: Page,
    imageUrl: string,
    points: { x: number; y: number }[],
): Promise<{ r: number; g: number; b: number; a: number }[] | undefined> {
    const dialog = await findAddPageDialog(page);
    return dialog.evaluate(
        (dialogElement, { imageUrl, points }) => {
            const img = Array.from(
                dialogElement.querySelectorAll(".templateBookGroup img"),
            ).find((i) => (i as HTMLImageElement).src === imageUrl) as
                | HTMLImageElement
                | undefined;
            if (!img || !img.complete || img.naturalWidth === 0)
                return undefined;
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const context = canvas.getContext("2d")!;
            context.drawImage(img, 0, 0);
            return points.map((p) => {
                const x = Math.min(
                    canvas.width - 1,
                    Math.floor(p.x * canvas.width),
                );
                const y = Math.min(
                    canvas.height - 1,
                    Math.floor(p.y * canvas.height),
                );
                const [r, g, b, a] = context.getImageData(x, y, 1, 1).data;
                return { r, g, b, a };
            });
        },
        { imageUrl, points },
    );
}

/**
 * Read the template book folder and page label out of a thumbnail's image URL. The dialog builds
 * the URL as <api>pageTemplateThumbnail?path=<encoded folder>/template/<encoded label>[-landscape].svg...
 */
function parseThumbnailSource(src: string): {
    label: string;
    templateBookFolder: string;
} {
    const match = src.match(/path=(.*?)\/template\/(.*?)(-landscape)?\.svg/);
    if (!match)
        throw new Error(
            `An Add Page thumbnail has an image URL this helper cannot read: ${src}`,
        );
    return {
        templateBookFolder: Path.normalize(decodeURIComponent(match[1])),
        label: decodeURIComponent(match[2]),
    };
}

/**
 * Scroll the dialog's list of template pages to the bottom and back to the top, `times` times,
 * with real mouse wheel events over the list. Returns how far the list can scroll, in pixels: zero
 * means every group fit without scrolling, so there was nothing to scroll.
 */
export async function scrollAddPageDialog(
    page: Page,
    times = 1,
): Promise<number> {
    const dialog = await findAddPageDialog(page);
    const list = dialog.locator(".groupDisplay");
    await list.waitFor({ state: "visible", timeout: slowed(30000) });
    const maxScroll = await list.evaluate(
        (element) => element.scrollHeight - element.clientHeight,
    );
    if (maxScroll <= 0) return 0;

    const box = await list.boundingBox();
    if (!box)
        throw new Error(
            "The Add Page dialog's list of pages has no on-screen box to scroll.",
        );
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const scrollTop = () => list.evaluate((element) => element.scrollTop);
    for (let i = 0; i < times; i++) {
        await page.mouse.wheel(0, maxScroll + 200);
        await expect
            .poll(scrollTop, {
                timeout: slowed(15000),
                message: `Scrolling the Add Page dialog down (round ${i + 1}) never reached the bottom.`,
            })
            .toBeGreaterThanOrEqual(maxScroll - 1);
        await page.mouse.wheel(0, -(maxScroll + 200));
        await expect
            .poll(scrollTop, {
                timeout: slowed(15000),
                message: `Scrolling the Add Page dialog up (round ${i + 1}) never reached the top.`,
            })
            .toBe(0);
    }
    return maxScroll;
}

/** Close the Add Page dialog with its title-bar Close button, and wait until it is gone. */
export async function closeAddPageDialog(page: Page): Promise<void> {
    const dialog = await findAddPageDialog(page);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect
        .poll(() => isAddPageDialogOpen(page), {
            timeout: slowed(30000),
            message: "The Add Page dialog never closed.",
        })
        .toBe(false);
}

/**
 * In the open Add Page dialog, select the thumbnail with this label and click the dialog's own
 * Add Page button, then wait for the book to have one more page and for the Edit tab to show it.
 * Pass `templateBookFolderName`, e.g. "Basic Book", when more than one group offers a page with
 * the same label.
 */
export async function addPageFromDialog(
    page: Page,
    label: string,
    templateBookFolderName?: string,
): Promise<void> {
    const dialog = await selectPageInAddPageDialog(
        page,
        label,
        templateBookFolderName,
    );
    const before = (await getPages(page)).length;
    // Adding a page changes the page being edited, and such a request must not arrive while the
    // Edit tab is still loading one (see waitForEditTabSettled). The dialog can be open, with a
    // page selected, before the tab has settled on the page added just before.
    await waitForEditTabSettled(page);
    await dialog.getByRole("button", { name: "Add Page", exact: true }).click();
    await expect
        .poll(() => isAddPageDialogOpen(page), {
            timeout: slowed(30000),
            message: "The Add Page dialog did not close after Add Page.",
        })
        .toBe(false);
    await expect
        .poll(async () => (await getPages(page)).length, {
            timeout: slowed(60000),
            message: `Bloom never added the "${label}" page from the dialog.`,
        })
        .toBe(before + 1);
    await waitForEditablePage(page);
}

/**
 * In the dialog opened by the page menu's "Choose Different Layout", select this layout and
 * click "Use This Layout", then wait for the page to be shown again. The book keeps the same
 * number of pages. Bloom imports the template page and moves the existing text into it
 * (HtmlDom.MigrateEditableData), so a test uses this to check what happens to content the person
 * had already put on the page.
 */
export async function chooseDifferentLayout(
    page: Page,
    label: string,
    templateBookFolderName?: string,
): Promise<void> {
    const dialog = await selectPageInAddPageDialog(
        page,
        label,
        templateBookFolderName,
    );
    await pressUseThisLayout(page, dialog);
}

/**
 * The Choose Different Layout dialog's "Use This Layout" button. It is disabled while the selected
 * layout would lose content and "Continue anyway" is not ticked.
 */
export function useThisLayoutButton(dialog: Locator): Locator {
    return dialog.getByRole("button", { name: "Use This Layout", exact: true });
}

/**
 * Click "Use This Layout" in the Choose Different Layout dialog (`dialog`, as
 * selectPageInAddPageDialog returns it), then wait for the dialog to close and the page to be shown
 * again. For a test that sets the dialog's checkboxes first; chooseDifferentLayout does it all.
 */
export async function pressUseThisLayout(
    page: Page,
    dialog: Locator,
): Promise<void> {
    await useThisLayoutButton(dialog).click();
    await expect
        .poll(() => isAddPageDialogOpen(page), {
            timeout: slowed(30000),
            message: "The dialog did not close after Use This Layout.",
        })
        .toBe(false);
    await waitForEditablePage(page);
}

/**
 * In the open Add Page dialog, select the thumbnail with this label and wait until the dialog's
 * right-hand pane is showing it. Returns the dialog, so a caller can go on to read what the pane
 * offers for the selected page. Adds nothing to the book.
 *
 * This is separate from addPageFromDialog because a page whose feature the collection's
 * subscription tier does not include can be selected but not added: the pane replaces the Add
 * Page button with a notice saying what subscription it needs.
 *
 * addPageFromDialog and chooseDifferentLayout also use this, then click the button that
 * confirms the choice.
 */
export async function selectPageInAddPageDialog(
    page: Page,
    label: string,
    templateBookFolderName?: string,
): Promise<Locator> {
    const dialog = await findAddPageDialog(page);
    // The groups are read from thumbnails that arrive over a websocket. If we read them too
    // early we get none, and the error below would then report an empty list of layouts when the
    // dialog had simply not finished loading. openAddPageDialog already waits for the
    // thumbnails; this wait is for a caller that opened the dialog another way, such as the page
    // menu's Choose Different Layout. Waiting a second time does no harm.
    await waitForAddPageThumbnails(page);
    const groups = await getAddPageDialogGroups(page);
    const group = groups.find(
        (g) =>
            (!templateBookFolderName ||
                Path.basename(g.templateBookFolder) ===
                    templateBookFolderName) &&
            g.pages.some((p) => p.label === label),
    );
    if (!group)
        throw new Error(
            `The Add Page dialog offers no page called "${label}"` +
                (templateBookFolderName
                    ? ` from "${templateBookFolderName}"`
                    : "") +
                `. It offers: ` +
                groups
                    .map(
                        (g) =>
                            `${g.title} (${Path.basename(g.templateBookFolder)}): ` +
                            g.pages.map((p) => p.label).join(", "),
                    )
                    .join("; ") +
                ".",
        );
    const groupIndex = groups.indexOf(group);
    const pageIndex = group.pages.findIndex((p) => p.label === label);
    // Each thumbnail is an img inside a frame div; a transparent overlay div, its previous sibling,
    // takes the click.
    const thumbnail = dialog
        .locator(".templateBookGroup")
        .nth(groupIndex)
        .locator("img")
        .nth(pageIndex);
    const overlay = thumbnail.locator("xpath=../preceding-sibling::div[1]");
    await overlay.click();
    // The right-hand pane shows the selected page's label as its caption.
    await expect(
        dialog.getByText(label, { exact: true }),
        `Selecting "${label}" never showed it in the dialog's preview pane.`,
    ).toBeVisible({ timeout: slowed(15000) });

    return dialog;
}

/**
 * The words of the notice the Add Page dialog shows in place of its Add Page button for a page
 * whose feature the collection's subscription tier does not include. Select such a page first.
 */
export async function getAddPageSubscriptionNoticeText(
    page: Page,
): Promise<string> {
    const dialog = await findAddPageDialog(page);
    const notice = dialog.locator(".messageSettingsDialogWrapper");
    await expect(
        notice,
        "The Add Page dialog is not showing a subscription notice for the selected page.",
    ).toBeVisible({ timeout: slowed(15000) });
    return (await notice.innerText()).trim();
}

/**
 * Click the "Bloom Subscription Settings" button on the notice the Add Page dialog shows for a page
 * whose feature the collection's tier does not include, the way a person does. Select such a page
 * first. The button opens the Collection Settings dialog on its Subscription page; this returns
 * once it has been clicked, and the caller asks what opened (getShowingCollectionSettingsPage).
 *
 * The button is found by its class, requiresSubscriptionButton, rather than its words, which are
 * localized (RequiresSubscriptionNotice in react_components/requiresSubscription.tsx).
 */
export async function clickAddPageSubscriptionSettings(
    page: Page,
): Promise<void> {
    const dialog = await findAddPageDialog(page);
    const button = dialog.locator(".requiresSubscriptionButton");
    await expect(
        button,
        "The Add Page dialog's subscription notice has no Bloom Subscription Settings button.",
    ).toBeVisible({ timeout: slowed(15000) });
    await button.click();
}

/** What the Add Page dialog offers for the page that is selected. */
export interface IAddPageOffer {
    /** True when the dialog is offering its Add Page button, so the page can be added. */
    addButtonOffered: boolean;
    /**
     * True when the pane is showing the notice that names the subscription the selected page's
     * feature needs. That notice takes the place of the Add Page button.
     */
    requiresSubscriptionNotice: boolean;
}

/**
 * What the dialog is offering for the page that is selected: the Add Page button, or the notice
 * that says what subscription the page's feature needs. Select a page first.
 *
 * The notice is found by the class its own markup carries rather than by its words, which are
 * localized (RequiresSubscriptionNotice in react_components/requiresSubscription.tsx).
 */
export async function getAddPageOffer(page: Page): Promise<IAddPageOffer> {
    const dialog = await findAddPageDialog(page);
    return {
        addButtonOffered:
            (await dialog
                .getByRole("button", { name: "Add Page", exact: true })
                .count()) > 0,
        requiresSubscriptionNotice:
            (await dialog.locator(".messageSettingsDialogWrapper").count()) > 0,
    };
}

/**
 * Select the page labelled `label` in the open Add Page dialog, and expect the dialog to withhold
 * it: no Add Page button, and in its place the notice naming `tier`, the subscription the page's
 * feature needs. The dialog asks Bloom for the page's feature status when the page is selected,
 * and offers Add Page with an empty notice until the answer comes, so both checks wait for it.
 */
export async function expectAddPageWithheldBySubscription(
    page: Page,
    label: string,
    tier: string,
): Promise<void> {
    await selectPageInAddPageDialog(page, label);
    await expect
        .poll(() => getAddPageOffer(page), {
            message: `The Add Page dialog should show the subscription notice in place of its Add Page button for "${label}"`,
            timeout: slowed(15000),
        })
        .toEqual({ addButtonOffered: false, requiresSubscriptionNotice: true });
    await expect
        .poll(() => getAddPageSubscriptionNoticeText(page), {
            message: `The notice for "${label}" should name the subscription its feature needs`,
            timeout: slowed(15000),
        })
        .toContain(tier);
}
