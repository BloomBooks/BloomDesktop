// A page that names its own tool (data-tool-id, as every Sign Language page has) opens with that
// tool expanded, even when Bloom's server is slow to save the switch to it.
//
// BL-17433. When the page loads, the toolbox expands the page's tool and saves it as the book's
// tool without waiting, and at the same time reads the book's saved tool to restore it. When that
// read is answered before the save, it still names the book's previous tool, and the restore puts
// the previous tool back over the page's own. The test holds the save of the Sign Language tool
// for 400 ms, as a slow machine does, so that the read is always answered first.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    waitForEditablePage,
} from "../helpers/bookMaking";
import {
    enableToolForBook,
    expandToolByHeader,
    getExpandedTool,
    hideToolbox,
    showToolbox,
} from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "toolbox-page-tool-beats-stale-saved-tool",
        languages: ["en"],
    },
});

const kSlowSaveMs = 400;

test("a Sign Language page keeps its own tool when the save of that tool is slow (BL-17433)", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await enableToolForBook(page, bookFolder, "talkingBook");
    await enableToolForBook(page, bookFolder, "signLanguage");
    await showToolbox(page);
    await addPage(page, "Basic Text & Image");
    const before = new Set((await getContentPages(page)).map((p) => p.id));
    const otherPage = [...before].pop()!;
    await addPage(page, "Video Over Text");
    const videoPage = (await getContentPages(page)).find(
        (p) => !before.has(p.id),
    )!.id;

    await test.step("setup: the video page opens with the Sign Language tool", async () => {
        await goToPage(page, videoPage);
        await waitForEditablePage(page);
        await expect
            .poll(() => getExpandedTool(page), { timeout: slowed(30000) })
            .toBe("signLanguage");
    });

    await test.step("setup: another page, with the Talking Book tool, then the toolbox hidden", async () => {
        await goToPage(page, otherPage);
        await waitForEditablePage(page);
        await expandToolByHeader(page, "talkingBook");
        await expect
            .poll(() => getExpandedTool(page), { timeout: slowed(30000) })
            .toBe("talkingBook");
        await hideToolbox(page);
    });

    // From here on, the save that names the Sign Language tool reaches Bloom 400 ms late.
    let heldSaveDone!: () => void;
    const heldSave = new Promise<void>((resolve) => (heldSaveDone = resolve));
    await page
        .context()
        .route("**/editView/saveToolboxSetting*", async (route) => {
            if (!(route.request().postData() ?? "").includes("signLanguage")) {
                await route.fallback();
                return;
            }
            await new Promise((r) => setTimeout(r, kSlowSaveMs));
            await route.fallback();
            heldSaveDone();
        });

    await goToPage(page, videoPage);
    await waitForEditablePage(page);
    await showToolbox(page);
    // By the time the slow save has gone through, the toolbox has read the book's saved tool and
    // applied it, so whatever is expanded now is what the user is left with.
    await heldSave;
    await expect
        .poll(() => getExpandedTool(page), {
            timeout: slowed(5000),
            message:
                "The video page should keep the Sign Language tool that it asks for, but the toolbox put back the book's previous tool.",
        })
        .toBe("signLanguage");
});
