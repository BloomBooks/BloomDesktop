// Text that a person selects with a space at its start or its end keeps that space when it is
// copied and pasted into another text box (BL-3985). The copy puts the space on the clipboard, in
// both the HTML and the plain text; CKEditor's paste filter drops it while it parses the pasted
// HTML, so the pasted word runs into the text beside it.
//
// The keys pressed are the real Ctrl+C and Ctrl+V, because what the browser puts on the clipboard
// and what CKEditor's paste filter and Bloom's own paste handling leave of it are what this test
// measures. The paste goes into the middle of a word, so that neither space is at the edge of a
// paragraph, where a browser does not show an ordinary space.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { pressKey } from "../helpers/keys";
import { selectTextIn } from "../helpers/selectionToolbar";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "copy-keeps-edge-spaces", languages: ["en"] },
});

const L1 = "en";
const GROUP = ".bloom-translationGroup";
/** Differs from run to run, so that a paste can only bring it if this run's copy worked. */
const WORD = `word${Date.now().toString(36)}`;
const SOURCE = `Before ${WORD} after`;
const DESTINATION_BEFORE = "Start";
const DESTINATION_AFTER = "End";

const cases = [
    { name: "a space at its start", selected: ` ${WORD}` },
    { name: "a space at its end", selected: `${WORD} ` },
];

for (const c of cases) {
    test(`a selection with ${c.name} keeps the space when copied and pasted [BL-3985]`, async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(300000));
        await step("Make a book with two pages of text", async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 2);
        });
        const [sourcePage, destinationPage] = await getContentPages(page);

        await step("Type a word in the second page's box", async () => {
            await goToPage(page, destinationPage.id);
            await typeInGroup(
                page,
                GROUP,
                L1,
                DESTINATION_BEFORE + DESTINATION_AFTER,
            );
        });

        await step(`Select a word with ${c.name}, and copy it`, async () => {
            await goToPage(page, sourcePage.id);
            await typeInGroup(page, GROUP, L1, SOURCE);
            const box = await clickInGroup(page, GROUP, L1);
            await selectTextIn(page, box, c.selected);
            await pressKey(page, "Control+c");
        });

        await step(
            "Paste it into the middle of the other box's word",
            async () => {
                await goToPage(page, destinationPage.id);
                const box = await clickInGroup(page, GROUP, L1);
                await box.press("Control+Home");
                for (let i = 0; i < DESTINATION_BEFORE.length; i++)
                    await box.press("ArrowRight");
                await pressKey(page, "Control+v");
                await expect(box, "The paste did not arrive.").toContainText(
                    WORD,
                    { timeout: slowed(15000), useInnerText: true },
                );
                // A space may arrive as a non-breaking one; either keeps the words apart.
                const text = (
                    await box.evaluate((element) => element.textContent ?? "")
                ).replace(/ /g, " ");
                expect(text, "the box after the paste").toBe(
                    DESTINATION_BEFORE + c.selected + DESTINATION_AFTER,
                );
            },
        );
    });
}
