// Finds calls of fs.cpSync, fs.cp and fsPromises.cp in the suite, which must copy with copyFolder
// (helpers/folders.ts) instead: under Node 24 on Windows, fs.cpSync of a folder whose path is not
// ASCII kills the Playwright worker with no message, and the crash is reported against another test.
//
//   node scripts/checkCpSync.mjs [file or folder ...]
//
// With no file or folder it checks the folders in kCheckedFolders. It exits 1 when it finds a call,
// listing each one. A comment or a string that names fs.cpSync is no call, and is not reported.

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ts = createRequire(import.meta.url)("typescript");

const kCheckedFolders = ["fixtures", "helpers", "reporters", "tests"];

/** The lines (1-based) of `text` that call cpSync or cp on some object, such as fs or fsPromises. */
export function cpCallLines(file, text) {
    const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
    );
    const lines = [];
    const visit = (node) => {
        if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            ["cpSync", "cp"].includes(node.expression.name.text)
        )
            lines.push(
                source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
            );
        ts.forEachChild(node, visit);
    };
    visit(source);
    return lines;
}

function listFiles(target) {
    if (!fs.statSync(target).isDirectory()) return [target];
    return fs
        .readdirSync(target, { recursive: true })
        .filter((f) => /\.m?ts$/.test(f) && !f.endsWith(".d.ts"))
        .map((f) => path.join(target, f));
}

function main(args) {
    const targets = args.length
        ? args.map((a) => path.resolve(a))
        : kCheckedFolders.map((f) => path.join(e2eFolder, f));
    let total = 0;
    for (const file of targets.flatMap(listFiles)) {
        for (const line of cpCallLines(file, fs.readFileSync(file, "utf8"))) {
            console.log(
                `${path.relative(e2eFolder, file)}:${line}: copy with copyFolder (helpers/folders.ts), ` +
                    "not fs.cpSync, which kills the worker on a folder whose path is not ASCII",
            );
            total++;
        }
    }
    if (total) process.exitCode = 1;
}

// Node resolves links in the main module's path, so compare real paths, as checkTimeouts.mjs does.
if (
    process.argv[1] &&
    fs.realpathSync(process.argv[1]) ===
        fs.realpathSync(fileURLToPath(import.meta.url))
)
    main(process.argv.slice(2));
