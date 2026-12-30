#!/usr/bin/env node
// Makes a new book from an existing one in the same collection, as Bloom's "Duplicate Book" does, but
// with a name of your choice. It changes nothing without --write, and never the original.
// It needs Node 20 or later and no installation.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isNeverSaved } from "../lib/collection-files.mjs";
import { escapeHtml, runTool, ToolError } from "../lib/command.mjs";
import {
    all,
    applyEdits,
    attr,
    bookFile,
    has,
    parseBook,
    readBook,
    readCollection,
    readJson,
} from "../lib/books.mjs";

const kUsage = `Makes a new book from an existing one, beside it in the collection. A dry run unless you say --write.

  node copy-book.mjs <book folder> --name "<new folder name>" [--title <tag>=<new title>]... [--write]

The copy gets an identity of its own (bookInstanceId), so uploading it does not replace the original on
bloomlibrary.org. Its lineage, copyright, credits, license and recordings stay, since it is still those
people's work.

The title stays as it is, unless you give --title: then the cover, the title page and any recording of the
title are right without change. To tell the two books apart, Bloom's Collection tab shows the folder name of
the copy, because the tool sets nameLocked. This is the way when the person has given no new title, or when
you do not know the language.

  --name <name>            at most 50 characters, without \\ / : * ? " < > | & ' { } , ; ( ) $ @, as Bloom requires
  --title <tag>=<title>    also change the title in this language, such as "fr=Le grand chien". May be repeated.
  --write                  make the copy. Close the collection in Bloom first, or ask the person to open it
                           again afterwards, so that the new book shows.
  --json                   print what was done, or would be, as JSON

Exit code: 0 done, 1 refused or failed.`;

// What a new book must not take over, beside what describes the original on this computer (isNeverSaved: its
// history, its state in a Team Collection, Bloom's backups). Bloom's own copy leaves out .pdf, .map and
// .BloomBookOrder files too. .lastUploadInfo says "this has been uploaded already", so that an upload would
// skip the copy.
const kLeftOut =
    /\.(pdf|map|bloombookorder)$|^(\.lastUploadInfo|impersonate\.txt)$|^history\.db|^_broken_/i;

// What bloomlibrary.org wrote about its own copy of the original. Bloom does not read these, and drops them
// from meta.json the next time that it saves the book.
const kOnlyAboutOriginal = [
    "uploader",
    "downloadSource",
    "baseUrl",
    "bookOrder",
    "langPointers",
];

const kLongestName = 50;

