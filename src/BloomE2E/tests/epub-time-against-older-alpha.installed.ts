// Manual Test Case 166, "ePUB Generation Performance": with many collections and books in
// AppData\Local\SIL\Bloom\Collections, a person compares how long Bloom takes to make an ePUB with
// how long older versions of Bloom take, to make sure that there is no performance regression.
//
// This is that comparison between two published alphas, installed for real on the Windows runner
// of .github/workflows/installed-bloom.yml (README.md, "Testing an installed Bloom"): the alpha
// published kVersionsBack versions before the newest, about a week of alphas earlier, and the
// newest. Each times the ePUB of the same three-page book with the same 40 installed collections of
// 10 books, in a profile folder of the test's (helpers/installedCollections.ts), and the newest may
// take only a little longer than the older one. The older Bloom makes the book, so both open a book
// that a Bloom of either version can read.
//
// epub-many-installed-collections.spec.ts checks the other side of the case, in the Bloom that the
// nightly builds: that many installed collections do not make an ePUB much slower than none
// (BL-9023).
//
// Not checked: versions of Bloom older than the alphas that the update feed still lists, and older
// than the e2e support that the fixture drives (--e2e and its API); a comparison with those would
// have to drive Bloom as a person does, through UI Automation.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    installedBloomVersion,
    installPublishedAlpha,
    kInstallTimeoutMs,
} from "../helpers/installedBloom";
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
import { getBloomVersion } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "epub-time-against-older-alpha",
        languages: ["en"],
        // Publishing an ePUB needs Pro.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * How many versions before the newest the older alpha is. The alpha channel publishes 15 to 20
 * versions a day, so this is about a week back: far enough that a regression shows against it for
 * several nights, and near enough that the fixture can still drive that alpha.
 */
const kVersionsBack = 100;
/**
 * How many times the test starts each Bloom and makes the ePUB, comparing the quickest. One ePUB
 * can be slow for reasons that have nothing to do with the version, such as the machine being
 * busy; a slower Bloom is slow every time.
 */
const kRuns = 2;
/**
 * How much longer than the older alpha the newest may take, at least: an ePUB of this book takes
 * about 3.5 seconds on a developer's machine and 6 to 11 seconds on the runner. BL-9023's slowdown
 * was half a minute.
 */
const kMoreTimeMs = 4000;
/**
 * How much longer than the older alpha the newest may take, as a share of the older's time. On the
 * runner, one alpha's two ePUBs took 6.4 and 9.5 seconds in the same run, and the newest's quickest
 * once took 1.6 times as long as the older's; BL-9023 made an ePUB take 5 times as long.
 */
const kMoreTimeShare = 1;

// The bloomApp fixture starts the installed Bloom before the test's body runs, so the older alpha
// is installed here.
test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    await installPublishedAlpha(kVersionsBack);
});

test("the newest alpha makes an ePUB about as quickly as an alpha a week older, with many installed collections [Test Case ID 166]", async ({
    page,
    bloomApp,
    step,
}) => {
    // A real download and install, and Bloom starts 2 * kRuns + 1 times, making the ePUB each time
    // but the last.
    test.setTimeout(kInstallTimeoutMs + slowed(1200000));

    const installed = makeProfile("many-collections");
    try {
        const oldVersion = await getBloomVersion(page);
        const bookFolder = await step(
            `In Bloom ${oldVersion}, make a book with ${kPageWords.length} pages of text`,
            () => makeEpubTestBook(page),
        );
        if (!bookFolder)
            throw new Error("The step that makes the book returned nothing.");

        await step(
            `Fill an installed-collections folder with ${kCollections} collections of ${kBooksPerCollection} books`,
            () => fillInstalledCollections(bookFolder, installed.collections),
        );

        const timeEpub = async (version: string, times: number[]) => {
            for (let run = 1; run <= kRuns; run++)
                await step(
                    `Run ${run}: in Bloom ${version}, time the ePUB`,
                    async () => {
                        times.push(
                            await timeEpubInNewBloom(
                                bloomApp,
                                installed,
                                kCollections,
                                bookFolder,
                            ),
                        );
                    },
                );
        };

        const oldMs: number[] = [];
        await timeEpub(oldVersion, oldMs);

        let newVersion = "";
        await step(
            "Quit Bloom, install the newest alpha over it, and start the newest Bloom",
            () =>
                bloomApp.restart(async () => {
                    await installPublishedAlpha(0);
                    newVersion = await installedBloomVersion();
                    expect(
                        newVersion,
                        `the newest installer should have replaced Bloom ${oldVersion}`,
                    ).not.toBe(oldVersion);
                }),
        );

        const newMs: number[] = [];
        await timeEpub(newVersion, newMs);
        expect(
            await getBloomVersion(bloomApp.page),
            "Sanity check: the second Bloom timed should be the newest alpha",
        ).toBe(newVersion);

        const quickestOld = Math.min(...oldMs);
        const quickestNew = Math.min(...newMs);
        const times = `Bloom ${newVersion} ${quickestNew} ms (quickest of ${newMs.join(", ")} ms), Bloom ${oldVersion} ${quickestOld} ms (quickest of ${oldMs.join(", ")} ms), each with ${kCollections} installed collections`;
        test.info().annotations.push({
            type: "time to make the ePUB",
            description: times,
        });
        expect(
            quickestNew - quickestOld,
            `The newest alpha took too much longer to make the ePUB than the older one: ${times}`,
        ).toBeLessThan(
            // The older time was measured on the same machine, so only the fixed allowance stretches
            // under BLOOM_E2E_SLOW.
            Math.max(slowed(kMoreTimeMs), quickestOld * kMoreTimeShare),
        );
    } finally {
        removeProfiles(installed);
    }
});
