// Importing a video keeps its sound unless the collection has a sign language. A sign language video
// is watched, not heard, so when the collection names a sign language Bloom removes the sound from
// every video it imports (PlanVideoReencode in SignLanguageApi.cs runs ffmpeg with -an); without
// one, the video goes into the book with its sound.
//
// Notion test case "Audio is stripped during import if there is a sign language chosen" (Test Case
// ID 589): import a video that has audio into a book whose collection has no sign language, and
// the video keeps its sound; choose a sign language, import it again, and the sound is gone.
//
// The test reads the tracks of the file that the import put in the book's video folder. Whether a
// person hears the sound is for a person to judge; what the test checks is that the file Bloom
// plays still has its sound track in the first case and has none in the second.
//
// Choosing the file goes through Bloom's own chooser with only the native picker answered by
// e2e/nextFileToChoose (see helpers/videos.ts). Choosing the sign language is the collection
// settings change that restartWithCollectionSettings stands for: Bloom restarts after it, as it
// does when a person changes the sign language in the Settings dialog.

import { expect, test } from "../fixtures/bloomTest";
import { editBook, makeBookFromTemplate } from "../helpers/bookMaking";
import { restartWithCollectionSettings } from "../helpers/collectionSettings";
import * as fs from "node:fs";
import {
    addPageWithVideo,
    getMp4TrackKinds,
    getVideoFileName,
    readVideoFile,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

const kLanguages = ["en"];

test.use({
    collectionSpec: {
        name: "sign-language-import-strips-audio",
        languages: kLanguages,
        signLanguage: "",
    },
});

test("an imported video keeps its sound without a sign language, and loses it once a sign language is chosen [Test Case ID 589]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));

    expect(
        getMp4TrackKinds(fs.readFileSync(SHORT_VIDEO)),
        "The video the test imports must have a sound track, or there is nothing to keep or strip.",
    ).toEqual(["vide", "soun"]);

    const bookFolder = await step(
        "Make a book in a collection that has no sign language",
        async () => makeBookFromTemplate(page, "Basic Book"),
    );
    if (!bookFolder) throw new Error("No book was made.");

    await step(
        "Import a video that has audio: the video in the book keeps its sound",
        async () => {
            await addPageWithVideo(page, SHORT_VIDEO);
            const fileName = await getVideoFileName(videoBoxes(page).first());
            expect(
                getMp4TrackKinds(readVideoFile(bookFolder, fileName)),
                `Without a sign language, ${fileName} should have kept the sound track of the imported video.`,
            ).toEqual(["vide", "soun"]);
        },
    );

    const signLanguagePage = await step(
        "Choose a sign language for the collection, which restarts Bloom",
        async () =>
            restartWithCollectionSettings(bloomApp, {
                languages: kLanguages,
                signLanguage: "ase",
            }),
    );
    if (!signLanguagePage)
        throw new Error("Bloom did not come back after the restart.");

    await step(
        "Import the same video again: the video in the book has no sound",
        async () => {
            await editBook(signLanguagePage, bookFolder);
            await addPageWithVideo(signLanguagePage, SHORT_VIDEO);
            const fileName = await getVideoFileName(
                videoBoxes(signLanguagePage).first(),
            );
            expect(
                getMp4TrackKinds(readVideoFile(bookFolder, fileName)),
                `With a sign language, ${fileName} should have only its video track: the sound should have been removed.`,
            ).toEqual(["vide"]);
        },
    );
});
