// A reader tool that the person moved to another stage or level keeps it when the toolbox is
// shut and opened again on the same page (BL-17486). The tool restores from the book's toolbox
// settings each time it starts running again, and the toolbox fetches those settings only when
// the page changes; so the tool's own saves have to reach them too, or it goes back to the
// stage or level the book had when the page loaded, and saves that over the person's choice.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { useKnownReaderStages } from "../helpers/readerSetup";
import {
    getReaderPhase,
    getReaderPhaseCount,
    getSavedReaderPhase,
    makeBasicBookWithReaderTool,
    ReaderTool,
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import { hideToolbox, showToolbox } from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "reader-tool-keeps-phase",
        languages: ["en"],
    },
});

// A new collection's stages depend on the machine it runs on (see useKnownReaderStages), and
// setting them needs a current book.
test.beforeEach(async ({ page }) => {
    await makeBookFromTemplate(page, "Basic Book");
    await useKnownReaderStages(page);
});

for (const tool of ["leveledReader", "decodableReader"] as ReaderTool[]) {
    const phase = tool === "leveledReader" ? "level" : "stage";
    test(`the ${tool} keeps the ${phase} chosen with its arrows when the toolbox is shut and opened again (BL-17486)`, async ({
        page,
    }) => {
        const bookFolder = await makeBasicBookWithReaderTool(page, tool);
        const start = await getReaderPhase(page, tool);
        const target = start + 1;
        // sanity check: the collection has a stage or level above the one the book starts on
        expect(
            await getReaderPhaseCount(page, tool),
            `The collection needs a ${phase} above the book's for this test.`,
        ).toBeGreaterThanOrEqual(target);

        await setReaderPhase(page, tool, target);
        expect(
            await getSavedReaderPhase(bookFolder, tool),
            `test setup: the book should have saved ${phase} ${target}`,
        ).toBe(target);

        await hideToolbox(page);
        await showToolbox(page);
        // This waits for the tool to show the saved stage or level, the one the person chose.
        await waitForReaderToolToRestore(page, tool, bookFolder);

        expect(
            await getReaderPhase(page, tool),
            `After the toolbox was shut and opened again, the tool should still show ${phase} ${target}, not ${start}.`,
        ).toBe(target);
        expect(
            await getSavedReaderPhase(bookFolder, tool),
            `The book should still have ${phase} ${target} saved.`,
        ).toBe(target);
    });
}
