// Each book on the Collections tab that is on Bloom Library carries a badge on its thumbnail for
// the state that it is in there: harvested, waiting for the harvester, a draft, or taken out of
// circulation (BookOnBlorgBadge.tsx). A book that is not on Bloom Library has no badge. Bloom
// finds the states out when it loads the collection, so a change on Bloom Library shows on the
// badges only once the collection is loaded again (Test Case ID 106).
//
// The test does not upload books, nor wait for a harvester. Instead, it answers in Bloom's place
// what Bloom tells the Collections tab about the books on Bloom Library: the reply to
// collections/bloomLibraryBadges, which the tab asks for when it shows the collection, and the
// bookCollection/bloomLibraryBadges message, which Bloom sends when it has asked Bloom Library.
// Playwright's routes belong to one connection to the page, and a change of collection or a
// restart of Bloom makes the fixture connect again, so the test loads the Collections tab again
// by reloading Bloom's page instead. That makes the tab ask for the states again, and Bloom ask
// Bloom Library again (the "reload" parameter of collections/books in CollectionApi.cs).
//
// So the test checks which badge the tab shows for each state, and that the tab, loaded again,
// shows the states as they are then. It does not check how Bloom turns Bloom Library's records
// into those states (BloomLibraryStatusTests.cs covers that), nor a moderator's removal of a real
// book from circulation.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { makeBasicBookWithText } from "../helpers/bookMaking";
import {
    readBookId,
    scrollToBookTile,
    waitForCollectionReady,
} from "../helpers/collection";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "book-thumbnail-status-badges", languages: ["en"] },
});

/** What Bloom tells the Collections tab about a book on Bloom Library (IBloomLibraryBadgeInfo). */
interface IBadgeInfo {
    draft: boolean;
    inCirculation: boolean;
    harvestState: string;
}

const kHarvested: IBadgeInfo = {
    draft: false,
    inCirculation: true,
    harvestState: "done",
};
const kWaitingForHarvester: IBadgeInfo = {
    draft: false,
    inCirculation: true,
    harvestState: "inprogress",
};
const kDraft: IBadgeInfo = {
    draft: true,
    inCirculation: true,
    harvestState: "done",
};
const kRemovedFromCirculation: IBadgeInfo = {
    draft: false,
    inCirculation: false,
    harvestState: "done",
};

/** The picture that each badge shows, by the name of its file. */
type Badge =
    | "on-blorg-normal"
    | "on-blorg-harvesting"
    | "on-blorg-draft"
    | "on-blorg-problem";

/**
 * The badge on the thumbnail of book `bookId`, by its picture, or "none" when the thumbnail has
 * none. The Collections tab must be showing.
 */
async function readBadge(page: Page, bookId: string): Promise<Badge | "none"> {
    const tile = await scrollToBookTile(page, bookId);
    const badges = tile.locator(
        ".thumbnail-wrapper img[src*='/on-blorg-badges/']",
    );
    if ((await badges.count()) === 0) return "none";
    const src = (await badges.getAttribute("src")) ?? "";
    const match = /\/on-blorg-badges\/([^/]+)\.svg$/.exec(src);
    if (!match) throw new Error(`a badge with an unexpected picture: ${src}`);
    return match[1] as Badge;
}

/**
 * Load the Collections tab again, as a restart of Bloom or a change of collection does, and wait
 * until Bloom has the collection ready.
 */
async function loadCollectionsTabAgain(page: Page): Promise<void> {
    await page.reload();
    await waitForCollectionReady(page);
}

/** Wait until the thumbnail of each book, by title, carries the badge that `expected` gives. */
async function expectBadges(
    page: Page,
    ids: Record<string, string>,
    expected: Record<string, Badge | "none">,
): Promise<void> {
    for (const [title, badge] of Object.entries(expected)) {
        await expect
            .poll(() => readBadge(page, ids[title]), {
                timeout: slowed(30000),
                message: `the badge on the book "${title}"`,
            })
            .toBe(badge);
    }
}

