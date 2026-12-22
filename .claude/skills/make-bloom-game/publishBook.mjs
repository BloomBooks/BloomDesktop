// Publish a book as a .bloompub, as a reader gets it, and unzip it to play. Run it with no Bloom that has the
// book open, and one at a time.
//
//   node publishBook.mjs <book folder> <.bloomCollection file> <new .bloompub file> [<new folder to unzip it in>]
//
// It works on a copy of the book, in a temporary folder of its own, and deletes both. It opens no window. Bloom's
// whole output is in <file>.log. The book is then <folder>/index.htm, which playerShots.mjs plays.
import { execFileSync, spawnSync } from "node:child_process";
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    openSync,
    readdirSync,
    rmSync,
    statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [book, collection, out, unzipTo] = process.argv
    .slice(2)
    .map((p) => path.resolve(p));
if (!out)
    throw new Error("give the book, its collection, and the file to write");
const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../..",
);
const bloom = path.join(root, "output/Debug/AnyCPU/Bloom.exe");
if (!existsSync(bloom)) throw new Error(`${bloom} is not built`);
if (unzipTo && existsSync(unzipTo) && readdirSync(unzipTo).length)
    throw new Error(`${unzipTo} is not empty`);

const work = mkdtempSync(path.join(tmpdir(), "publish-"));
try {
    const copy = path.join(work, path.basename(book));
    cpSync(book, copy, { recursive: true });
    const temp = path.join(work, "temp");
    mkdirSync(temp);
    mkdirSync(path.dirname(out), { recursive: true });
    rmSync(out, { force: true });
    const log = openSync(`${out}.log`, "w");
    const run = spawnSync(
        bloom,
        [
            ...["createArtifacts", "--bookPath", copy],
            ...["--collectionPath", collection, "--bloompubOutputPath", out],
            // Without --e2e, a failed assert puts a dialog on the developer's screen.
            ...["--testing", "--noAnalytics", "--e2e"],
        ],
        {
            env: { ...process.env, TMP: temp, TEMP: temp, feedback: "off" },
            stdio: ["ignore", log, log],
            timeout: 15 * 60 * 1000,
        },
    );
    if (run.status !== 0 || !existsSync(out))
        throw new Error(
            `Bloom ended with ${run.status ?? run.error} and wrote ${existsSync(out) ? "a" : "no"} file. See ${out}.log`,
        );
    console.log(`${out}: ${(statSync(out).size / 1e6).toFixed(1)} MB`);
    if (unzipTo) {
        mkdirSync(unzipTo, { recursive: true });
        // Python, because the unzip of Git Bash garbles file names in other scripts.
        execFileSync("py", [
            ...["-I", "-c"],
            "import sys,zipfile;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])",
            ...[out, unzipTo],
        ]);
        console.log(path.join(unzipTo, "index.htm"));
    }
} finally {
    rmSync(work, { recursive: true, force: true });
}
