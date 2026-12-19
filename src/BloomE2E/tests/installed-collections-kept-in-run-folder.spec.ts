// A Bloom that the suite launches keeps its per-user data (ProjectContext.AppDataPath) in its own
// user-settings folder, not in the machine's %LOCALAPPDATA%\SIL\Bloom that the developer's own
// Bloom and every other run share. So the collections that installing a BloomPack would write
// (Collections in that folder) are the run's own, and Bloom lists, as a source for new books, a
// collection that the test puts there. The unit tests of Program's startup arguments check where
// the folder goes for --e2e; this test checks that a Bloom launched by the fixture really uses it.

import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { findSourceBook } from "../helpers/bookMaking";
import { copyFolder } from "../helpers/folders";
import { readerToolsPackFolder } from "../helpers/readerToolsPacks";

test.use({
    collectionSpec: {
        name: "installed-collections-run-folder",
        languages: ["en"],
    },
});

const kPackCollection = readerToolsPackFolder("Turka Decodable");
// A name that no installed collection has, so finding it shows that this test put it there.
const kCollectionName = "E2E Run Installed Turka Decodable";
const kBookTitle = "Stacked Diacritics and Vowel Length";

test("A test Bloom lists the collections installed in its own folder", async ({
    bloomApp,
    step,
}) => {
    const runCollections = Path.join(bloomApp.userSettingsDir, "Collections");
    await step(
        "Install a collection in the test Bloom's own folder, as a BloomPack would",
        () =>
            bloomApp.restart(() => {
                copyFolder(
                    kPackCollection,
                    Path.join(runCollections, kCollectionName),
                );
            }),
    );

    const found = await step(
        "Find the installed collection's book among the sources for new books",
        () => findSourceBook(bloomApp.page, kCollectionName, kBookTitle),
    );
    expect(
        Path.dirname(found!.book.folderPath),
        "Bloom listed the book from somewhere other than the test Bloom's own Collections folder",
    ).toBe(Path.join(runCollections, kCollectionName));
});