test("each book's thumbnail carries the badge of its Bloom Library state, and the tab loaded again shows the new state [Test Case ID 106]", async ({
    bloomApp,
    step,
}) => {
    // Five books made, and the Collections tab loaded twice more.
    test.setTimeout(slowed(5 * 60 * 1000));

    const ids: Record<string, string> = {};
    await step("Make five books", async () => {
        for (const title of [
            "Harvested",
            "Waiting",
            "Draft",
            "Removed",
            "Not Uploaded",
        ]) {
            ids[title] = readBookId(
                await makeBasicBookWithText(bloomApp.page, title),
            );
        }
        expect(
            new Set(Object.values(ids)).size,
            "each book should have an id of its own",
        ).toBe(5);
        await switchTab(bloomApp.page, "collection");
    });
    const page = bloomApp.page;

    // What Bloom Library says of each book, by book id, as the test answers it in Bloom's place.
    // A book that is not here is not on Bloom Library.
    const onBloomLibrary: Record<string, IBadgeInfo> = {};
    let answering = true;
    const badgesRequest = /\/bloom\/api\/collections\/bloomLibraryBadges(\?|$)/;
    await page.route(badgesRequest, async (route) => {
        if (!answering) return route.fallback();
        await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(onBloomLibrary),
        });
    });
    // Bloom also sends the states when it has asked Bloom Library itself. That message, too,
    // carries what the test says, so that Bloom's own answer for these new books (none of them
    // is on Bloom Library) does not take the badges away.
    await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:\d+/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((message) => server.send(message));
        server.onMessage((message) => {
            if (answering && typeof message === "string") {
                const event = JSON.parse(message);
                if (
                    event.clientContext === "bookCollection" &&
                    event.id === "bloomLibraryBadges"
                ) {
                    event.message = JSON.stringify(onBloomLibrary);
                    ws.send(JSON.stringify(event));
                    return;
                }
            }
            ws.send(message);
        });
    });

    try {
        await step(
            "Each book's thumbnail carries the badge of its state",
            async () => {
                onBloomLibrary[ids["Harvested"]] = kHarvested;
                onBloomLibrary[ids["Waiting"]] = kWaitingForHarvester;
                onBloomLibrary[ids["Draft"]] = kDraft;
                onBloomLibrary[ids["Removed"]] = kRemovedFromCirculation;
                await loadCollectionsTabAgain(page);
                await expectBadges(page, ids, {
                    Harvested: "on-blorg-normal",
                    Waiting: "on-blorg-harvesting",
                    Draft: "on-blorg-draft",
                    Removed: "on-blorg-problem",
                });
                // The other badges show, so the tab has the states: this book has none.
                expect(
                    await readBadge(page, ids["Not Uploaded"]),
                    "the book that is not on Bloom Library should have no badge",
                ).toBe("none");
            },
        );

        await step(
            "Once the waiting book is harvested and another is taken out of circulation, the tab loaded again shows their new badges",
            async () => {
                onBloomLibrary[ids["Waiting"]] = kHarvested;
                onBloomLibrary[ids["Harvested"]] = kRemovedFromCirculation;
                await loadCollectionsTabAgain(page);
                await expectBadges(page, ids, {
                    Waiting: "on-blorg-normal",
                    Harvested: "on-blorg-problem",
                    Draft: "on-blorg-draft",
                    Removed: "on-blorg-problem",
                });
                expect(
                    await readBadge(page, ids["Not Uploaded"]),
                    "the book that is not on Bloom Library should have no badge",
                ).toBe("none");
            },
        );
    } finally {
        // The Bloom of this worker may serve another test, which must hear Bloom itself. A
        // socket that the page opened through the route stays open, so from here on it passes
        // Bloom's messages on as they are.
        answering = false;
        await page.unroute(badgesRequest);
    }
});
