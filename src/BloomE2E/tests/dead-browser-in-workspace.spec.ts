// What Bloom does when the WebView2 process that shows its workspace dies (BL-17612).
// helpers/deadBrowser.ts says what that is; dead-browser-at-chooser.spec.ts has the same for the
// Choose Collection dialog.

import { test } from "../fixtures/bloomTest";
import { expectBloomToQuitWhenBrowserDies } from "../helpers/deadBrowser";

test.use({
    collectionSpec: { name: "dead-browser-in-workspace", languages: ["en"] },
});

test("when the process that shows the workspace dies, Bloom says why in its log and quits with no dialog", async ({
    bloomApp,
    page,
}) => {
    await expectBloomToQuitWhenBrowserDies(
        page,
        bloomApp.bloomPid,
        bloomApp.logPaths(),
    );
    // Give the fixture a Bloom that works to finish with.
    await bloomApp.restart();
});
