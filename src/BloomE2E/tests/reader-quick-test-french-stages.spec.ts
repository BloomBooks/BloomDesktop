// The French decodable reader of the manual test "Decodable Reader and Leveled Reader Quick Test"
// (Test Case ID 414): a book made from the French Decodable Leveled pack's "French DR" opens on the
// Decodable Reader tool with its switch on, and each of its pages is decodable from the stage that
// it was written for and not before. Pages 1 to 13 were written for the stage of their page
// number, page 14 for stage 11 and page 15 for stage 12.
//
// The pack's book is copied into the test's collection with the pack's reader settings, in place
// of installing the BloomPack and making a derivative (see helpers/readerToolsPacks.ts).

import { expect, test } from "../fixtures/bloomTest";
import { editBook, goToPage } from "../helpers/bookMaking";
import {
    getWordsMarkedNotDecodable,
    isReaderSwitchOn,
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    addReaderToolsPackToCollection,
    expectMarkedNotDecodable,
} from "../helpers/readerToolsPacks";
import { expectExpandedTool } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "french-decodable", languages: ["fr"] },
});

/** French DR's content pages, by page number, with the stage that each was written for. */
const kPages = [
    { number: 1, id: "cc00382e-8aad-4fd7-be6a-3eb1342034e8", stage: 1 },
    { number: 2, id: "21fb2ca5-086e-44a4-b4c8-cb15407d9559", stage: 2 },
    { number: 3, id: "b75f4455-3295-41dc-9e90-869ffcf6bd01", stage: 3 },
    { number: 4, id: "b9e310b8-94d2-4bde-a7a0-b007f1333a89", stage: 4 },
    { number: 5, id: "2781da05-360a-4ff9-9981-78d9e5843d78", stage: 5 },
    { number: 6, id: "1b05ea45-aac4-4905-8b98-dc0a421767a2", stage: 6 },
    { number: 7, id: "b5f3dba3-e3f1-4c6f-8e48-96c12aa92798", stage: 7 },
    { number: 8, id: "5315f2d9-2355-4375-90d9-786dac4daf23", stage: 8 },
    { number: 9, id: "57d1b9ac-d3b5-4e9d-8cc4-3a6cdb481a67", stage: 9 },
    { number: 10, id: "0c4841b4-d5ce-4c56-8e69-0c24504761ba", stage: 10 },
    { number: 11, id: "e34eb3fe-2a91-4737-a3ce-c833c6861a97", stage: 11 },
    { number: 12, id: "c96e26f9-3868-4adb-990a-8717ecc40cb0", stage: 12 },
    { number: 13, id: "07754cea-8143-40c7-8d00-c262d85c44d6", stage: 13 },
    { number: 14, id: "fbd1265c-7c1e-4575-86b3-2050d6c0b632", stage: 11 },
    { number: 15, id: "a81c9c26-2fc1-404c-bea1-3565a265c034", stage: 12 },
];

test("French DR's pages are decodable from the stage each was written for, and not before [Test Case ID 414]", async ({
    bloomApp,
}) => {
    let book = "";
    const restarted = await bloomApp.restart(() => {
        [book] = addReaderToolsPackToCollection(
            bloomApp.collectionDir,
            "French Decodable Leveled",
            ["French DR"],
        );
    });
    await editBook(restarted, book);

    await test.step("the book opens on the Decodable Reader tool, with the book decodable", async () => {
        await expectExpandedTool(
            restarted,
            "decodableReader",
            "French DR should open on the Decodable Reader tool.",
        );
        await waitForReaderToolToRestore(restarted, "decodableReader", book);
        expect(
            await isReaderSwitchOn(restarted, "decodableReader"),
            "The Decodable Reader's switch should say that French DR is a decodable reader.",
        ).toBe(true);
    });

    for (const { number, id, stage } of kPages) {
        await test.step(`page ${number} is decodable at stage ${stage} and not at stage ${
            stage - 1
        }`, async () => {
            await goToPage(restarted, id);
            if (stage > 1) {
                await setReaderPhase(restarted, "decodableReader", stage - 1);
                await expect
                    .poll(
                        async () =>
                            (await getWordsMarkedNotDecodable(restarted))
                                .length,
                        {
                            timeout: slowed(15000),
                            message: `At stage ${
                                stage - 1
                            }, the Decodable Reader marked no word of page ${number} as not decodable.`,
                        },
                    )
                    .toBeGreaterThan(0);
            }
            await setReaderPhase(restarted, "decodableReader", stage);
            await expectMarkedNotDecodable(
                restarted,
                [],
                `At stage ${stage}, the Decodable Reader still marked words of page ${number} as not decodable.`,
            );
        });
    }
});
