// The Other Collection dialog offers the collections that Bloom opened most recently, newest
// first, and lets the user open one of them or browse to one that it does not offer
// (Test Case ID 645). The manual case says that nine are offered; Bloom offers ten
// (maxMruItems in CollectionChooserApi.HandleGetMostRecentlyUsedCollections, and maxCardCount in
// CollectionCardList.tsx), so the test checks ten.
//
// The test visits ten more collections after the one it starts in, so that Bloom has opened
// eleven and the oldest must drop off the dialog. Each Bloom the suite launches keeps its own
// user settings, so the dialog offers only what this test opened.
//
// "Browse on this computer" opens a native file dialog, which the test answers through
// e2e/nextFileToChoose, so it never shows.

import * as fs from "fs";
import * as Path from "path";
import { expect, test } from "../fixtures/bloomTest";
import {
    browseToOtherCollection,
    chooseOtherCollection,
    makeAnotherCollection,
    openCollectionChooser,
    openOtherCollection,
    readCollectionChooserCards,
} from "../helpers/collection";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "recent-first", languages: ["en"] },
});

/** The name a collection goes by in the dialog: its .bloomCollection file's name. */
function collectionName(collectionDir: string): string {
    const file = fs
        .readdirSync(collectionDir)
        .find((f) => f.endsWith(".bloomCollection"));
    if (!file) throw new Error(`${collectionDir} has no .bloomCollection file`);
    return Path.basename(file, ".bloomCollection");
}

test("The Other Collection dialog offers the ten most recent collections and opens any collection [Test Case ID 645]", async ({
    bloomApp,
    step,
}) => {
    // Twelve times Bloom closes its whole workspace and builds it again on another collection.
    test.setTimeout(slowed(400000));
    const firstCollection = bloomApp.collectionDir;
    // Oldest first: the order in which the test opens them.
    const opened: string[] = [firstCollection];

    await step("Open ten more collections, one after another", async () => {
        for (let i = 1; i <= 10; i++) {
            const collectionDir = makeAnotherCollection(bloomApp, {
                name: `recent-${String(i).padStart(2, "0")}`,
                languages: ["en"],
            });
            await openOtherCollection(bloomApp, collectionDir);
            opened.push(collectionDir);
        }
    });

    // Newest first, as the dialog should list them.
    const newestFirst = (dirs: string[]) =>
        [...dirs].reverse().map(collectionName);

    await step(
        "The dialog offers the ten most recent collections, newest first, and not the oldest",
        async () => {
            await openCollectionChooser(bloomApp.page);
            expect(
                await readCollectionChooserCards(bloomApp.page),
                "The dialog should offer the ten collections opened last, newest first",
            ).toEqual(newestFirst(opened.slice(1)));
            await bloomApp.page.keyboard.press("Escape");
            await expect(bloomApp.page.getByRole("dialog")).toHaveCount(0);
        },
    );

    const chosen = opened[4];
    await step(
        "Choosing a collection that the dialog offers opens it, and it moves to the top",
        async () => {
            await chooseOtherCollection(bloomApp, chosen);
            expect(
                bloomApp.collectionDir,
                "Bloom should have the chosen collection open",
            ).toBe(chosen);
            const order = [
                ...opened.slice(1).filter((dir) => dir !== chosen),
                chosen,
            ];
            await openCollectionChooser(bloomApp.page);
            expect(
                await readCollectionChooserCards(bloomApp.page),
                "The collection just chosen should be offered first, the others in the same order",
            ).toEqual(newestFirst(order));
            opened.splice(opened.indexOf(chosen), 1);
            opened.push(chosen);
        },
    );

    await step(
        "Browse on this computer opens a collection that the dialog does not offer",
        async () => {
            // The dialog from the step before is still open.
            expect(
                await readCollectionChooserCards(bloomApp.page),
                "Sanity check: the dialog should not offer the first collection",
            ).not.toContain(collectionName(firstCollection));
            await browseToOtherCollection(bloomApp, firstCollection);
            expect(
                bloomApp.collectionDir,
                "Bloom should have the collection browsed to open",
            ).toBe(firstCollection);
            opened.splice(opened.indexOf(firstCollection), 1);
            opened.push(firstCollection);
            await openCollectionChooser(bloomApp.page);
            expect(
                await readCollectionChooserCards(bloomApp.page),
                "The collection browsed to should be offered first, and the oldest should drop off",
            ).toEqual(newestFirst(opened.slice(1)));
            await bloomApp.page.keyboard.press("Escape");
            await expect(bloomApp.page.getByRole("dialog")).toHaveCount(0);
        },
    );
});
