// A book on Bloom Library carries a badge on its thumbnail in the Collections tab, which follows
// what Bloom Library says of the book when Bloom loads the collection: a Draft badge for a book
// uploaded as a draft, a cloud for one that is public, and none once the book is deleted there.
// Hovering over the badge shows a link to the book on Bloom Library, and clicking the link opens
// the book's page in the browser. Automates the manual test "Publish Icons on Book Thumbnails"
// (Test Case ID 812).
//
// The test uploads a book to dev.bloomlibrary.org for real, with "Do not show this book to the
// public yet" ticked, waits for the sandbox's harvester to finish with it (until then the badge is
// the harvester's, which takes the place of the Draft badge), restarts Bloom and reads the badge.
// Then it unticks the box, uploads the book again, waits for the harvester again, restarts Bloom
// and reads the badge. Last, it deletes the book from the sandbox the way the website's Delete
// button does (deleteBookFromDevServer), restarts Bloom and checks that the badge is gone.
//
// A book that is not on Bloom Library has no badge from the moment the tab is drawn, and Bloom
// asks Bloom Library about the collection's books in the background after it starts, so "no
// badge" means something only once that answer has come. So before deleting the book, the test
// uploads a second book, which stays on Bloom Library. Bloom asks about all the books of the
// collection at once and sends the Collections tab one answer for them all
// (BookCollection.FetchBloomLibraryStatus), so once the second book's badge shows, the answer has
// come, and the deleted book's thumbnail shows what Bloom Library said of it.
//
// The browser is outside what a test can read, so "opens the book in a browser" is checked by the
// address that Bloom hands to the system browser (helpers/externalLinks.ts): the book's page on
// dev.bloomlibrary.org, by the id of its record there.
//
// Like the other real-upload tests, it signs in to the sandbox as the shared test account, so its
// books' titles have a prefix of their own, and it deletes only books with that prefix (see
// findBooksUploadedBy). Each run's titles are unique, and a run clears away only this test's books
// that are an hour old, so that two runs at once leave each other's books alone. The account's
// password comes from BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without it the test skips locally and
// fails on CI.

import type { Locator, Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import { makeBasicBookWithText } from "../helpers/bookMaking";
import {
    readBookId,
    scrollToBookTile,
    waitForCollectionReady,
} from "../helpers/collection";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import { getAddressesStartedOutsideBloom } from "../helpers/externalLinks";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    setMarkAsDraft,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    deleteBookFromDevServer,
    deleteBooksUploadedBy,
    findBooksUploadedBy,
    type IBloomLibraryLogin,
    type IBookOnServer,
} from "../helpers/bloomLibraryServer";
import { hoverForTooltip } from "../helpers/publish";

test.use({
    collectionSpec: {
        name: "upload-draft-badge-on-thumbnail",
        languages: ["en"],
    },
});

// The books' titles start with a prefix that no other real-upload test's books start with, then
// a part of this run's own. Neither title starts with the other, so a lookup by one finds only
// that book.
const TITLE_PREFIX = "Draft Badge";
const RUN_PREFIX = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
const BOOK_TITLE = `${RUN_PREFIX} Book`;
const SECOND_BOOK_TITLE = `${RUN_PREFIX} Second`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;
// How long the sandbox's harvester may take to finish with an upload.
const HARVEST_TIMEOUT_MS = slowed(900000);

let login: IBloomLibraryLogin | undefined;

/** The picture that each badge shows, by the name of its file (BookOnBlorgBadge.tsx). */
type Badge =
    | "on-blorg-normal"
    | "on-blorg-harvesting"
    | "on-blorg-draft"
    | "on-blorg-problem";

/**
 * Wait until the harvester has finished with the latest upload of the book titled `BOOK_TITLE`,
 * and return the book's record then. `previousHarvestStartedAt` is when the harvest of the upload
 * before it started, so that the record left "Done" by that one does not count; undefined for the
 * first upload.
 */
