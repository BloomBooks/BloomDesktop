// "Download for Editing" on Bloom Library opens the book in a new Bloom, in a collection made for it
// that keeps the original collection's settings. Automates the manual test "Download for Editing New
// Instance" (Test Case ID 109).
//
// The test uploads a book to dev.bloomlibrary.org for real, from a collection with the Test
// subscription (kEnterpriseSubscriptionCode) and a default bookshelf. Then, while that Bloom stays
// open, it starts a second Bloom on the bloom:// book order that the website's "Download for
// Editing" button hands to Windows (orderFile, title, forEdit=true and database-id, as BloomLinkArgs
// reads them). The website's button itself, and the trip through the system browser, are not part of
// the test: Bloom Library's own tests cover the button.
//
// The download makes its collection in Documents\Bloom, as it does for a person, so the test
// deletes that collection when it is done. The first Bloom runs with --automation, which takes no
// single-instance token, so the second Bloom finds the token taken by the test itself, as it would
// find it taken by a person's open Bloom (launchBloomOnBookOrder).
//
// Like upload-keeps-branding.spec.ts, the test signs in to the sandbox for real as the shared test
// account, gives its book a title with a prefix of its own and a part unique to the run, and
// deletes only its own books. The account's password comes from
// BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD: without it the test skips locally and fails on CI.

