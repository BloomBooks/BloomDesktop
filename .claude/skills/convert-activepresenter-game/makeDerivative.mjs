// Make a new book from a downloaded one, as "Make a book using this source" does, so that Bloom
// gives it an id of its own, records the original in its lineage, and keeps the original's copyright
// and licence on the credits page.
//
//   node makeDerivative.mjs <httpPort> <.bloomCollection file> <downloaded book folder>
//
// It copies the downloaded book into the collection's folder (Bloom can only select a book there),
// opens the collection, makes the new book, and prints the new book's folder and id. The copy of the
// original stays in the collection. httpPort is that of a running Bloom (run-bloom).
import { cpSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { connectToBloom } from "../run-bloom/driveCollectionSettings.mjs";
import { api, waitFor } from "../make-bloom-game/bloomGame.mjs";

const port = Number(process.argv[2]);
const [collectionFile, source] = process.argv
    .slice(3)
    .map((p) => path.resolve(p));
const collectionFolder = path.dirname(collectionFile);
const copy = path.join(collectionFolder, path.basename(source));
if (existsSync(copy)) throw new Error(`${copy} is already there`);

// Connect before copying, so that a Bloom that cannot be reached leaves no copy behind.
let bloom = await connectToBloom(port);
cpSync(source, copy, { recursive: true });
// Bloom reads the collection's folder when it opens the collection, and replaces its window.
await api(bloom.page, "workspace/openCollection", collectionFile).catch(
    () => {},
);
await bloom.close().catch(() => {});

// The books of the collection being edited, once Bloom has opened it and lists the copy.
const books = async () => {
    const name = await api(
        bloom.page,
        "collections/getCurrentEditableCollectionName",
    );
    const all = JSON.parse(await api(bloom.page, "collections/list"));
    const id = all.find((c) => c.name === name).id;
    return JSON.parse(
        await api(
            bloom.page,
            `collections/books?collection-id=${encodeURIComponent(id)}`,
        ),
    );
};
const sameFolder = (a, b) =>
    path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const before = await waitFor(
    async () => {
        bloom = await connectToBloom(port);
        const list = await books();
        if (list.some((b) => sameFolder(b.folderPath, copy))) return list;
        await bloom.close();
    },
    "Bloom never listed the copied book in the collection",
    180000,
);

await api(
    bloom.page,
    `collections/selected-book?path=${encodeURIComponent(copy)}` +
        `&collection-id=${encodeURIComponent(collectionFolder)}`,
    "",
);
await api(bloom.page, "app/makeFromSelectedBook", "");
const made = await waitFor(
    async () =>
        (await books()).find((b) => !before.some((old) => old.id === b.id)),
    "Bloom never added the new book",
    120000,
);
const meta = JSON.parse(
    readFileSync(path.join(made.folderPath, "meta.json"), "utf8"),
);
console.log(
    JSON.stringify(
        {
            folder: made.folderPath,
            bookInstanceId: meta.bookInstanceId,
            bookLineage: meta.bookLineage,
            license: meta.license,
        },
        null,
        2,
    ),
);
await bloom.close();
