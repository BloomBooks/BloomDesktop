// When a test fails, the fixture keeps the log of the Bloom under test as its "bloom-log"
// attachment. Every Bloom on the machine logs in the same temp folder, so the fixture picks this
// Bloom's log out by the user settings folder that its launch line names (fixtures/bloomLog.ts).
// This spec checks that a real Bloom's log is found that way. bloom-log-finder.spec.ts covers
// the choice among other Blooms' logs. It is infrastructure, so it has no "[Test Case ID N]" tag.

import { expect, findLogOfBloomUnderTest, test } from "../fixtures/bloomTest";

test.use({
    collectionSpec: {
        name: "bloom-log-of-bloom-under-test",
        languages: ["en"],
    },
});

test("the fixture finds the log of the Bloom under test", async ({
    bloomApp,
}) => {
    // Bloom writes its launch line as it starts, and it has started by now.
    expect(
        findLogOfBloomUnderTest(bloomApp),
        `a log in the temp folder's SIL\\Bloom folder whose launch line names this Bloom's user settings folder (${bloomApp.userSettingsDir})`,
    ).toBeDefined();
});
