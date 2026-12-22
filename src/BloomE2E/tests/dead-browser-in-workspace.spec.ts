// What Bloom does when the WebView2 process that shows its workspace dies (BL-17612).
// helpers/deadBrowser.ts says what that is; dead-browser-at-chooser.spec.ts has the same for the
// Choose Collection dialog.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate, typeInGroup } from "../helpers/bookMaking";
import { expectBloomToQuitWhenBrowserDies } from "../helpers/deadBrowser";

test.use({
    collectionSpec: { name: "dead-browser-in-workspace", languages: ["en"] },
});

/** Whether the saved HTML of any book in the collection has this text. */
function isInASavedBook(collectionDir: string, text: string): boolean {
    return fs
        .readdirSync(collectionDir, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".htm"))
        .some((file) =>
            fs
                .readFileSync(Path.join(collectionDir, file), "utf8")
                .includes(text),
        );
}

test("when the process that shows the workspace dies, Bloom saves the page being edited, says why in its log and quits with no dialog", async ({
    bloomApp,
    page,
}) => {
    const title = "Typed before the browser died";
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", title);
    expect(
        isInASavedBook(bloomApp.collectionDir, title),
        "test setup: Bloom should have the title, but not have saved it yet",
    ).toBe(false);

    await expectBloomToQuitWhenBrowserDies(
        page,
        bloomApp.bloomPid,
        bloomApp.logPaths(),
    );
    expect(
        isInASavedBook(bloomApp.collectionDir, title),
        "Bloom should save what it had of the page before it quits",
    ).toBe(true);
    // Give the fixture a Bloom that works to finish with.
    await bloomApp.restart();
});