/** The name that Bloom would make of this one (BookStorage.SanitizeNameForFileSystem). */
export const bloomFolderName = (name) =>
    name
        .normalize("NFC")
        .replace(/[<>:"/\\|?*\u0000-\u001f\u00a0&'{},;()$@]/g, " ")
        .replace(/^[\s.]+/, "")
        .slice(0, kLongestName)
        .replace(/[\s.]+$/, "");

function readTitleOptions(given = []) {
    return new Map(
        given.map((option) => {
            const [, lang, title] = option.match(/^([\w-]+)=(.+)$/s) ?? [];
            if (!title)
                throw new ToolError(
                    `--title needs a language and a title, such as "en=My dog", not "${option}"`,
                );
            return [lang, title.trim()];
        }),
    );
}

const kRecordingClasses = /\b(audio-sentence|bloom-postAudioSplit)\b/g;
const kRecordingAttributes =
    /\s(id|recordingmd5|data-duration|data-audiorecordingmode|data-audiorecordingendtimes)="[^"]*"/g;

/** The page file of the copy: { html, notes }. Only the places that must change do. */
function changeHtml(html, id, titles) {
    const document = parseBook(html, true);
    const edits = [];
    const notes = [];
    const place = (n) => n.sourceCodeLocation;
    const idMeta = all(
        document,
        (n) => n.tagName === "meta" && attr(n, "name") === "bloomBookId",
    )[0];
    if (idMeta) {
        // Bloom keeps it in meta.json now, and removes this one. Until then the two must agree.
        const { startOffset, endOffset } = place(idMeta);
        edits.push({
            start: startOffset,
            end: endOffset,
            text: `<meta name="bloomBookId" content="${id}">`,
        });
    }
    for (const [lang, title] of titles) {
        const boxes = all(
            document,
            (n) =>
                attr(n, "data-book") === "bookTitle" &&
                attr(n, "lang") === lang,
        );
        if (!boxes.length)
            throw new ToolError(
                `The book has no title in "${lang}", so there is nothing to change. Add one in Bloom, or change the data div yourself.`,
            );
        for (const box of boxes) {
            const { startTag, endTag } = place(box);
            const isRecorded =
                has(box, "audio-sentence") ||
                all(box, (n) => has(n, "audio-sentence")).length;
            if (isRecorded && !notes.length)
                notes.push(
                    "The old title was marked for recording. The new one has no recording, so nothing is read aloud there.",
                );
            let tag = html.slice(startTag.startOffset, startTag.endOffset);
            if (has(box, "audio-sentence"))
                tag = tag
                    .replace(kRecordingClasses, "")
                    .replace(kRecordingAttributes, "");
            edits.push({
                start: startTag.startOffset,
                end: endTag.startOffset,
                text: `${tag}<p>${escapeHtml(title)}</p>`,
            });
        }
    }
    return { html: applyEdits(html, edits), notes };
}

/**
 * Plans the copy, or makes it when `write` is set. `edit` can change the text of the copy's page file further. When
 * something fails, no part of the copy stays.
 */
export function copyBook(
    given,
    name,
    { titles = new Map(), write = false, edit = (html) => html } = {},
) {
    if (!fs.existsSync(given))
        throw new ToolError(
            `There is nothing at ${given}. Folder names can hold invisible characters, so take the name from a list of the collection's folder.`,
        );
    const from = path.resolve(
        fs.statSync(given).isDirectory() ? given : path.dirname(given),
    );
    if (readCollection(from))
        throw new ToolError(`${from} is a collection. Name one book in it.`);
    const file = bookFile(from);
    if (name !== bloomFolderName(name))
        throw new ToolError(
            `Bloom would not keep the name "${name}". This one is all right: "${bloomFolderName(name)}"`,
        );
    const collection = path.dirname(from);
    const taken = fs
        .readdirSync(collection)
        .find((n) => bloomFolderName(n).toLowerCase() === name.toLowerCase());
    if (taken)
        throw new ToolError(
            `"${taken}" is there already. Choose another name.`,
        );
    const meta = readJson(path.join(from, "meta.json"));
    if (!meta || meta.damaged)
        throw new ToolError(
            `${from} has no meta.json that can be read, so Bloom has not finished this book. Let Bloom open it first.`,
        );

    const id = crypto.randomUUID();
    const changed = changeHtml(fs.readFileSync(file, "utf8"), id, titles);
    const { notes } = changed;
    const html = edit(changed.html);
    const newMeta = { ...meta, bookInstanceId: id };
    const dropped = kOnlyAboutOriginal.filter((k) => k in newMeta);
    for (const key of dropped) delete newMeta[key];
    // Unlocked, Bloom names the folder after the title the next time that it saves the book.
    const shown = readBook({ folder: from }).shownLanguages[0];
    newMeta.nameLocked = bloomFolderName(titles.get(shown) ?? "") !== name;
    if (readCollection(collection)?.isTeamCollection)
        notes.push(
            "This is a Team Collection. The copy is only on this computer until the person checks it in.",
        );

    const to = path.join(collection, name);
    const names = fs.readdirSync(from);
    const leftOut = names.filter((n) => kLeftOut.test(n) || isNeverSaved(n));
    if (write) {
        fs.mkdirSync(to);
        try {
            for (const n of names.filter(
                (x) =>
                    !leftOut.includes(x) &&
                    x !== path.basename(file) &&
                    x !== "meta.json",
            ))
                fs.cpSync(path.join(from, n), path.join(to, n), {
                    recursive: true,
                    preserveTimestamps: true,
                });
            fs.writeFileSync(
                path.join(to, "meta.json"),
                JSON.stringify(newMeta),
            );
            // Last, because Bloom takes a folder for a book only when it has this.
            fs.writeFileSync(path.join(to, `${name}.htm`), html);
        } catch (error) {
            fs.rmSync(to, { recursive: true, force: true, maxRetries: 3 });
            throw error;
        }
    }
    return {
        from,
        to,
        written: write,
        id,
        oldId: meta.bookInstanceId,
        nameLocked: newMeta.nameLocked,
        leftOut,
        dropped,
        notes,
    };
}

function main([given, ...others], options) {
    if (others.length)
        throw new ToolError(
            `Name one book folder, and put quotation marks around it.\n\n${kUsage}`,
        );
    if (!options.name)
        throw new ToolError(
            `Say with --name how the new folder is to be called.\n\n${kUsage}`,
        );
    const done = copyBook(given, options.name, {
        titles: readTitleOptions(options.title),
        write: options.write,
    });
    if (options.json) {
        console.log(JSON.stringify(done, null, 1));
        return;
    }
    const lines = [
        `${done.written ? "Made" : "Would make"} ${done.to}`,
        `   from ${done.from}`,
        `   bookInstanceId ${done.written ? done.id : "a new one"} (the original keeps ${done.oldId})`,
        done.nameLocked
            ? `   nameLocked: Bloom's Collection tab shows the folder name, and the cover shows the title as before`
            : `   the folder is named after the title, and Bloom renames it when the title changes`,
        `   left out: ${done.leftOut.join(", ") || "nothing"}`,
        done.dropped.length &&
            `   left out of meta.json, since it is about the original on bloomlibrary.org: ${done.dropped.join(", ")}`,
        ...done.notes.map((n) => `   ${n}`),
        done.written
            ? `When it is ready, show it to the person: node tools/bloom/bloom.mjs select "${done.to}"`
            : "Nothing was written. Add --write to do it.",
    ];
    console.log(lines.filter(Boolean).join("\n"));
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    {
        name: text,
        title: { ...text, multiple: true },
        write: { type: "boolean" },
    },
    main,
);
