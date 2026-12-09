// Copy and delete folders from a test or a fixture.
//
// Use copyFolder rather than fs.cpSync, and removeFolder rather than fs.rmSync with `recursive`,
// for any folder whose path may not be ASCII, such as a book folder, which Bloom names after the
// book's title. On Windows, Node 24 mishandles a folder whose own path has any character outside
// ASCII (a title in Telugu or Yoruba, or even "café"):
// - fs.cpSync of such a folder kills the whole process, with exit code 0xC0000409
//   (STATUS_STACK_BUFFER_OVERRUN) and no message. Playwright then reports "worker process exited
//   unexpectedly" against whichever test runs next, and the rest of the worker's tests are lost.
// - fs.rmSync of such a folder with `recursive` leaves it where it is, and reports no error.
// fs.copyFileSync, fs.mkdirSync, fs.readdirSync, fs.unlinkSync and fs.rmdirSync take such paths
// without trouble, so these helpers work one file and one folder at a time.
//
// Nothing here imports another helper, so a fixture can use it.

import * as fs from "node:fs";
import * as Path from "node:path";

export interface ICopyFolderOptions {
    /**
     * Called with each file and folder before it is copied, `source` itself included; one that
     * returns false is left out, and so is everything under a folder that returns false.
     */
    filter?: (source: string) => boolean;
    /** Give each copied file the times of its source, as fs.cpSync's option of the same name does. */
    preserveTimestamps?: boolean;
}

/**
 * Copy `source` to `destination`: a file to that path, and a folder with everything under it.
 * Missing folders above `destination` are made, and files that are already there are replaced,
 * as fs.cpSync with `recursive: true` does.
 */
export function copyFolder(
    source: string,
    destination: string,
    options: ICopyFolderOptions = {},
): void {
    if (options.filter && !options.filter(source)) return;
    if (fs.statSync(source).isDirectory()) {
        fs.mkdirSync(destination, { recursive: true });
        for (const name of fs.readdirSync(source))
            copyFolder(
                Path.join(source, name),
                Path.join(destination, name),
                options,
            );
        return;
    }
    fs.mkdirSync(Path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
    if (options.preserveTimestamps) {
        const stat = fs.statSync(source);
        fs.utimesSync(destination, stat.atime, stat.mtime);
    }
}

/**
 * Delete `path`, a folder with everything under it or a single file, as fs.rmSync with
 * `recursive: true, force: true` does: a path that does not exist is no error.
 */
export function removeFolder(path: string): void {
    let stat: fs.Stats;
    try {
        stat = fs.lstatSync(path);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
    }
    if (stat.isDirectory()) {
        for (const name of fs.readdirSync(path))
            removeFolder(Path.join(path, name));
        fs.rmdirSync(path);
    } else fs.unlinkSync(path);
}
