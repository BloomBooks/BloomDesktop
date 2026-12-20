// copyFolder and removeFolder (helpers/folders.ts), which the fixtures and tests use to copy and
// delete books and collections, do what fs.cpSync and fs.rmSync would, including for folders whose
// names are not ASCII, which Node 24's own calls mishandle (see helpers/folders.ts). No Bloom runs
// here.

import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { copyFolder, removeFolder } from "../helpers/folders";

/** Every file under `folder`, by its path relative to `folder`, with its text. */
function readFolder(folder: string): Record<string, string> {
    const result: Record<string, string> = {};
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = Path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else
                result[Path.relative(folder, full).replace(/\\/g, "/")] =
                    fs.readFileSync(full, "utf8");
        }
    };
    walk(folder);
    return result;
}

/** Write each file of `files` (relative path to text) under `folder`, making its folders. */
function writeFolder(folder: string, files: Record<string, string>): void {
    for (const [relative, text] of Object.entries(files)) {
        const full = Path.join(folder, relative);
        fs.mkdirSync(Path.dirname(full), { recursive: true });
        fs.writeFileSync(full, text);
    }
}

// Folder names whose own path fs.cpSync and fs.rmSync mishandle under Node 24 on Windows.
const kNonAsciiNames = ["బచొర్ కర్చ ఆంత", "Idu ayẹ akà", "café"];

let scratch: string;

test.beforeEach(() => {
    scratch = fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-folders-"));
});

test.afterEach(() => {
    fs.rmSync(scratch, { recursive: true, force: true });
});

for (const name of kNonAsciiNames) {
    test(`a folder named "${name}" is copied with everything in it`, () => {
        const files = {
            [`${name}.htm`]: "the book",
            "audio/one.mp3": "a recording",
            [`audio/${name}.mp3`]: "another recording",
            "pages/meta.json": "{}",
        };
        const source = Path.join(scratch, "source", name);
        writeFolder(source, files);
        expect(Object.keys(readFolder(source)).length).toBe(4);

        const destination = Path.join(scratch, "collection", name);
        copyFolder(source, destination);

        expect(readFolder(destination)).toEqual(files);
    });
}

test("a filter leaves out a file, and a folder with everything under it", () => {
    const source = Path.join(scratch, "source");
    writeFolder(source, {
        "book.htm": "the book",
        "screenshots/one.png": "a screenshot",
        "screenshots/deeper/two.png": "another",
        "notes.tmp": "left out",
    });

    const destination = Path.join(scratch, "copy");
    const asked: string[] = [];
    copyFolder(source, destination, {
        filter: (path) => {
            asked.push(Path.relative(scratch, path).replace(/\\/g, "/"));
            return (
                Path.basename(path) !== "screenshots" && !path.endsWith(".tmp")
            );
        },
    });

    expect(readFolder(destination)).toEqual({ "book.htm": "the book" });
    // The filter was asked about the folder itself, and never about what is under a folder that
    // it left out.
    expect(asked).toContain("source");
    expect(asked).not.toContain("source/screenshots/one.png");
});

test("preserveTimestamps gives each copy its source's modified time", () => {
    const source = Path.join(scratch, "source");
    writeFolder(source, { "audio/one.mp3": "a recording" });
    const then = new Date("2001-02-03T04:05:06Z");
    fs.utimesSync(Path.join(source, "audio/one.mp3"), then, then);

    const destination = Path.join(scratch, "copy");
    copyFolder(source, destination, { preserveTimestamps: true });

    expect(fs.statSync(Path.join(destination, "audio/one.mp3")).mtime).toEqual(
        then,
    );
});

test("a file is copied to the destination path, replacing a file already there", () => {
    const source = Path.join(scratch, "new.bloomCollection");
    fs.writeFileSync(source, "new settings");
    const destination = Path.join(scratch, "old.bloomCollection");
    fs.writeFileSync(destination, "old settings");

    copyFolder(source, destination);

    expect(fs.readFileSync(destination, "utf8")).toBe("new settings");
});

for (const name of kNonAsciiNames) {
    test(`a folder named "${name}" is deleted with everything in it`, () => {
        const folder = Path.join(scratch, "collection", name);
        writeFolder(folder, {
            [`${name}.htm`]: "the book",
            [`audio/${name}.mp3`]: "a recording",
        });
        const neighbor = Path.join(scratch, "collection", "other book");
        writeFolder(neighbor, { "other book.htm": "another book" });

        removeFolder(folder);

        expect(fs.existsSync(folder)).toBe(false);
        expect(readFolder(neighbor)).toEqual({
            "other book.htm": "another book",
        });
    });
}

test("deleting a path that does not exist is no error, and a file is deleted", () => {
    removeFolder(Path.join(scratch, "never made"));

    const file = Path.join(scratch, "café.txt");
    fs.writeFileSync(file, "x");
    removeFolder(file);
    expect(fs.existsSync(file)).toBe(false);
});
