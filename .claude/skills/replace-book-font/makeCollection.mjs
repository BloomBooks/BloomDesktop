// Builds, from a book's upload saved by survey.mjs, the same collection Bloom's "download for editing"
// makes (BookDownload.DownloadBook with forEdit, and OnDoDownload): a "From Bloom Library - <book>"
// folder holding the book and, as its .bloomCollection, the collection settings uploaded with the book,
// plus downloadForEdit.json, which tells Bloom's Upload which library record this collection was made
// for. It goes in <collections dir>, which should be Bloom's own collections folder (DocumentsBloom),
// where download-for-edit puts it: Bloom refuses paths much longer than its own (a "path that was
// too long" error). Also makes "<collections dir>/Font swap placeholder", an empty collection to open
// in Bloom while the files of a book's own collection are being rewritten.
// Prints the path of the new .bloomCollection.
//
// Usage: node makeCollection.mjs <work dir> <objectId> <collections dir>
import {
    cpSync,
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

const [workDir, id, collectionsDir] = process.argv.slice(2);
if (!collectionsDir)
    throw new Error(
        "usage: node makeCollection.mjs <work dir> <objectId> <collections dir>",
    );
const survey = JSON.parse(
    readFileSync(join(workDir, "survey.json"), "utf8"),
).find((r) => r.id === id);
if (!survey) throw new Error(`${id} is not in ${join(workDir, "survey.json")}`);
const original = join(workDir, id, "original");
const settingsPath = join(
    original,
    "collectionFiles",
    "book.uploadCollectionSettings",
);
if (!existsSync(settingsPath))
    // Bloom would rebuild settings with CollectionSettingsReconstructor, which records no fonts.
    throw new Error(
        `${id} was uploaded without its collection settings; list it for a person`,
    );
const htmName = readdirSync(original).find((f) => f.endsWith(".htm"));
const bookName = htmName.slice(0, -".htm".length);

// Bloom's name: "From Bloom Library - <book>", made safe for the file system, cut to 50 characters.
const collectionName = `From Bloom Library - ${bookName}`
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .slice(0, 50)
    .trim();
// BookStorage.GetUniqueFolderPath: "<name>", else "<name> 2", "<name> 3", ...
let collectionDir = join(collectionsDir, collectionName);
for (let n = 2; existsSync(collectionDir); n++)
    collectionDir = join(collectionsDir, `${collectionName} ${n}`);
const bookDir = join(collectionDir, bookName);
mkdirSync(collectionDir, { recursive: true });
// BloomS3Client.AvoidThisFile: a download leaves out these; collectionFiles becomes the .bloomCollection.
cpSync(original, bookDir, {
    recursive: true,
    filter: (src) =>
        !/[\\/]collectionFiles([\\/]|$)|\.(pdf|map)$|[\\/]thumbs\.db$/i.test(
            src.slice(original.length),
        ),
});
const settings = readFileSync(settingsPath, "utf8");
const collectionFile = join(
    collectionDir,
    `${basename(collectionDir)}.bloomCollection`,
);
writeFileSync(collectionFile, settings, "utf8");

// BookDownload.DownloadBook: a book from Bloom Library is not treated as a locked Reader-template book.
const htmPath = join(bookDir, htmName);
const html = readFileSync(htmPath, "utf8");
const withoutLock = html.replace(
    /[ \t]*<meta name="lockFormatting"[^>]*>\r?\n?/i,
    "",
);
if (withoutLock !== html) writeFileSync(htmPath, withoutLock, "utf8");

// OnDoDownload. Uploaded settings carry a redacted subscription code, or none; with none, Bloom's
// Subscription falls back to the Default branding.
const code =
    /<SubscriptionCode>([^<]*)</.exec(settings)?.[1] || "Default-***-***";
writeFileSync(
    join(collectionDir, "downloadForEdit.json"),
    JSON.stringify({
        databaseId: id,
        instanceId: survey.bookInstanceId,
        bookFolder: bookDir.replace(/\\/g, "/"),
        subscriptionCode: code,
    }),
    "utf8",
);

const placeholderDir = join(collectionsDir, "Font swap placeholder");
if (!existsSync(placeholderDir)) {
    mkdirSync(placeholderDir, { recursive: true });
    // No subscription: without a downloadForEdit.json beside it, a redacted code would not be accepted.
    writeFileSync(
        join(placeholderDir, "Font swap placeholder.bloomCollection"),
        settings.replace(
            /<SubscriptionCode>[^<]*<\/SubscriptionCode>/,
            "<SubscriptionCode></SubscriptionCode>",
        ),
        "utf8",
    );
}
writeFileSync(join(workDir, id, "collection.txt"), collectionFile, "utf8");
console.log(collectionFile);
