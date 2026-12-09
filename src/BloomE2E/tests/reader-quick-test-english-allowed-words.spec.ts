// The English decodable reader of the manual test "Decodable Reader and Leveled Reader Quick Test"
// (Test Case ID 414): "Defined by Allowed Words" from the English Decodable pack, whose 11 stages
// are each defined by a list of allowed words (Allowed Words\GREEN EGGS 01.txt to 11.txt) rather
// than by letters. Page n uses only the words of stages 1 to n, so it is clean at stage n and
// later, and marked at any stage before it. A word in no list is marked at every stage, and bold,
// italic and underline change nothing that the tool marks.
//
// The pack's book is copied into the test's collection with the pack's reader settings and allowed
// words, in place of installing the BloomPack and making a derivative (see
// helpers/readerToolsPacks.ts).

import { expect, test } from "../fixtures/bloomTest";
import { clickInGroup, goToPage, typeInGroup } from "../helpers/bookMaking";
import {
    getDecodableStageWords,
    getWordsMarkedNotDecodable,
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    expectMarkedNotDecodable,
    openReaderToolsPackBook,
} from "../helpers/readerToolsPacks";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "english-allowed-words", languages: ["en"] },
});

/** The book's pages, by page number; page n uses the allowed words of stages 1 to n. */
const kPages = [
    "1da9fdbb-6182-420e-a2c1-b2a2f30ef9d4",
    "387a9d48-9e8b-4919-9465-456fad8cb78f",
    "b7d02109-2dff-41ac-ba2b-507cc9982d6e",
    "d1647c39-ea97-4287-8b62-78e5c3a3eaa0",
    "fc69cade-7b38-4c73-8ad3-ab71c6016534",
    "8cc43bfe-9012-4793-97d7-ae275ecfc8e6",
    "d8cac24c-a087-4b9f-a23b-1690124282a7",
    "9e18c6ed-03d0-4de8-9c71-9b66ad228b90",
    "0d02be16-e633-4c4f-8710-4b9ff6f0efd8",
    "aea54d00-a3e1-4753-8ce7-c4326f88282d",
    "9cd25642-3ee1-400d-9082-6d40a6b200f9",
];

const kTextGroup = ".bloom-translationGroup";

test("Defined by Allowed Words: each page is clean from its own stage on, and only unlisted words are marked [Test Case ID 414]", async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "English Decodable",
        "Defined by Allowed Words",
    );
    await waitForReaderToolToRestore(page, "decodableReader", book);

    for (const [index, id] of kPages.entries()) {
        const number = index + 1;
        await test.step(`page ${number} is clean at stage ${number}${
            number > 1 ? ` and marked at stage ${number - 1}` : ""
        }`, async () => {
            await goToPage(page, id);
            if (number > 1) {
                await setReaderPhase(page, "decodableReader", number - 1);
                await expect
                    .poll(
                        async () =>
                            (await getWordsMarkedNotDecodable(page)).length,
                        {
                            timeout: slowed(15000),
                            message: `At stage ${
                                number - 1
                            }, the Decodable Reader marked no word of page ${number}, which uses words of stage ${number}.`,
                        },
                    )
                    .toBeGreaterThan(0);
            }
            await setReaderPhase(page, "decodableReader", number);
            await expectMarkedNotDecodable(
                page,
                [],
                `At stage ${number}, the Decodable Reader should mark no word of page ${number}.`,
            );
        });
    }

    await test.step("stage 11 offers 50 allowed words", async () => {
        expect(
            (await getDecodableStageWords(page)).length,
            "The Decodable Reader should list 50 allowed words at stage 11, the last.",
        ).toBe(50);
    });

    await test.step("a word in no list is marked, and formatting changes nothing marked", async () => {
        await typeInGroup(page, kTextGroup, "en", "I am Sam.\nI like zebras.");
        await expectMarkedNotDecodable(
            page,
            ["zebras"],
            'At stage 11, the Decodable Reader should mark "zebras", which is in no allowed-words list, and nothing else.',
        );
        const box = await clickInGroup(page, kTextGroup, "en");
        await box.press("Control+a");
        await box.press("Control+b");
        await box.press("Control+i");
        await box.press("Control+u");
        await expect(
            box.locator("strong, b").first(),
            "Control+B should have made the text bold.",
        ).toBeVisible();
        // The tool checks the page again on a key press, and a formatting command leaves its old
        // mark on text nodes that CKEditor has replaced, which paints nothing until then. So a
        // person sees the mark come back with the next key; press one, as they would, and check
        // what is marked after it. BL-17304 asks for the mark to stay through the formatting.
        await box.press("End");
        await expectMarkedNotDecodable(
            page,
            ["zebras"],
            "Making the text bold, italic and underlined should not have changed what the Decodable Reader marks.",
        );
    });
});
