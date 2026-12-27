// Text typed into a box while its CKEditor is still loading is still there once the editor is
// ready (BL-17022).
//
// bootstrap() in bloomEditing.ts calls CKEDITOR.inline() on each box as the page opens. The editor
// takes a copy of the box's content then, and only finishes loading later, after its config,
// language file and plugins have arrived. When it finishes, it writes its content into the box,
// and a person who types in that window, which a slow machine makes a second or two wide, would
// lose what they typed.
//
// The window is normally too short to type into reliably, so this test holds it open: it holds
// back CKEditor's config.js, which every editor on a page waits for, types while it is held, and
// then lets it through.

import type { Request, Route } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiPost } from "../helpers/api";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    waitForBloomToHaveTyping,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { readBook } from "../helpers/bookHtml";
import {
    getStatusOfFocusedEditor,
    holdCkEditorStartup,
    waitForEditorsToBeReady,
} from "../helpers/ckeditorStartup";
import { getSelectedText } from "../helpers/selectionToolbar";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "typing-before-ckeditor", languages: ["en"] },
});

test("text typed while CKEditor is still loading survives its arrival (BL-17022)", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image");
    const [contentPage] = await getContentPages(page);
    const otherPage = (await getPages(page)).find(
        (p) => p.id !== contentPage.id,
    );
    if (!otherPage)
        throw new Error("test setup: the book should have more than one page");
    await goToPage(page, otherPage.id);

    // From here on, hold back the next request for CKEditor's config file.
    let heldRoute: Route | undefined;
    let sawConfigRequest: (request: Request) => void = () => {};
    const configRequested = new Promise<Request>((resolve) => {
        sawConfigRequest = resolve;
    });
    const configPattern = "**/lib/ckeditor/config.js*";
    await page.context().route(configPattern, (route) => {
        if (heldRoute) return route.continue();
        heldRoute = route;
        sawConfigRequest(route.request());
    });

    await apiPost(page, "editView/jumpToPage", contentPage.id, "text/plain");
    await configRequested;

    const box = editablePageFrame(page)
        .locator(`.bloom-page[id="${contentPage.id}"]`)
        .locator('.bloom-translationGroup .bloom-editable[lang="en"]')
        .first();
    await box.waitFor({ state: "visible", timeout: slowed(30000) });
    await box.click();
    await expect(
        box,
        "clicking the box should give it the focus",
    ).toBeFocused();
    const typed = "Typed before the editor was ready.";
    await page.keyboard.insertText(typed);
    await expect(box).toHaveText(typed, { useInnerText: true });
    // Leave the caret in the middle of the text, just after "Typed", so that the end of the box,
    // where a lost caret would be put, is not where it belongs.
    // Control+Home, not Home: the start of the box, wherever the sentence happens to wrap.
    await page.keyboard.press("Control+Home");
    for (let i = 0; i < "Typed".length; i++)
        await page.keyboard.press("ArrowRight");

    // Sanity check: the editor for this box exists and is not ready yet, so the typing really did
    // go in during the window this test is about.
    const editorStatus = () =>
        box.evaluate((element) => {
            const ckeditor = (window as unknown as Record<string, any>)
                .CKEDITOR;
            for (const key of Object.keys(ckeditor.instances)) {
                const editor = ckeditor.instances[key];
                if (editor.element.$ === element) return editor.status;
            }
            return "no editor";
        });
    expect(
        await editorStatus(),
        "test setup: the box's editor should still be loading when the text goes in",
    ).not.toBe("ready");
    expect(
        await editorStatus(),
        "test setup: the box should have an editor",
    ).not.toBe("no editor");

    await heldRoute!.continue();
    await page.context().unroute(configPattern);
    await expect
        .poll(editorStatus, {
            timeout: slowed(30000),
            message: "The box's editor never became ready.",
        })
        .toBe("ready");

    await expect(
        box,
        "The text typed before the editor was ready should still be in the box.",
    ).toHaveText(typed, { useInnerText: true });

    // The caret stayed where it was left, so more typing goes in there.
    const expected = "Typed (and more) before the editor was ready.";
    await page.keyboard.insertText(" (and more)");
    await expect(
        box,
        "Typing after the editor was ready should go in where the caret was left before it.",
    ).toHaveText(expected, { useInnerText: true });

    // And it is what Bloom saves.
    await waitForEditTabSettled(page);
    await waitForBloomToHaveTyping(page, expected);
    await switchTab(page, "collection");
    const saved = (await readBook(page, bookFolder)).pages.find(
        (p) => p.id === contentPage.id,
    );
    expect(saved?.text).toContain(expected);
});

// BL-17658: text selected in the window stays selected across the editor's rewrite of the box, so
// Ctrl+A, then Delete and typing, replaces all of the old text. typeInGroup selects and types over
// this way, often on a page that has just loaded, while its editors may still be loading.
test("text selected while CKEditor is still loading stays selected, so typing replaces it (BL-17658)", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image");
    const [contentPage] = await getContentPages(page);
    const otherPage = (await getPages(page)).find(
        (p) => p.id !== contentPage.id,
    );
    if (!otherPage)
        throw new Error("test setup: the book should have more than one page");
    await goToPage(page, otherPage.id);

    const hold = await holdCkEditorStartup(page);
    await apiPost(page, "editView/jumpToPage", contentPage.id, "text/plain");
    await hold.requested;

    const box = editablePageFrame(page)
        .locator(`.bloom-page[id="${contentPage.id}"]`)
        .locator('.bloom-translationGroup .bloom-editable[lang="en"]')
        .first();
    await box.waitFor({ state: "visible", timeout: slowed(30000) });
    await box.click();
    await expect(
        box,
        "clicking the box should give it the focus",
    ).toBeFocused();
    const oldText = "Old text in the box";
    await page.keyboard.insertText(oldText);
    await expect(box).toHaveText(oldText, { useInnerText: true });
    await page.keyboard.press("Control+a");
    expect(
        await getSelectedText(page),
        "test setup: Ctrl+A should select the box's text",
    ).toBe(oldText);
    const status = await getStatusOfFocusedEditor(page);
    expect(
        status,
        "test setup: the box's editor should still be loading when the text is selected",
    ).not.toBe("ready");
    expect(status, "test setup: the box should have an editor").not.toBe(
        "no editor",
    );

    await hold.release();
    await waitForEditorsToBeReady(page);

    expect(
        await getSelectedText(page),
        "The text selected before the editor was ready should still be selected.",
    ).toBe(oldText);
    await page.keyboard.press("Delete");
    const newText = "New text";
    await page.keyboard.insertText(newText);
    await expect(
        box,
        "Typing after Delete should replace all of the text selected before the editor was ready.",
    ).toHaveText(newText, { useInnerText: true });
});
