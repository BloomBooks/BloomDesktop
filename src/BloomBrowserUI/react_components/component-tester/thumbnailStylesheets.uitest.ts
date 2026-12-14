import { expect, test } from "./playwrightTest";

// Page thumbnails (LinkTargetChooser's, for one) load these stylesheets from the dev server.
// It serves the first three from output/browser, compiling the Less into it as it starts, and a
// mock book's appearance.css from its source in src/content. So the tests get these styles in a
// worktree that has not been built, as the nightly does.
const thumbnailStylesheets = [
    "/bloom/bookEdit/pageThumbnailList/pageThumbnailList.css",
    "/bloom/bookLayout/basePage.css",
    "/bloom/bookLayout/previewMode.css",
    "/bloom/api/collections/bookFile?book-id=test-book&file=appearance.css",
];

for (const stylesheet of thumbnailStylesheets) {
    test(`the dev server serves ${stylesheet}`, async ({ request }) => {
        const response = await request.get(stylesheet);
        expect(response.status()).toBe(200);
        expect(response.headers()["content-type"]).toBe("text/css");
        expect((await response.text()).length).toBeGreaterThan(0);
    });
}
