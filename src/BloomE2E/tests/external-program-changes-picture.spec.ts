// Another program, such as a person's own AI, has a running Bloom change a picture in the book that is
// open in the Edit tab (external/ai-images, BL-17639). command-line-ai-images.spec.ts covers what the AI
// Image Editor does without its window. This covers what the running Bloom adds: a second Bloom makes the
// picture, and this one puts it into the book, but not over the copy that the Edit tab holds. The picture
// comes from the editor's free test model, so nothing can be spent.

import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson, apiPost } from "../helpers/api";
import {
    addPageAndGetId,
    goToPage,
    makeBookFromTemplate,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { readBookId } from "../helpers/collection";
import { kProSubscriptionCode } from "../helpers/collectionSettings";
import { lockBook, sayBookIsChanged } from "../helpers/externalProgram";
import {
    chooseImageFile,
    fixtureImagePath,
    getImagePlacement,
} from "../helpers/images";

test.use({
    collectionSpec: {
        name: "external-program-changes-picture",
        languages: ["en"],
        subscriptionCode: kProSubscriptionCode,
    },
    bloomEnvironment: { BLOOM_AI_IMAGES_FREE_TEST_MODEL: "yes" },
});

interface IReply {
    error?: string;
    reason?: string;
    resultFiles?: Record<string, string>;
    applied?: { newFile: string }[];
}

/** Ask the running Bloom, and wait for its reply. */
async function askAiImages(
    page: Page,
    request: Record<string, unknown>,
): Promise<IReply> {
    const { jobId } = JSON.parse(
        (
            await apiPost(
                page,
                "external/ai-images",
                JSON.stringify(request),
                "application/json",
            )
        ).body,
    );
    const getStatus = () =>
        apiGetJson<{ state: string; reply?: IReply }>(
            page,
            `external/ai-images-status?jobId=${jobId}`,
        );
    await expect
        .poll(async () => (await getStatus()).state, {
            timeout: slowed(120000),
        })
        .toBe("done");
    return (await getStatus()).reply!;
}

test("a program has a running Bloom make a picture and put it in the open book", async ({
    page,
}) => {
    let bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const bookId = readBookId(bookFolder);
    const pageId = await addPageAndGetId(page, "Basic Text & Image");
    await goToPage(page, pageId);
    await chooseImageFile(page, fixtureImagePath("bird.png"));

    // The lock has Bloom save the picture that the person just chose.
    bookFolder = await lockBook(page, bookFolder);
    const { fileName } = await getImagePlacement(page);
    const made = await askAiImages(page, {
        action: "run",
        bookFolder,
        tool: "change_style",
        params: { styleId: "print-black-and-white" },
        pictures: [fileName],
    });
    expect(made.error).toBeUndefined();
    const results = Object.keys(made.resultFiles!);
    expect(results).toHaveLength(1);
    await sayBookIsChanged(page, bookId);
    await waitForEditTabSettled(page);

    const apply = { action: "apply", bookFolder, results };
    expect((await askAiImages(page, apply)).reason).toBe("needs-lock");

    await lockBook(page, bookFolder);
    const applied = await askAiImages(page, apply);
    expect(applied.error).toBeUndefined();
    const { newFile } = applied.applied![0];
    expect(newFile).not.toBe(fileName);
    // The program may have more to change, so the Edit tab waits until it says that it has finished.
    expect((await getImagePlacement(page)).fileName).toBe(fileName);
    await sayBookIsChanged(page, bookId);

    await waitForEditTabSettled(page);
    await expect
        .poll(async () => (await getImagePlacement(page)).fileName)
        .toBe(newFile);
});
