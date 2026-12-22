// Making an ePUB takes about as long when the installed-collections folder holds many collections
// of books as when it holds none (BL-9023; helpers/installedCollections.ts says how the folder
// slows Bloom down, and how the test fills one without touching the person's own).
//
// Automates part of "ePUB Generation Performance" (Test Case ID 166). The case fills
// AppData\Local\SIL\Bloom\Collections with many collections and books and compares the time to
// make an ePUB with older versions of Bloom. This test compares this Bloom with many installed
// collections against the same Bloom with none, which shows the slowdown that BL-9023 was. The
// comparison with an older Bloom is epub-time-against-older-alpha.installed.ts, which needs
// installed Blooms.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    fillInstalledCollections,
    kBooksPerCollection,
    kCollections,
    kPageWords,
    makeEpubTestBook,
    makeProfile,
    removeProfiles,
    timeEpubInNewBloom,
} from "../helpers/installedCollections";

test.use({
    collectionSpec: {
        name: "epub-many-installed-collections",
        languages: ["en"],
        // Publishing an ePUB needs Pro.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * How many times the test starts Bloom with each installed-collections folder and makes the ePUB,
 * comparing the quickest. One ePUB can be slow for reasons that have nothing to do with the
 * folder, such as the machine being busy; a Bloom slowed by the folder is slow every time.
 */
const kRuns = 2;
/**
 * How much longer the ePUB may take with the full folder than with the empty one. On a developer's
 * machine the difference is well under a second; BL-9023's was half a minute.
 */
const kMoreTimeMs = 4000;

test("an ePUB takes about as long to make with many installed collections as with none [Test Case ID 166]", async ({
    page,
    bloomApp,
    step,
}) => {
    // Bloom starts 2 * kRuns times, and makes the ePUB each time.
    test.setTimeout(slowed(900000));

    const empty = makeProfile("no-collections");
    const full = makeProfile("many-collections");
    try {
        const bookFolder = await step(
            `Make a book with ${kPageWords.length} pages of text`,
            () => makeEpubTestBook(page),
        );
        if (!bookFolder)
            throw new Error("The step that makes the book returned nothing.");

        await step(
            `Fill a second installed-collections folder with ${kCollections} collections of ${kBooksPerCollection} books`,
            () => {
                fillInstalledCollections(bookFolder, full.collections);
                expect(
                    fs.readdirSync(empty.collections),
                    "Sanity check: the empty folder should hold nothing",
                ).toEqual([]);
            },
        );

        const emptyMs: number[] = [];
        const fullMs: number[] = [];
        for (let run = 1; run <= kRuns; run++) {
            await step(
                `Run ${run}: with no installed collections, time the ePUB`,
                async () => {
                    emptyMs.push(
                        await timeEpubInNewBloom(
                            bloomApp,
                            empty,
                            0,
                            bookFolder,
                        ),
                    );
                },
            );
            await step(
                `Run ${run}: with ${kCollections} installed collections, time the ePUB`,
                async () => {
                    fullMs.push(
                        await timeEpubInNewBloom(
                            bloomApp,
                            full,
                            kCollections,
                            bookFolder,
                        ),
                    );
                },
            );
        }

        const quickestEmpty = Math.min(...emptyMs);
        const quickestFull = Math.min(...fullMs);
        const times = `with ${kCollections} installed collections ${quickestFull} ms (quickest of ${fullMs.join(", ")} ms), with none ${quickestEmpty} ms (quickest of ${emptyMs.join(", ")} ms)`;
        test.info().annotations.push({
            type: "time to make the ePUB",
            description: times,
        });
        expect(
            quickestFull - quickestEmpty,
            `The ePUB took too much longer with many installed collections: ${times}`,
        ).toBeLessThan(slowed(kMoreTimeMs));
    } finally {
        removeProfiles(empty, full);
    }
});
