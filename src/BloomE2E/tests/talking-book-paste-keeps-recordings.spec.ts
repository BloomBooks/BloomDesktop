// Narrated sentences that a person copies and pastes into a box recorded by sentence should
// arrive with their recordings: BloomField's paste handler gives each pasted span.audio-sentence
// a new id and asks Bloom (audio/copyAudioFile) to copy its recording under that id. Within one
// page that works. Pasted on another page, the sentences arrive as plain text (BL-17441): every
// page has its own CKEditor, which takes a copy made on another page as external and applies
// config.js's pasteFilter, which strips the spans' class and id, so the pasted sentences are
// marked again with new ids that have no recording.

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { copyFromSelection, pasteFromClipboard } from "../helpers/clipboard";
import { moveCaretToEnd } from "../helpers/keys";
import {
    addNarration,
    getNarrationSentences,
    narrationFilePath,
    openToolboxWithTalkingBook,
    setRecordingMode,
} from "../helpers/talkingBook";

test.use({
    collectionSpec: { name: "paste-keeps-recordings", languages: ["en"] },
});

const kTextGroup = ".bloom-translationGroup";

const sentenceTexts = async (page: Page) =>
    (await getNarrationSentences(page)).map((s) => s.text.trim());

for (const where of ["the same page", "another page"] as const) {
    test(`pasting narrated sentences on ${where} keeps their recordings`, async ({
        bloomApp,
    }) => {
        test.setTimeout(300000);
        const page = bloomApp.page;
        const bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text");
        await addPage(page, "Just Text");
        await setContentLanguages(page, ["en"]);
        const [sourcePage, targetPage] = await getContentPages(page);

        await goToPage(page, sourcePage.id);
        await typeInGroup(page, kTextGroup, "en", "One. Two.");
        await openToolboxWithTalkingBook(page);
        await setRecordingMode(page, "By Sentence");
        const sourceIds = await addNarration(page, bookFolder, "en");
        expect(
            await sentenceTexts(page),
            "sanity check: the Talking Book tool marked the two sentences",
        ).toEqual(["One.", "Two."]);

        if (where === "another page") {
            await goToPage(page, targetPage.id);
            await typeInGroup(page, kTextGroup, "en", "Three.");
            await setRecordingMode(page, "By Sentence");
            await expect
                .poll(() => sentenceTexts(page), {
                    message: "sanity check: the target's sentence is marked",
                })
                .toEqual(["Three."]);
            await goToPage(page, sourcePage.id);
        }

        const sourceBox = await clickInGroup(page, kTextGroup, "en");
        await sourceBox.press("Control+a");
        const copied = await copyFromSelection(page);
        for (const id of sourceIds)
            expect(
                copied.html,
                "sanity check: the copy carries the sentences' ids",
            ).toContain(id);

        if (where === "another page") await goToPage(page, targetPage.id);
        const targetBox = await clickInGroup(page, kTextGroup, "en");
        await moveCaretToEnd(targetBox);
        await targetBox.press("Enter");
        const before = (await getNarrationSentences(page)).map((s) => s.id);
        await pasteFromClipboard(page);
        const expected =
            where === "another page"
                ? ["Three.", "One.", "Two."]
                : ["One.", "Two.", "One.", "Two."];
        await expect
            .poll(() => sentenceTexts(page), {
                timeout: 30000,
                message: "The pasted sentences never showed as sentences.",
            })
            .toEqual(expected);

        const pastedIds = (await getNarrationSentences(page))
            .map((s) => s.id)
            .filter((id) => !before.includes(id));
        expect(
            pastedIds,
            "two pasted sentences, each with a new id",
        ).toHaveLength(2);
        for (const id of pastedIds) {
            expect(sourceIds, "a pasted sentence gets a new id").not.toContain(
                id,
            );
            await expect
                .poll(() => fs.existsSync(narrationFilePath(bookFolder, id)), {
                    timeout: 15000,
                    message: `The pasted sentence ${id} has no recording: its narration was lost in the paste.`,
                })
                .toBe(true);
        }
    });
}
