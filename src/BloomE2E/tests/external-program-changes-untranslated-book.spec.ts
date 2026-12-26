// Another program, such as a person's own AI, changes a book that has no title yet in the collection's
// language, as when it translates a book from Bloom Library (BL-17639). When the person leaves the Edit tab for
// the Collection tab, Bloom takes the old title out of the settings of such a book and saves them. It must not do
// that while the book is locked, because it would put back the settings that the program has changed.

import { expect, test } from "../fixtures/bloomTest";
import {
    getContentPages,
    goToPage,
    makeBookFromSourceBook,
    typeInGroup,
} from "../helpers/bookMaking";

import { lockBook } from "../helpers/externalProgram";
import { readMetaJsonText } from "../helpers/files";
import { switchTab } from "../helpers/workspace";
import fs from "node:fs";
import Path from "node:path";

test.use({
    collectionSpec: {
        name: "external-program-changes-untranslated-book",
        languages: ["tpi", "en"],
    },
});

test("leaving a locked book without a title does not put its old settings back", async ({
    page,
}) => {
    let folder = await makeBookFromSourceBook(
        page,
        "Sample Shells",
        "The Moon and the Cap",
    );
    await goToPage(page, (await getContentPages(page))[0].id);
    await typeInGroup(page, ".bloom-translationGroup", "tpi", "Mun na hat");
    folder = await lockBook(page, folder);
    const meta = JSON.parse(await readMetaJsonText(folder));
    meta.summary = "Changed by the program";
    fs.writeFileSync(Path.join(folder, "meta.json"), JSON.stringify(meta));

    await switchTab(page, "collection");

    expect(JSON.parse(await readMetaJsonText(folder)).summary).toBe(
        "Changed by the program",
    );
});