async function waitForHarvest(
    previousHarvestStartedAt: string | undefined,
): Promise<IBookOnServer> {
    let record: IBookOnServer | undefined;
    let state = "no record yet";
    // A lookup that throws ends the poll at once, and its own error, with the sandbox's answer, is
    // what the test reports.
    let lookupFailed = false;
    try {
        await expect
            .poll(
                async () => {
                    let books: IBookOnServer[];
                    try {
                        books = await findBooksUploadedBy(login!, BOOK_TITLE);
                    } catch (error) {
                        lookupFailed = true;
                        throw error;
                    }
                    if (books.length !== 1) {
                        state = `${books.length} records titled "${BOOK_TITLE}"`;
                        return false;
                    }
                    record = books[0];
                    state = `harvestState ${record.harvestState}, harvestStartedAt ${record.harvestStartedAt}`;
                    return (
                        record.harvestState === "Done" &&
                        record.harvestStartedAt !== undefined &&
                        record.harvestStartedAt !== previousHarvestStartedAt
                    );
                },
                { timeout: HARVEST_TIMEOUT_MS, intervals: [10000] },
            )
            .toBe(true);
    } catch (error) {
        if (lookupFailed) throw error;
        // The poll timed out. A message given to the poll itself would be fixed before the first
        // poll; this one says what the last poll saw.
        throw new Error(
            `The sandbox's harvester never finished with the upload of "${BOOK_TITLE}"; has it stopped? Last seen: ${state}`,
        );
    }
    return record!;
}

/**
 * Upload the book that is selected, from Publish: Web, as a person does who has not uploaded it
 * before: give it a copyright holder, tick the agreements, and mark it as a draft or not, as
 * `draft` says.
 */
async function uploadNewBook(page: Page, draft: boolean): Promise<void> {
    // Leaving Edit for Publish saves the book.
    await openPublishToWeb(page);
    await clickToFixMissingItem(page, "Copyright");
    await setCopyrightHolder(page, "Bloom Automated Test");
    await acceptAllAgreements(page);
    await setMarkAsDraft(page, draft);
    await uploadBookForReal(page);
}

/** Quit Bloom, start it again, and wait for its Collections tab. Returns the new shell page. */
async function restartBloom(bloomApp: IBloomApp): Promise<Page> {
    const page = await bloomApp.restart();
    await waitForCollectionReady(page);
    return page;
}

/** The badge img on the thumbnail of book `bookId`. The Collections tab must be showing. */
async function badgeOf(page: Page, bookId: string): Promise<Locator> {
    const tile = await scrollToBookTile(page, bookId);
    return tile.locator(".thumbnail-wrapper img[src*='/on-blorg-badges/']");
}

/** The badge on the thumbnail of book `bookId`, by its picture, or "none" when it has none. */
async function readBadge(page: Page, bookId: string): Promise<Badge | "none"> {
    const badge = await badgeOf(page, bookId);
    if ((await badge.count()) === 0) return "none";
    const src = (await badge.getAttribute("src")) ?? "";
    const match = /\/on-blorg-badges\/([^/]+)\.svg$/.exec(src);
    if (!match) throw new Error(`a badge with an unexpected picture: ${src}`);
    return match[1] as Badge;
}

/** Wait until the thumbnail of book `bookId` carries `expected`. */
async function expectBadge(
    page: Page,
    bookId: string,
    expected: Badge,
    when: string,
): Promise<void> {
    await expect
        .poll(() => readBadge(page, bookId), {
            timeout: slowed(60000),
            message: `${when}, the badge on the book's thumbnail`,
        })
        .toBe(expected);
}

/**
 * Hover over the badge of book `bookId` and return the tooltip's "View on BloomLibrary.org" link,
 * after checking that the tooltip names the book's state as `stateKey` and `stateEnglish` give it.
 */
async function hoverOverBadge(
    page: Page,
    bookId: string,
    stateKey: string,
    stateEnglish: string,
    when: string,
): Promise<Locator> {
    const tooltip = await hoverForTooltip(page, await badgeOf(page, bookId));
    const state = await getUiString(page, stateKey, stateEnglish);
    await expect(
        tooltip,
        `${when}, the badge's tooltip should name the book's state`,
    ).toContainText(state, { ignoreCase: true });
    const link = tooltip.getByText(
        await getUiString(
            page,
            "CollectionTab.OnBlorgBadge.ViewOnBlorg",
            "View on BloomLibrary.org",
        ),
        { exact: true },
    );
    await expect(
        link,
        `${when}, hovering over the badge should show the link to the book online`,
    ).toBeVisible();
    return link;
}

/**
 * Click the badge tooltip's link and check that Bloom hands the book's page on dev.bloomlibrary.org
 * to the system browser.
 */