import * as fs from "node:fs";
import * as Path from "node:path";
import {
    connectOverCdpWithRetry,
    expect,
    findShellPage,
    test,
} from "../fixtures/bloomTest";
import {
    launchBloomOnBookOrder,
    type ILaunchedDownloadingBloom,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { applyRequestedViewport } from "../fixtures/viewport";
import type { Browser, Page } from "@playwright/test";
import { apiGetJson } from "../helpers/api";
import { makeBookFromTemplate, typeInGroup } from "../helpers/bookMaking";
import {
    readSelectedBookMenu,
    scrollToBookTile,
    selectBook,
    listEditableBooks,
    waitForCollectionReady,
    type ICollectionInfo,
} from "../helpers/collection";
import {
    kEnterpriseSubscriptionCode,
    kTestBookshelves,
} from "../helpers/collectionSettings";
import { setCopyrightHolder } from "../helpers/copyrightAndLicense";
import {
    acceptAllAgreements,
    clickToFixMissingItem,
    openPublishToWeb,
    uploadBookForReal,
} from "../helpers/libraryPublish";
import {
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import {
    deleteBooksUploadedBy,
    findBooksUploadedBy,
    folderNameOfUploadedBook,
    getLatestUploadBaseUrl,
    type IBloomLibraryLogin,
} from "../helpers/bloomLibraryServer";
import { deleteJoinedCollection } from "../helpers/joinTeamCollection";
import { newCollectionParentFolder } from "../helpers/newCollectionWizard";
import { switchTab } from "../helpers/workspace";

const BOOKSHELF = kTestBookshelves[0];

test.use({
    collectionSpec: {
        name: "download-for-editing",
        languages: ["en", "fr"],
        subscriptionCode: kEnterpriseSubscriptionCode,
        bookshelf: BOOKSHELF,
    },
});

// The book's title starts with a prefix that no other real-upload test's books start with, and
// ends with a part of this run's own. It is short because Bloom cuts the name of the collection it
// makes, "From Bloom Library - <book>", to 50 characters.
const TITLE_PREFIX = "Download Edit";
const BOOK_TITLE = `${TITLE_PREFIX} ${Date.now().toString(36)}`;
// A run deletes this test's books that are at least this old, which only a crashed run leaves.
const STALE_BOOK_MINUTES = 60;

// What the download names the collection it makes (BookDownload.DownloadBook).
const COLLECTION_NAME_START = "From Bloom Library - ";

let login: IBloomLibraryLogin | undefined;

/** What GET settings/subscription says about the open collection's subscription. */
interface ISubscriptionInfo {
    Tier: string;
    SubscriptionDescriptor: string;
    EditingBlorgBook: boolean;
}

/** The part of GET collection/settings that this test reads. */
interface ICollectionSettingsReply {
    values: {
        languages: {
            language1: { tag: string };
            language2: { tag: string };
            language3: { tag: string } | null;
        };
        frontBackMatter: { xmatter: string };
        bloomLibrary: { defaultBookshelf: string };
        advanced: { collectionName: string };
    };
    editingABlorgBook: boolean;
}

/** The settings of the collection open in the Bloom behind `page` that the download must keep. */
async function readSettingsToKeep(page: Page) {
    const subscription = await apiGetJson<ISubscriptionInfo>(
        page,
        "settings/subscription",
    );
    const { values } = await apiGetJson<ICollectionSettingsReply>(
        page,
        "collection/settings",
    );
    return {
        subscriptionTier: subscription.Tier,
        subscription: subscription.SubscriptionDescriptor,
        bookshelf: values.bloomLibrary.defaultBookshelf,
        languages: [
            values.languages.language1.tag,
            values.languages.language2.tag,
            values.languages.language3?.tag,
        ],
        xmatter: values.frontBackMatter.xmatter,
    };
}

/**
 * The bloom:// book order that Bloom Library's "Download for Editing" button opens for the upload
 * whose files are at `baseUrl` (BloomLinkArgs): the bucket and the S3 folder that holds the book
 * folder, the title, forEdit=true, and the id of the book's record.
 */
function downloadForEditingOrder(
    baseUrl: string,
    title: string,
    recordId: string,
): string {
    const match = /^https:\/\/s3\.amazonaws\.com\/([^/]+)\/(.+)$/.exec(baseUrl);
    if (!match)
        throw new Error(`The upload's baseUrl is not on S3: ${baseUrl}`);
    const [, bucket, encodedFolder] = match;
    const parts = decodeURIComponent(encodedFolder.replace(/\+/g, " "))
        .split("/")
        .filter(Boolean);
    // The folder above the book folder: <record id>/<upload time>/.
    const parent = parts.slice(0, -1).join("/") + "/";
    return (
        `bloom://localhost/order?orderFile=${bucket}/${encodeURIComponent(parent)}` +
        `&title=${encodeURIComponent(title)}&forEdit=true&database-id=${recordId}`
    );
}

test.describe("Download for Editing from dev.bloomlibrary.org", () => {
    test.afterAll(async () => {
        if (login) await deleteBooksUploadedBy(login, BOOK_TITLE);
    });

    test("opens the book in a new Bloom, in a collection made for it with the original's settings [Test Case ID 109]", async ({
        page,
        bloomApp,
    }) => {
        skipIfNoLibraryPassword();
        // A real upload with its thumbnail, a real download, and a second Bloom starting.
        test.setTimeout(slowed(900000));

        login = await signBloomIntoLibraryForReal(page);
        // Clear away what crashed earlier runs left, leaving any run going on now alone.
        await deleteBooksUploadedBy(login, TITLE_PREFIX, STALE_BOOK_MINUTES);

        // ---- A book uploaded from a branded collection ---------------------------------------------
        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
        // Leaving Edit for Publish saves the book, which names its folder after the title.
        await openPublishToWeb(page);
        await clickToFixMissingItem(page, "Copyright");
        await setCopyrightHolder(page, "Bloom Automated Test");
        await acceptAllAgreements(page);
        await uploadBookForReal(page);

        const original = await readSettingsToKeep(page);
        // The settings the download must keep are the ones this test gave the collection, so a
        // download that fell back to defaults could not match them by chance.
        expect(original.subscription).toBe("Test");
        expect(original.bookshelf).toBe(BOOKSHELF);

        const books = await findBooksUploadedBy(login, BOOK_TITLE);
        expect(
            books.length,
            `The sandbox should hold exactly one book titled "${BOOK_TITLE}".`,
        ).toBe(1);
        const uploaded = books[0];
        const baseUrl = await getLatestUploadBaseUrl(uploaded);
        const order = downloadForEditingOrder(
            baseUrl,
            BOOK_TITLE,
            uploaded.objectId,
        );

        // ---- Download for Editing, while the first Bloom stays open --------------------------------
        // The download makes its collection in Documents\Bloom, also when Bloom then fails to open
        // it, so the test deletes that folder whatever happens. Documents\Bloom holds a person's own
        // collections too, so the folder must not be there before the download: a folder already
        // there would be someone else's, which the download would leave alone by making a numbered
        // one beside it (BookStorage.GetUniqueFolderPath) and which the test must not delete.
        const collectionParent = newCollectionParentFolder();
        const collectionName = `${COLLECTION_NAME_START}${folderNameOfUploadedBook(baseUrl)}`;
        const collectionDir = Path.join(collectionParent, collectionName);
        expect(
            fs.existsSync(collectionDir),
            `${collectionDir} is already there, so the test would not know whether it may delete it.`,
        ).toBe(false);
        let downloading: ILaunchedDownloadingBloom | undefined;
        let browser: Browser | undefined;
        try {
            downloading = await launchBloomOnBookOrder(order, collectionParent);
            browser = await connectOverCdpWithRetry(downloading.cdpPort);
            const downloaded = await findShellPage(browser, downloading);
            await applyRequestedViewport(downloaded);

            // A new instance of Bloom opens, with the book in a collection named
            // "From Bloom Library - <book>".
            expect(
                downloading.bloomPid,
                "The download should open a Bloom of its own, not the one that uploaded the book.",
            ).not.toBe(bloomApp.bloomPid);
            await waitForCollectionReady(page);
            expect(Path.basename(downloading.collectionDir)).toBe(
                collectionName,
            );
            await waitForCollectionReady(downloaded);
            const downloadedBooks = await listEditableBooks(downloaded);
            expect(
                downloadedBooks.map((b) => b.id),
                "The new collection should hold just the downloaded book.",
            ).toEqual([uploaded.bookInstanceId]);

            // The book's thumbnail shows the badge of a book on Bloom Library.
            await switchTab(downloaded, "collection");
            const tile = await scrollToBookTile(
                downloaded,
                uploaded.bookInstanceId,
            );
            await expect(
                tile.locator('img[src*="/on-blorg-badges/"]'),
                "The downloaded book's tile should show the Bloom Library badge.",
            ).toBeVisible({ timeout: slowed(60000) });

            // The "Sources for new books" section is hidden, and the collection offers no way to
            // make a new book: no source collection to make one from, and no Duplicate Book.
            const settings = await apiGetJson<ICollectionSettingsReply>(
                downloaded,
                "collection/settings",
            );
            expect(
                settings.editingABlorgBook,
                "Bloom should know that this collection holds a book downloaded for editing.",
            ).toBe(true);
            expect(settings.values.advanced.collectionName).toBe(
                collectionName,
            );
            const collections = await apiGetJson<ICollectionInfo[]>(
                downloaded,
                "collections/list",
            );
            expect(
                collections.map((c) => c.name),
                "Bloom should list no source collection beside the downloaded book's.",
            ).toEqual([collectionName]);
            await expect(
                downloaded.getByText("Sources For New Books", { exact: true }),
            ).toHaveCount(0);
            await selectBook(downloaded, downloadedBooks[0].folderPath);
            const menu = await readSelectedBookMenu(downloaded, "right-click");
            expect(
                [...menu.entries, ...menu.more].map((entry) => entry.testId),
                "The downloaded book's menu should not offer to duplicate it.",
            ).not.toContain("CollectionTab.BookMenu.DuplicateBook");

            // The collection settings, including the subscription and the bookshelf, match those
            // of the collection the book was uploaded from.
            expect(await readSettingsToKeep(downloaded)).toEqual(original);
        } finally {
            await browser?.close().catch(() => {});
            await downloading?.stop();
            deleteJoinedCollection(collectionDir);
            if (downloading && downloading.collectionDir !== collectionDir)
                deleteJoinedCollection(downloading.collectionDir);
        }
    });
});
