// Surveys published books before any of them is touched: who uploaded each, what the harvester said,
// who holds the copyright, and every place the book's files name the font being replaced.
// Saves each book's whole current upload under <outDir>/<id>/original (the baseline for the diff later),
// and writes <outDir>/survey.json plus a one-line-per-book summary to stdout.
//
// Usage: node survey.mjs --font "Comic Sans MS" --out <dir> <objectId> [objectId ...]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
    downloadForEditLink,
    fetchBookFile,
    getBookRecords,
    listBookFiles,
} from "./library.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(
    join(repoRoot, "src/BloomBrowserUI/package.json"),
);
const { JSDOM } = require("jsdom");

const args = process.argv.slice(2);
const take = (flag) => {
    const i = args.indexOf(flag);
    if (i < 0) throw new Error(`missing ${flag}`);
    return args.splice(i, 2)[1];
};
const font = take("--font");
const outDir = take("--out");
const ids = args;
if (!ids.length) throw new Error("no book ids");

const escapedFont = font.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const count = (text) =>
    (text?.match(new RegExp(escapedFont, "gi")) ?? []).length;

const records = await getBookRecords(
    ids,
    "title,baseUrl,bookInstanceId,uploader.username,harvestState,harvestLog,draft,inCirculation,lastUploaded",
);
const survey = [];
for (const book of records) {
    if (book.missing) {
        survey.push({ id: book.objectId, missing: true });
        console.log(`${book.objectId}  NOT FOUND`);
        continue;
    }
    const { bucket, prefix, files } = await listBookFiles(book.baseUrl);
    const dir = join(outDir, book.objectId, "original");
    const texts = {};
    for (const f of files) {
        const data = await fetchBookFile(bucket, prefix, f);
        const p = join(dir, f);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, data);
        if (/\.(htm|css|json|uploadCollectionSettings|txt|xml)$/i.test(f))
            texts[f] = data.toString("utf8");
    }
    const htmName = files.find((f) => !f.includes("/") && f.endsWith(".htm"));
    const doc = new JSDOM(texts[htmName] ?? "").window.document;
    const userStyles =
        doc.querySelector('style[title="userModifiedStyles"]')?.textContent ??
        "";
    const userRules = userStyles
        .split("}")
        .filter((r) => count(r) > 0)
        .map((r) => r.split("{")[0].trim());
    const inlineStyles = [...doc.querySelectorAll("body [style]")].filter((e) =>
        count(e.getAttribute("style")),
    ).length;
    const settings = texts["collectionFiles/book.uploadCollectionSettings"];
    // In the <Languages> list (which wins over the legacy DefaultLanguageNFontName elements), which
    // collection languages use the font.
    const collectionLanguages = settings
        ? [
              ...settings.matchAll(
                  /<Language (L\d)="true">([\s\S]*?)<\/Language>/g,
              ),
          ]
              .filter((m) =>
                  count(/<DefaultLanguageFontName>([^<]*)</.exec(m[2])?.[1]),
              )
              .map(
                  (m) =>
                      `${m[1]}=${/<LanguageIso639Code>([^<]*)</.exec(m[2])?.[1]}`,
              )
        : null;
    const meta = JSON.parse(texts["meta.json"] ?? "{}");
    const dataDiv = (key) =>
        [...doc.querySelectorAll(`#bloomDataDiv [data-book="${key}"]`)]
            .map((e) => e.textContent.trim())
            .filter(Boolean)[0] ?? "";
    const otherFiles = Object.keys(texts).filter(
        (f) =>
            f !== htmName &&
            f !== "defaultLangStyles.css" &&
            !f.startsWith("collectionFiles/") &&
            count(texts[f]),
    );
    const row = {
        id: book.objectId,
        title: book.title,
        uploader: book.uploader?.username,
        uploaderId: book.uploader?.objectId,
        bookInstanceId: book.bookInstanceId,
        draft: book.draft,
        harvestState: book.harvestState,
        harvestLog: book.harvestLog,
        branding: meta.brandingProjectName,
        copyright: dataDiv("copyright"),
        originalCopyright: dataDiv("originalCopyright"),
        hasUploadedCollectionSettings: !!settings,
        where: {
            collectionLanguages,
            defaultLangStyles: count(texts["defaultLangStyles.css"]),
            userModifiedStyles: userRules,
            inlineStyleAttributes: inlineStyles,
            otherFiles: Object.fromEntries(
                otherFiles.map((f) => [f, count(texts[f])]),
            ),
        },
        downloadForEditLink: downloadForEditLink(book),
    };
    survey.push(row);
    const w = row.where;
    console.log(
        [
            row.id,
            `uploader=${row.uploader}`,
            `harvest=${row.harvestState}`,
            `branding=${row.branding}`,
            `collection=${collectionLanguages === null ? "NO SETTINGS FILE" : collectionLanguages.join(",") || "-"}`,
            `defaultLangStyles=${w.defaultLangStyles}`,
            `userModifiedStyles=${userRules.length}`,
            `inline=${inlineStyles}`,
            `other=${otherFiles.join(",") || "-"}`,
            `original=${JSON.stringify(row.originalCopyright.slice(0, 60))}`,
        ].join("  "),
    );
}
mkdirSync(outDir, { recursive: true });
writeFileSync(
    join(outDir, "survey.json"),
    JSON.stringify(survey, null, 1),
    "utf8",
);
