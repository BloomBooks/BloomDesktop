// In the Copyright and License dialog of a derivative book, unticking "Not a translation or new
// version" must survive a visit to the License tab and back (BL-17181). The Copyright tab's panel
// is rebuilt each time its tab shows, and it used to start from the value saved in the book, so it
// ticked the box again, put back the original's copyright holder and locked the fields; OK then
// kept the book on the original's copyright.
//
// The test makes a derivative of "The Moon and the Cap" from the Sample Shells Bloom installs, saves
// it with the box ticked, then opens the dialog again, unticks the box, types a holder of its own,
// visits the License tab and comes back.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromSourceBook } from "../helpers/bookMaking";
import {
    chooseCopyrightDialogTab,
    pressCopyrightDialogOk,
    readCopyrightTab,
    setNotATranslation,
    tickNotATranslationInOpenDialog,
    typeCopyrightHolderInOpenDialog,
} from "../helpers/copyrightAndLicense";
import {
    goToCreditsPage,
    openCopyrightDialogFromCreditsPage,
} from "../helpers/creditsPage";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "copyright-dialog-untick-across-tabs",
        languages: ["en"],
    },
});

const SHELL_COLLECTION = "Sample Shells";
const SHELL_TITLE = "The Moon and the Cap";
const SHELL_COPYRIGHT_HOLDER = "Pratham Books";
const NEW_HOLDER = "Translators of the Moon";
// What the Copyright tab shows once the user has unticked the box and typed their own holder.
const AS_THE_USER_LEFT_IT = {
    notATranslation: false,
    holder: NEW_HOLDER,
    holderEditable: true,
};

test('unticking "Not a translation or new version" survives a visit to the License tab [BL-17181]', async ({
    bloomApp,
}) => {
    test.setTimeout(300000);
    // The dialog's check box, fields, tabs and buttons are found by their English wording, and a
    // freshly launched Bloom takes its UI language from the operating system.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    // A person makes a derivative from the Collection tab.
    await switchTab(page, "collection");
    await makeBookFromSourceBook(page, SHELL_COLLECTION, SHELL_TITLE);
    await goToCreditsPage(page);

    // Save the book on the original's copyright, so that the value saved in the book is "ticked".
    await openCopyrightDialogFromCreditsPage(page);
    await setNotATranslation(page, true);

    await openCopyrightDialogFromCreditsPage(page);
    const asOpened = await readCopyrightTab(page);
    expect(
        asOpened,
        "Setup: the dialog did not open with the box ticked and the original's holder locked in",
    ).toEqual({
        notATranslation: true,
        holder: SHELL_COPYRIGHT_HOLDER,
        holderEditable: false,
    });

    await tickNotATranslationInOpenDialog(page, false);
    await typeCopyrightHolderInOpenDialog(page, NEW_HOLDER);

    // THE ACTION UNDER TEST: the License tab, then back to the Copyright tab.
    await chooseCopyrightDialogTab(page, "License");
    await chooseCopyrightDialogTab(page, "Copyright");

    expect(
        await readCopyrightTab(page),
        "After a visit to the License tab, the Copyright tab did not show the box unticked and the holder the user typed",
    ).toEqual(AS_THE_USER_LEFT_IT);

    // And OK saves what the user chose: the dialog opens again that way.
    await pressCopyrightDialogOk(page);
    await openCopyrightDialogFromCreditsPage(page);
    expect(
        await readCopyrightTab(page),
        "After OK, the dialog did not open again with the box unticked and the user's holder",
    ).toEqual(AS_THE_USER_LEFT_IT);
    await pressCopyrightDialogOk(page);
});