async function expectLinkOpensBook(
    bloomApp: IBloomApp,
    link: Locator,
    record: IBookOnServer,
    when: string,
): Promise<void> {
    const startedBefore = getAddressesStartedOutsideBloom(bloomApp).length;
    await link.click();
    const bookPage = `https://dev.bloomlibrary.org/book/${record.objectId}`;
    await expect
        .poll(
            () =>
                getAddressesStartedOutsideBloom(bloomApp).slice(startedBefore),
            {
                timeout: slowed(30000),
                message: `${when}, clicking the badge's link should open ${bookPage} in the browser`,
            },
        )
        .toEqual([bookPage]);
}

test.describe("the badge on an uploaded book's thumbnail", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, RUN_PREFIX);
    });

    test("is Draft for a draft, a cloud once public, and gone once deleted from Bloom Library [Test Case ID 812]", async ({
        bloomApp,
        step,
    }) => {
        skipIfNoLibraryPassword();
        // Three real uploads, two with a harvest to wait for, and three restarts of Bloom.
        test.setTimeout(2 * HARVEST_TIMEOUT_MS + slowed(900000));

        let page = bloomApp.page;
        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        let bookId = "";
        let firstHarvest: IBookOnServer | undefined;
        await step(
            "Publish the book to dev.bloomlibrary.org as a draft",
            async () => {
                bookId = readBookId(
                    await makeBasicBookWithText(page, BOOK_TITLE),
                );
                await uploadNewBook(page, true);
                firstHarvest = await waitForHarvest(undefined);
                expect(
                    firstHarvest.draft,
                    "Bloom Library should have the book as a draft",
                ).toBe(true);
            },
        );

        await step(
            "After a restart, the thumbnail has the Draft badge, whose link opens the book online",
            async () => {
                const when = "With the book on Bloom Library as a draft";
                page = await restartBloom(bloomApp);
                // Verify: the book's thumbnail is marked with a Draft icon.
                await expectBadge(page, bookId, "on-blorg-draft", when);
                // Verify: hovering over the icon displays the link to the book online.
                const link = await hoverOverBadge(
                    page,
                    bookId,
                    "CollectionTab.OnBlorgBadge.MarkedAsDraft",
                    "Marked As Draft",
                    when,
                );
                // Verify: clicking the link opens the book in a browser.
                await expectLinkOpensBook(bloomApp, link, firstHarvest!, when);
            },
        );

        let secondHarvest: IBookOnServer | undefined;
        await step(
            "Turn off the book's draft status and upload it again",
            async () => {
                await openPublishToWeb(page);
                await acceptAllAgreements(page);
                await setMarkAsDraft(page, false);
                await uploadBookForReal(page);
                secondHarvest = await waitForHarvest(
                    firstHarvest!.harvestStartedAt,
                );
                expect(
                    secondHarvest.objectId,
                    "Uploading the book again should update its record on Bloom Library, not make a new one",
                ).toBe(firstHarvest!.objectId);
                expect(
                    secondHarvest.draft,
                    "Bloom Library should no longer have the book as a draft",
                ).toBe(false);
            },
        );

        await step(
            "After a restart, the thumbnail has the cloud badge, whose link opens the book online",
            async () => {
                const when = "With the book public on Bloom Library";
                page = await restartBloom(bloomApp);
                // Verify: the book's thumbnail now shows a Cloud icon.
                await expectBadge(page, bookId, "on-blorg-normal", when);
                // Verify: hovering over the icon displays the link to the book online.
                const link = await hoverOverBadge(
                    page,
                    bookId,
                    "CollectionTab.OnBlorgBadge.Published",
                    "Published",
                    when,
                );
                await expectLinkOpensBook(bloomApp, link, secondHarvest!, when);
            },
        );

        await step(
            "Delete the book from dev.bloomlibrary.org; after a restart, the thumbnail has no badge",
            async () => {
                // The second book stays on Bloom Library, so that its badge shows when Bloom has
                // Bloom Library's answer about the collection's books.
                const secondBookId = readBookId(
                    await makeBasicBookWithText(page, SECOND_BOOK_TITLE),
                );
                await uploadNewBook(page, false);
                await deleteBookFromDevServer(secondHarvest!, login!);

                const when = "With the book deleted from Bloom Library";
                page = await restartBloom(bloomApp);
                await expect
                    .poll(() => readBadge(page, secondBookId), {
                        timeout: slowed(60000),
                        message:
                            "The book that is still on Bloom Library never got a badge, so Bloom never had Bloom Library's answer",
                    })
                    .not.toBe("none");
                // Verify: no icons are displayed over the book's thumbnail.
                expect(
                    await readBadge(page, bookId),
                    `${when}, the book's thumbnail should have no badge`,
                ).toBe("none");
            },
        );
    });
});
