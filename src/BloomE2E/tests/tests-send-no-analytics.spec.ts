// A run of this suite is not a person using Bloom, so the Bloom it launches must never send
// analytics: the events would count test runs as use, and a test that registers would report its
// made-up person as the user of the machine. The launch fixture turns analytics off for every
// Bloom it starts (environmentForBloom in fixtures/launchBloom.ts).
//
// This spec checks that it holds: an action that raises an analytics event still raises it, and
// Bloom does not try to send it. A Debug build never sends, so this can only fail on a Release
// build, which is what the nightly runs. It is infrastructure, so it has no "[Test Case ID N]" tag.

import { expect, test } from "../fixtures/bloomTest";
import { getAnalyticsEvents } from "../helpers/analytics";
import { makeBookFromTemplate } from "../helpers/bookMaking";

test.use({
    collectionSpec: { name: "tests-send-no-analytics", languages: ["en"] },
    // Bloom's log is in its temp folder, so this Bloom gets one that no other Bloom writes to.
    tempFolderName: "analytics-temp",
});

// The event that Bloom raises when a person makes a book from a template.
const kCreateBook = "Create Book";

test("a test's Bloom raises analytics events and tries to send none of them", async ({
    page,
    bloomApp,
}) => {
    await makeBookFromTemplate(page, "Basic Book");

    await expect
        .poll(() => getAnalyticsEvents(bloomApp).map((e) => e.name), {
            message:
                "Bloom never logged the event for making a book, so this test cannot tell whether events are sent.",
        })
        .toContain(kCreateBook);

    expect(
        getAnalyticsEvents(bloomApp).filter((e) => e.sendAttempted),
        "analytics events that the test's Bloom tried to send",
    ).toEqual([]);
});
