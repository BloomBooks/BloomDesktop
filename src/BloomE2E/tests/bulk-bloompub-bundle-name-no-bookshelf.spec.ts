// Publish: BloomPUB's "Make All BloomPUBs from Collection", with "Compress into a single
// .bloombundle file" ticked, in a collection that has no bookshelf, gives the bundle a real name
// (BL-17345). On master it is named " .bloombundle": the empty bookshelf, sanitized, before the
// extension.
//
// The collection is given saved Make All BloomPUBs options before Bloom starts, as a collection
// has once it has made BloomPUBs in bulk, so that the run gets past BL-17197 (which fails the
// first run in a collection that never saved those options) and reaches the bundle.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    makeAllBloomPubs,
    openMakeAllBloomPubsDialog,
    setMakeAllBloomPubsOption,
} from "../helpers/bulkBloomPub";
import { selectBook } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "bulk-bloompub-bundle-name-no-bookshelf",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const SAVED_OPTIONS =
    "<BulkPublishBloomPubSettings><MakeBookshelfFile>False</MakeBookshelfFile>" +
    "<MakeBloomBundle>True</MakeBloomBundle><BookshelfColor>#D1DFE2</BookshelfColor>" +
    "<DistributionTag></DistributionTag><BookshelfLabel></BookshelfLabel>" +
    "</BulkPublishBloomPubSettings>";

/** Make a Basic Book with a title and one page of text, leave it saved, and return its folder. */
async function makeBookWithText(page: Page, title: string): Promise<string> {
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

test("Make All BloomPUBs names the .bloombundle when the collection has no bookshelf", async ({
    bloomApp,
    step,
}) => {
    const page = await step(
        "Give the collection saved Make All BloomPUBs options",
        () =>
            bloomApp.restart(() => {
                const file = fs
                    .readdirSync(bloomApp.collectionDir)
                    .find((name) => name.endsWith(".bloomCollection"));
                if (!file)
                    throw new Error(
                        "The collection has no .bloomCollection file.",
                    );
                const path = Path.join(bloomApp.collectionDir, file);
                const xml = fs.readFileSync(path, "utf8");
                const changed = xml.replace(
                    /<\/Collection>\s*$/,
                    `${SAVED_OPTIONS}</Collection>`,
                );
                if (changed === xml)
                    throw new Error(
                        "Could not add the options to the collection.",
                    );
                fs.writeFileSync(path, changed, "utf8");
            }),
    );
    if (!page) throw new Error("Bloom did not restart.");

    const bookFolder = await step("Make a book with a page of text", () =>
        makeBookWithText(page, "Bundle Name Book"),
    );
    if (!bookFolder) throw new Error("The book was not made.");

    await step("Open Make All BloomPUBs from Collection", async () => {
        await switchTab(page, "collection");
        await selectBook(page, bookFolder);
        await openMakeAllBloomPubsDialog(page);
        await setMakeAllBloomPubsOption(page, "bloomBundle", true);
    });

    const result = await step("Make the BloomPUBs", () =>
        makeAllBloomPubs(page),
    );
    if (!result) throw new Error("Make All BloomPUBs did not run.");

    await step("Check that the bundle has a name", () => {
        const bundles = [...result.files.keys()].filter((name) =>
            name.endsWith(".bloombundle"),
        );
        expect(bundles, `The progress box said:\n${result.log}`).toHaveLength(
            1,
        );
        expect(
            bundles[0].slice(0, -".bloombundle".length).trim(),
            `Bloom named the bundle "${bundles[0]}"`,
        ).not.toBe("");
    });
});
