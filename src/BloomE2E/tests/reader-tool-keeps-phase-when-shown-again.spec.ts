// A reader tool that the person moved to another stage or level keeps it when the toolbox is
// shut and opened again on the same page (BL-17486). The tool restores from the book's toolbox
// settings each time it starts running again, and the toolbox fetches those settings only when
// the page changes; so the tool's own saves have to reach them too, or it goes back to the
// stage or level the book had when the page loaded, and saves that over the person's choice.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { editBook, makeBookFromTemplate } from "../helpers/bookMaking";
import {
    acceptReaderSetup,
    openDecodableStagesSetup,
    removeSelectedStage,
    selectStage,
    useKnownReaderStages,
} from "../helpers/readerSetup";
import {
    expandReaderTool,
    expectReaderToolToShow,
    getReaderPhase,
    getReaderPhaseCount,
    getSavedReaderPhase,
    makeBasicBookWithReaderTool,
    ReaderTool,
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    enableToolForBook,
    hideToolbox,
    showToolbox,
} from "../helpers/toolbox";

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

// The two reader tools share one model, and only the running tool's restore puts this book's value
// in it. Here the Leveled Reader starts in a book that has a Decodable Reader stage saved, while the
// model is still on its first stage (opening a book starts the toolbox afresh); it must not save
// that stage as this book's, or the Decodable Reader, started next on the same page, restores it
// (BL-17486).
test("starting the Leveled Reader leaves the book's Decodable Reader stage alone (BL-17486)", async ({
    page,
}) => {
    const bothTools = await makeBasicBookWithReaderTool(
        page,
        "decodableReader",
    );
    await setReaderPhase(page, "decodableReader", 2);
    await enableToolForBook(page, bothTools, "leveledReader");
    // Leaves the Leveled Reader as the tool the book opens with.
    await expandReaderTool(page, "leveledReader");
    await waitForReaderToolToRestore(page, "leveledReader", bothTools);

    // Any other book, so that the next one opens with the toolbox started afresh.
    await makeBookFromTemplate(page, "Basic Book");

    await editBook(page, bothTools);
    await expandReaderTool(page, "leveledReader");
    await waitForReaderToolToRestore(page, "leveledReader", bothTools);
    expect(
        await getSavedReaderPhase(bothTools, "decodableReader"),
        "Starting the Leveled Reader should not have saved another stage over the book's stage 2.",
    ).toBe(2);

    await expandReaderTool(page, "decodableReader");
    await expectReaderToolToShow(
        page,
        "decodableReader",
        2,
        "The Decodable Reader should show the book's own stage, 2.",
    );
    expect(
        await getSavedReaderPhase(bothTools, "decodableReader"),
        "The book should still have stage 2 saved.",
    ).toBe(2);
});

// When setup deletes the stage that the book is on, the Decodable Reader moves back to the last
// stage left, and the book records that stage (BL-17486).
test("a book on a stage that setup deletes keeps the stage the Decodable Reader moved back to", async ({
    page,
}) => {
    const bookFolder = await makeBasicBookWithReaderTool(
        page,
        "decodableReader",
    );
    const last = await getReaderPhaseCount(page, "decodableReader");
    await setReaderPhase(page, "decodableReader", last);

    await openDecodableStagesSetup(page);
    await selectStage(page, last - 1);
    expect(await removeSelectedStage(page)).toBe(last - 1);
    await acceptReaderSetup(page);
    await expectReaderToolToShow(
        page,
        "decodableReader",
        last - 1,
        `With stage ${last} deleted, the Decodable Reader should show stage ${last - 1}.`,
    );

    await expect
        .poll(async () => getSavedReaderPhase(bookFolder, "decodableReader"), {
            timeout: slowed(30000),
            message: `The book should have stage ${last - 1} saved, not the deleted stage ${last}.`,
        })
        .toBe(last - 1);
});
