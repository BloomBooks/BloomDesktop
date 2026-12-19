// A Sign Language book whose pictures have descriptions, made into a flowable ePUB with "Include
// image descriptions on page" ticked, has both: each description shows on its page, after its
// picture and as the picture's alternative text, and the sign language video is in the ePUB, on a
// page that shows and plays it.
//
// Automates "SL Image Descriptions ePUB" (Test Case ID 582). The ePUB is read from the ePUB
// screen's preview, which shows the very files that Save... zips. The case's other steps, opening
// the ePUB in other companies' reader apps on a phone (Simply Reading, Cool Reader, Ekitabu,
// EasyReader) and seeing how each one shows the descriptions and the video, stay a person's job.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    kEnterpriseSubscriptionCode,
    readSavedCollectionSetting,
} from "../helpers/collectionSettings";
import { getPreviewVideoState, playPreviewVideo } from "../helpers/epub";
import {
    chooseEpubMode,
    getEpubPreviewContentFolder,
    getEpubPreviewImageDescriptions,
    getEpubPreviewPageItems,
    getEpubPreviewPictures,
    openEpubPublishScreen,
    readEpubPreviewPackage,
    setIncludeImageDescriptionsOnPage,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import { enableToolForBook } from "../helpers/toolbox";
import {
    addPageWithVideo,
    getVideoFileName,
    readVideoFile,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "sign-language-image-descriptions-epub",
        languages: ["en"],
        signLanguage: "ase",
        // An ePUB carries a book's videos only at the Pro tier or above.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
const DESCRIPTION = "A small bird sits on a branch and signs hello.";
const PAGE_TEXT = "The bird says hello.";
const PAGE_TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;

test("a Sign Language book's image descriptions show on its ePUB's pages, beside its video [Test Case ID 582]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const book = await step(
        "Make a Sign Language book with a video page and a picture page whose picture has a description",
        async () => {
            expect(
                readSavedCollectionSetting(
                    bloomApp.collectionDir,
                    "SignLanguageIso639Code",
                ),
                "test setup: the collection has a sign language",
            ).toBe("ase");
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await enableToolForBook(page, bookFolder, "imageDescription");

            const videoPage = await addPageWithVideo(page, SHORT_VIDEO);
            const videoFile = await getVideoFileName(videoBoxes(page).first());
            expect(videoFile, "test setup: the box shows a video").not.toBe("");

            const before = (await getContentPages(page)).map((p) => p.id);
            await addPage(page, "Basic Text & Image");
            const picturePage = (await getContentPages(page)).find(
                (p) => !before.includes(p.id),
            );
            if (!picturePage)
                throw new Error(
                    'Adding a "Basic Text & Image" page added no content page.',
                );
            await goToPage(page, picturePage.id);
            await chooseImageFile(page, PICTURE);
            await typeInGroup(page, PAGE_TEXT_GROUP, L1, PAGE_TEXT);
            await openImageDescriptionTool(page);
            await typeInGroup(page, kImageDescriptionGroup, L1, DESCRIPTION);
            return {
                bookFolder,
                videoPageId: videoPage.id,
                videoFile,
                picturePageId: picturePage.id,
            };
        },
    );
    if (!book) throw new Error("The book was not made.");

    await step(
        'Publish as a flowable ePUB with "Include image descriptions on page" ticked',
        async () => {
            await openEpubPublishScreen(page);
            await chooseEpubMode(page, "flowable");
            await setIncludeImageDescriptionsOnPage(page, true);
            await showEpubPreview(page);
        },
    );

    // The preview turns pages only forward (showEpubPreviewPage), so the pages are checked in book order.
    await step(
        "The video page shows the sign language video and plays it",
        async () => {
            const { frame } = await showEpubPreviewPage(page, book.videoPageId);
            // SHORT_VIDEO is 160x120.
            await expect
                .poll(() => getPreviewVideoState(frame), {
                    timeout: slowed(30000),
                    message: "The ePUB's video did not load.",
                })
                .toEqual({
                    fileName: book.videoFile,
                    controls: true,
                    hasFrame: true,
                    videoWidth: 160,
                    videoHeight: 120,
                    errorCode: null,
                });
            await expect(frame.locator("video")).toBeVisible();
            await playPreviewVideo(frame);
        },
    );

    await step(
        "The picture page shows its picture, then its description, then its text",
        async () => {
            const { frame } = await showEpubPreviewPage(
                page,
                book.picturePageId,
            );
            const descriptions = getEpubPreviewImageDescriptions(frame);
            await expect(
                descriptions,
                "the picture page of the ePUB should show the picture's description",
            ).toHaveCount(1);
            await expect(descriptions).toBeVisible();
            await expect(descriptions).toHaveText(DESCRIPTION, {
                useInnerText: true,
            });
            expect(
                await getEpubPreviewPageItems(frame),
                "the picture page should show the picture, its description right after it, and the page's own text",
            ).toEqual([
                {
                    kind: "picture",
                    content: expect.stringMatching(/^bird\d*\.png$/),
                },
                { kind: "description", content: DESCRIPTION },
                { kind: "text", content: PAGE_TEXT },
            ]);
            expect(
                await getEpubPreviewPictures(frame),
                "the picture should have its description as its alternative text",
            ).toEqual([
                {
                    file: expect.stringMatching(/^bird\d*\.png$/),
                    alt: DESCRIPTION,
                },
            ]);
        },
    );

    await step(
        "The ePUB's files hold the video, unchanged, and its package document lists it",
        async () => {
            const videoPath = Path.join(
                getEpubPreviewContentFolder(page),
                "video",
                book.videoFile,
            );
            expect(
                fs.existsSync(videoPath),
                `the ePUB should hold the book's video at ${videoPath}`,
            ).toBe(true);
            expect(
                fs
                    .readFileSync(videoPath)
                    .equals(readVideoFile(book.bookFolder, book.videoFile)),
                "the ePUB's video should be the book's own, unchanged",
            ).toBe(true);
            const listed = (
                (await readEpubPreviewPackage(page)).match(/<item\s[^>]*>/g) ??
                []
            ).filter((tag) =>
                tag.includes(`href="video/${encodeURI(book.videoFile)}"`),
            );
            expect(
                listed,
                "the package document should list the video once",
            ).toHaveLength(1);
        },
    );
});
