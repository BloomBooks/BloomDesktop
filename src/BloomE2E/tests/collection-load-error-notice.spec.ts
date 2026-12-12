// What Bloom tells a person whose collection cannot be opened. Program.ReportErrorOpeningProjectWindow
// shows a notice, "Bloom had a problem loading the ... collection", with a Report button, and Bloom
// then offers the Choose Collection dialog again. Under --e2e Bloom hides that notice and quits
// instead, so this file asks for it with --e2e-show-dialogs (the shownDialogs option) and closes it
// the way its Close button does.
//
// Bloom starts at the Choose Collection dialog, and the test opens from there a collection whose
// .bloomCollection file is not XML.
//
// Not checked: what the notice's Report button sends, which would go to the real issue tracker
// ("The Report button of a failed collection load's notice is not pressed" in AUTOMATION-DEBT.md).

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { apiPost, getUiString } from "../helpers/api";
import { doThroughOneProblemDialog } from "../helpers/problemDialogs";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "collection-load-error-notice";

test.use({
    startAtChooser: true,
    shownDialogs: ["collection-load-error"],
    collectionSpec: { name: kCollectionName, languages: ["en"] },
});

test("a collection file that is not XML gets the notice, and Bloom offers the collections again", async ({
    chooserApp,
    problemDialogWatcher,
}) => {
    test.setTimeout(slowed(5 * 60 * 1000));
    const chooserPage = chooserApp.page;
    const collectionFile = chooserApp.collectionToOpen;
    expect(
        Path.basename(collectionFile, Path.extname(collectionFile)),
        "the collection file should be named for the collection",
    ).toBe(kCollectionName);
    fs.writeFileSync(collectionFile, "This is not a collection file.");
    const title = await getUiString(
        chooserPage,
        "ReportProblemDialog.NonFatalTitle",
        "Bloom had a problem",
    );

    // Opening the collection closes the Choose Collection dialog, as in openCollectionFromChooser
    // (helpers/uiLanguage.ts); the notice comes after.
    const chooserClosed = chooserPage.waitForEvent("close", {
        timeout: slowed(60000),
    });
    chooserClosed.catch(() => undefined);
    const shown = await doThroughOneProblemDialog(
        chooserPage,
        problemDialogWatcher,
        () => apiPost(chooserPage, "workspace/openCollection", collectionFile),
    );
    await chooserClosed;
    expect({
        kind: shown.kind,
        title: shown.title,
        message: shown.message,
        buttons: shown.buttons.map((b) => b.testId || b.text),
    }).toEqual({
        kind: "notify",
        title,
        // Bloom does not localize this message.
        message: `Bloom had a problem loading the ${kCollectionName} collection. Click the Report button or just email us at issues@bloomlibrary.org, and we'll help you get things fixed up.`,
        buttons: ["Common.Close", "ErrorReport.Report"],
    });

    // Closing the notice brings back the Choose Collection dialog, in the same Bloom.
    const chooser = await chooserApp.reattachToChooser();
    await expect(
        chooser.locator("h1"),
        "the Choose Collection dialog should show again",
    ).toBeVisible({ timeout: slowed(30000) });
});
