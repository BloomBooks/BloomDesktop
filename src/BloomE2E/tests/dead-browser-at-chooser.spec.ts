// What Bloom does when the WebView2 process that shows the Choose Collection dialog dies, before any
// collection is open (BL-17612). helpers/deadBrowser.ts says what that is.

import { test } from "../fixtures/bloomTest";
import { expectBloomToQuitWhenBrowserDies } from "../helpers/deadBrowser";

test.use({
    startAtChooser: true,
    // The collection the fixture makes for a chooser test to open; this test does not open it.
    collectionSpec: { name: "dead-browser-at-chooser", languages: ["en"] },
});

test("when the process that shows the Choose Collection dialog dies, Bloom says why in its log and quits with no dialog", async ({
    chooserApp,
}) => {
    await expectBloomToQuitWhenBrowserDies(
        chooserApp.page,
        chooserApp.bloomPid,
        chooserApp.logPaths(),
    );
});
