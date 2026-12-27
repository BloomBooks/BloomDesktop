#!/usr/bin/env node
// Puts a credit into picture files: that of another file, or one that is given. It needs Node 20 or later and no
// installation.

import fs from "node:fs";
import { runTool, ToolError } from "../lib/command.mjs";
import {
    hasCredit,
    isFromCollection,
    licenseUrl,
    readCredit,
    withCredit,
    withCreditOf,
} from "../lib/pictures.mjs";

const kUsage = `Puts a credit (artist, copyright, license) into picture files. Bloom takes the credit on the page from there.

  node copy-credit.mjs <original> <new>
        the credit of <original>, after you made <new> from it with a program. Most programs drop the credit,
        Bloom's own gm.exe too when it writes a PNG or changes the type of a file.

  node copy-credit.mjs --artist "Ana Pérez" --copyright "Copyright © 2024, Ana Pérez" --license cc-by <picture>...
        this credit, in place of the one that each picture has. A license is cc-by, cc-by-sa, cc-by-nc, cc-by-nd,
        cc-by-nc-sa, cc-by-nc-nd, cc0, or an address; leave it out when all rights are reserved.
        Pictures from a published collection, such as Art of Reading, keep the credit that they have.

Each may be a PNG or a JPEG. Exit code: 0 done, 1 failed.`;

const credits = (credit) =>
    [credit.artist, credit.copyright, credit.license]
        .filter(Boolean)
        .join("; ");

/** Changes a file with `change`, which gets and returns its bytes. */
function rewrite(file, change) {
    let result;
    try {
        result = change(fs.readFileSync(file));
    } catch (error) {
        throw new ToolError(`${file}: ${error.message}`);
    }
    fs.writeFileSync(file, result);
    console.log(`${file} now has: ${credits(readCredit(result))}`);
}

function main(files, { artist = "", copyright = "", license = "" }) {
    const isGiven = Boolean(artist || copyright || license);
    if (!isGiven && files.length !== 2) throw new ToolError(kUsage);
    for (const file of files)
        if (!fs.existsSync(file))
            throw new ToolError(`There is no file ${file}`);
    if (isGiven) {
        const url = license && licenseUrl(license);
        if (url === undefined)
            throw new ToolError(
                `"${license}" is no license that Bloom knows.\n\n${kUsage}`,
            );
        for (const file of files)
            if (isFromCollection(fs.readFileSync(file)))
                console.log(
                    `${file} keeps its credit, because it is from a published collection.`,
                );
            else
                rewrite(file, (bytes) =>
                    withCredit({ artist, copyright, license: url }, bytes),
                );
        return 0;
    }
    const [original, made] = files;
    const from = fs.readFileSync(original);
    if (!hasCredit(readCredit(from))) {
        console.log(
            `${original} has no credit in it, so there is nothing to copy.`,
        );
        return 0;
    }
    rewrite(made, (bytes) => withCreditOf(from, bytes));
    return 0;
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    { artist: text, copyright: text, license: text },
    main,
);
