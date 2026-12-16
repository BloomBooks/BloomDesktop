// Publish: BloomPUB's "Make All BloomPUBs from Collection" in a collection that has no bookshelf
// makes a .bloompub of each book and no .bloomshelf file, whether or not it compresses them into a
// .bloombundle (BL-17197).
//
// With no bookshelf, the dialog shows "Produce a .bloomshelf file" unticked and disabled, but the
// option it posts with Make keeps its saved value, which is true in a collection that has never
// made BloomPUBs in bulk. So the test leaves that box as the dialog shows it, as a person would.

import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBasicBookWithText } from "../helpers/bookMaking";
import {
    getBloomPubTitle,
    makeAllBloomPubs,
    openMakeAllBloomPubsDialog,
    readBloomBundle,
    setMakeAllBloomPubsOption,
} from "../helpers/bulkBloomPub";
import { selectBook } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "bulk-bloompub-no-bookshelf",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

for (const makeBloomBundle of [false, true]) {
    test(`Make All BloomPUBs works in a collection with no bookshelf (${makeBloomBundle ? "one .bloombundle" : "separate .bloompub files"})`, async ({
        page,
        step,
    }) => {
        const bookTitle = `No Bookshelf ${makeBloomBundle ? "Bundle" : "Separate"} Book`;
        const bookFolder = await step("Make a book with a page of text", () =>
            makeBasicBookWithText(page, bookTitle),
        );
        if (!bookFolder) throw new Error("The book was not made.");

        await step("Open Make All BloomPUBs from Collection", async () => {
            await switchTab(page, "collection");
            await selectBook(page, bookFolder);
            await openMakeAllBloomPubsDialog(page);
        });

        await step(
            `${makeBloomBundle ? "Tick" : "Untick"} the .bloombundle option`,
            () =>
                setMakeAllBloomPubsOption(page, "bloomBundle", makeBloomBundle),
        );

        const result = await step("Make the BloomPUBs", () =>
            makeAllBloomPubs(page),
        );
        if (!result) throw new Error("Make All BloomPUBs did not run.");

        const bloomPubName = `${Path.basename(bookFolder)}.bloompub`;
        const madeNames = [...result.files.keys()];

        await step("Check that no .bloomshelf file was made", () => {
            expect(
                madeNames.filter((name) => name.endsWith(".bloomshelf")),
                `The progress box said:\n${result.log}`,
            ).toEqual([]);
        });

        // The tests of this file share one collection, so it may hold the other test's book too.
        // Each test checks the BloomPUB of its own book, and that nothing but BloomPUBs went into
        // the folder or the bundle. Bloom leaves the .bloompub files beside the bundle it makes.
        await step("Check that the book's BloomPUB was made", () => {
            let bloomPubs: Map<string, Buffer> = result.files;
            if (makeBloomBundle) {
                const bundles = madeNames.filter((name) =>
                    name.endsWith(".bloombundle"),
                );
                expect(
                    bundles,
                    `Bloom should make one .bloombundle. It made: ${madeNames.join(", ")}`,
                ).toHaveLength(1);
                bloomPubs = new Map(
                    readBloomBundle(result.files.get(bundles[0])!).map(
                        (entry) => [entry.name, entry.content],
                    ),
                );
            }
            const names = [...bloomPubs.keys()];
            expect(
                names.filter((name) => !name.endsWith(".bloompub")),
                `Only BloomPUBs should be made. Made: ${names.join(", ")}`,
            ).toEqual([]);
            expect(names).toContain(bloomPubName);
            expect(getBloomPubTitle(bloomPubs.get(bloomPubName)!)).toBe(
                bookTitle,
            );
        });
    });
}
