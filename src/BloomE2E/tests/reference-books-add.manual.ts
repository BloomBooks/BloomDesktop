// Not a test: the tool that adds books from Bloom Library to the reference books that
// tests/reference-books-survive-a-visit.spec.ts visits. kReferenceBooks lists every reference book
// and where it came from. Each one not yet in the bloom-testing-inputs checkout that
// BLOOM_TESTING_INPUTS_DIR names goes into a reference collection of its own there, as Bloom
// Library has it, with an entry in that checkout's manifest.json; one already there is left alone.
//
// To add a book, add it to kReferenceBooks, then run:
//
//   PLAYWRIGHT_INCLUDE_MANUAL=1 BLOOM_TESTING_INPUTS_DIR=<checkout> \
//     pnpm exec playwright test tests/reference-books-add.manual.ts
//
// and then settle the new book by updating the reference books (see the top of
// reference-books-survive-a-visit.spec.ts), whose review folder shows how settling changed it. A
// book must be licensed for redistribution (bloom-testing-inputs is public), within that
// repository's size budgets, and settle: a book with a page that changes on every visit cannot be
// a reference book until that is fixed.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addReferenceCollection,
    kReferenceCollectionPrefix,
    type INewReferenceBook,
} from "../helpers/referenceBooks";

test.use({
    collectionSpec: { name: "reference-books-add", languages: ["en"] },
});

const kReferenceBooks: INewReferenceBook[] = [
    {
        bloomLibraryId: "BFw69RhToa",
        name: "comic-talking-book",
        purpose:
            "a comic talking book with quiz-style text boxes over a background picture",
    },
    {
        bloomLibraryId: "j1lL2ZCN8k",
        name: "comic-telugu",
        purpose: "a comic in Telugu script",
    },
    {
        bloomLibraryId: "iXt0moZxgh",
        name: "game",
        purpose:
            "a drag game with a custom cover, a quiz and talking-book audio",
    },
    {
        bloomLibraryId: "yxvU9bEMGa",
        name: "widget",
        purpose: "an activity book with widgets",
    },
    {
        bloomLibraryId: "6vo43cDGR3",
        name: "quiz-talking-book",
        purpose: "a talking book with quiz pages",
    },
    {
        bloomLibraryId: "JbiwuNdG35",
        name: "sign-language",
        purpose: "a sign-language book with videos, made in Bloom 5.0",
    },
    {
        bloomLibraryId: "gX4vx93B7a",
        name: "motion",
        purpose: "a motion book in Devanagari script",
    },
    {
        bloomLibraryId: "8ir3HIdVb5",
        name: "image-descriptions",
        purpose: "a book with image descriptions",
    },
    {
        bloomLibraryId: "e6EJqHwR1Z",
        name: "legacy-image-descriptions",
        purpose:
            "a talking book with image descriptions, made in Bloom 4.6 (legacy theme)",
    },
    {
        bloomLibraryId: "mYKv4NAEF7",
        name: "legacy-talking-book",
        purpose: "a talking book made in Bloom 4.0 (legacy theme)",
    },
    {
        bloomLibraryId: "4rak4ceMBR",
        name: "right-to-left",
        purpose: "a book in Urdu, written right to left, made in Bloom 4.3",
        rightToLeftLanguages: ["ur"],
    },
    {
        bloomLibraryId: "V2dKHGONyN",
        name: "comic",
        purpose: "a comic with speech bubbles over pictures, made in Bloom 6.0",
    },
    {
        bloomLibraryId: "w80qedFNS8",
        name: "gradient-bubbles",
        purpose: "a motion comic whose speech bubbles have gradient fills",
    },
];

test("add books from Bloom Library to the reference books", async ({
    bloomApp,
}) => {
    test.setTimeout(slowed(1800000));
    const testingInputsDir = process.env.BLOOM_TESTING_INPUTS_DIR;
    expect(
        testingInputsDir,
        "BLOOM_TESTING_INPUTS_DIR must name the bloom-testing-inputs checkout to add the books to.",
    ).toBeTruthy();
    for (const book of kReferenceBooks) {
        const collection = Path.join(
            testingInputsDir!,
            "collections",
            kReferenceCollectionPrefix + book.name,
        );
        if (fs.existsSync(collection)) {
            console.log("Already there:", collection);
            continue;
        }
        console.log(
            "Added",
            await addReferenceCollection(
                bloomApp.page,
                testingInputsDir!,
                book,
            ),
        );
    }
});
