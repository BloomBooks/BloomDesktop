#!/usr/bin/env node
// Puts the credit of one picture file into another. It needs Node 20 or later and no installation.

import fs from "node:fs";
import { runTool, ToolError } from "../lib/command.mjs";
import { hasCredit, readCredit, withCreditOf } from "../lib/pictures.mjs";

const kUsage = `Puts the credit (artist, copyright, license) that is inside one picture file into another.

  node copy-credit.mjs <original> <new>

Run it after you made <new> from <original> with a program. Most programs drop the credit, Bloom's own gm.exe
too when it writes a PNG or changes the type of a file, and Bloom then takes the artist's name off the page.
<new> is changed; <original> is not. Each may be a PNG or a JPEG. Exit code: 0 done, 1 failed.`;

function main([original, made, ...others]) {
    if (!made || others.length) throw new ToolError(kUsage);
    for (const file of [original, made])
        if (!fs.existsSync(file))
            throw new ToolError(`There is no file ${file}`);
    const from = fs.readFileSync(original);
    const credit = readCredit(from);
    if (!hasCredit(credit)) {
        console.log(
            `${original} has no credit in it, so there is nothing to copy.`,
        );
        return 0;
    }
    let result;
    try {
        result = withCreditOf(from, fs.readFileSync(made));
    } catch (error) {
        throw new ToolError(`${made}: ${error.message}`);
    }
    fs.writeFileSync(made, result);
    console.log(
        `${made} now has: ${[credit.artist, credit.copyright, credit.license].filter(Boolean).join("; ")}`,
    );
    return 0;
}

await runTool(import.meta.url, kUsage, {}, main);
