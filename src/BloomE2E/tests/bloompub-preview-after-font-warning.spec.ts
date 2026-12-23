// The BloomPUB preview takes a reader's first click even when making it gave a warning, which
// keeps Bloom's progress dialog open over the preview (BL-17621; see showBloomPubPreview).
//
// Times New Roman is a Microsoft font whose license does not let Bloom embed it, so a book whose
// language uses it gives that warning on every machine. On the GitHub runner, a widget's text in
// the browser's default font gives it too, which is how the nightly met this in TC 538.

import { test } from "../fixtures/bloomTest";
import { turnPreviewPage } from "../helpers/bloomPlayer";
import { addPage, makeBookFromTemplate } from "../helpers/bookMaking";
import {
    publishProgressMessages,
    selectPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "preview-font-warning",
        languages: ["en"],
        fonts: ["Times New Roman"],
    },
});

test("the BloomPUB preview's Next arrow turns the page at the first click after a font warning", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));

    await step("Make a book in a font that Bloom may not embed", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 1, "Basic Book");
    });

    await selectPublishDestination(page, "BloomPUB");
    // showBloomPubPreview closes the dialog, so the warning is watched for while it runs. Without
    // the warning the dialog would not stay open, and this test would check nothing.
    const warned = publishProgressMessages(page)
        .getByText("Times New Roman")
        .first()
        .waitFor({ timeout: slowed(120000) });
    const player = await showBloomPubPreview(page);
    await step("Making the preview warned about Times New Roman", async () => {
        await warned;
    });

    // turnPreviewPage fails unless this one click turns the page.
    await step("Turn the page with one click on Next", async () => {
        await turnPreviewPage(player, "next");
    });
});
