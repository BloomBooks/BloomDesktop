// While Bloom makes the thumbnail of a template page for the Add Page dialog, the dialog should show
// a stand-in image: the page's old thumbnail, or an empty placeholder of the page's shape. Bloom then
// tells the dialog that the real thumbnail is ready, and the dialog loads it. (BL-17684)
//
// On master, Bloom answers the dialog's first request for such a page with a 404, because
// HandleThumbnailRequest in PageTemplatesApi.cs adds "?no-cache=true" to the stand-in's file path,
// and no file has that name. So the dialog shows a broken image until the real thumbnail arrives.
// This test makes a template with a page of its own, whose thumbnail Bloom must make, opens Add Page
// in it, and checks every answer Bloom gives to the dialog's thumbnail requests. Then it changes the
// page, so that Bloom must make the thumbnail again, and checks the answers once more: this time the
// stand-in is the page's old thumbnail.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page, Response } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    closeAddPageDialog,
    openAddPageDialog,
} from "../helpers/addPageDialog";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { setPageBackgroundColor } from "../helpers/bookSettings";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "add-page-thumbnail-stand-in",
        languages: ["en"],
    },
});

const TEMPLATE_TITLE = "BL17684 Stand-in Template";
const PAGE_LABEL = "Just Text";

interface IThumbnailAnswer {
    url: string;
    status: number;
    contentType: string;
}

/** Record every answer that Bloom gives to a pageTemplateThumbnail request, in any frame. */
function watchThumbnailAnswers(page: Page): {
    answers: IThumbnailAnswer[];
    stop: () => void;
} {
    const answers: IThumbnailAnswer[] = [];
    const onResponse = (response: Response) => {
        if (!response.url().includes("/api/pageTemplateThumbnail")) return;
        answers.push({
            url: decodeURIComponent(response.url()),
            status: response.status(),
            contentType: response.headers()["content-type"] ?? "",
        });
    };
    page.context().on("response", onResponse);
    return {
        answers,
        stop: () => page.context().off("response", onResponse),
    };
}

/**
 * Open Add Page, wait until Bloom has (re)made the template page's thumbnail and the dialog loaded
 * it, and return Bloom's answers to the requests for that page's thumbnail.
 */
async function openAddPageAndReadAnswers(
    page: Page,
    thumbnailFile: string,
    madeAfter: number,
): Promise<IThumbnailAnswer[]> {
    const watch = watchThumbnailAnswers(page);
    try {
        await openAddPageDialog(page);
        await expect
            .poll(
                () =>
                    fs.existsSync(thumbnailFile)
                        ? fs.statSync(thumbnailFile).mtimeMs
                        : 0,
                {
                    timeout: slowed(120000),
                    message: `Bloom never made ${thumbnailFile}`,
                },
            )
            .toBeGreaterThan(madeAfter);
        // The dialog asks again once Bloom says the thumbnail is ready; wait for that answer too.
        await expect
            .poll(
                () =>
                    watch.answers.filter(
                        (a) => a.url.includes(TEMPLATE_TITLE) && a.status < 400,
                    ).length,
                {
                    timeout: slowed(60000),
                    message:
                        "the dialog never loaded the thumbnail that Bloom made",
                },
            )
            .toBeGreaterThan(0);
        await closeAddPageDialog(page);
        return watch.answers.filter((a) => a.url.includes(TEMPLATE_TITLE));
    } finally {
        watch.stop();
    }
}

function describe(answers: IThumbnailAnswer[]): string {
    return answers
        .map((a) => `${a.status} ${a.contentType} ${a.url}`)
        .join("\n");
}

test("Add Page gets a stand-in image, not a 404, for a template page whose thumbnail Bloom is still making", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const templateFolder = await step(
        "Make a template with a page of its own",
        async () => {
            await makeBookFromTemplate(page, "Template Starter");
            const pages = await getPages(page);
            const aboutPage = pages.find((p) => p.caption === "About");
            expect(
                aboutPage,
                "Template Starter made no About page",
            ).toBeDefined();
            await goToPage(page, aboutPage!.id);
            await typeInGroup(page, ".title", "en", TEMPLATE_TITLE);
            await goToPage(page, pages[0].id);
            const folder = await findBookFolder(page, TEMPLATE_TITLE);
            await addPage(page, PAGE_LABEL, 1, "Basic Book");
            const content = await getContentPages(page);
            expect(content.map((p) => p.caption)).toEqual([PAGE_LABEL]);
            return folder;
        },
    );
    if (!templateFolder) throw new Error("No template was made.");
    const thumbnailFile = Path.join(
        templateFolder,
        "template",
        `${PAGE_LABEL}.png`,
    );

    await step(
        "Open Add Page: the first thumbnail request gets the empty placeholder",
        async () => {
            expect(fs.existsSync(thumbnailFile)).toBe(false);
            const answers = await openAddPageAndReadAnswers(
                page,
                thumbnailFile,
                0,
            );
            const failed = answers.filter((a) => a.status >= 400);
            expect
                .soft(
                    failed,
                    `Bloom failed requests for the thumbnail it was making:\n${describe(answers)}`,
                )
                .toEqual([]);
        },
    );

    await step(
        "Change the page and open Add Page again: the request gets the old thumbnail",
        async () => {
            const before = fs.statSync(thumbnailFile).mtimeMs;
            const content = await getContentPages(page);
            await goToPage(page, content[0].id);
            await setPageBackgroundColor(page, "#1f78c8");
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            const answers = await openAddPageAndReadAnswers(
                page,
                thumbnailFile,
                before,
            );
            const failed = answers.filter((a) => a.status >= 400);
            expect
                .soft(
                    failed,
                    `Bloom failed requests for the thumbnail it was remaking:\n${describe(answers)}`,
                )
                .toEqual([]);
        },
    );
});
