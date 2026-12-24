// The folder where this skill remembers what it has reviewed. It is outside the repo, because
// transcripts belong to one person's computer.
//
//   settings.json            { "configFolders": [...] }, searched besides ~/.claude
//   reviewed-sessions.json   by session id: transcript, lines, lastTimestamp, reviewed, outcome
//   digests/                 the digests, and beside each what `mark` needs to know about it
//   candidates.md            findings seen once, written by the reviewing agent

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export class Ledger {
    constructor(folder) {
        this.folder =
            folder ?? path.join(os.homedir(), ".claude", "bloom-connect-my-ai");
    }

    configFolders() {
        const extra = this.#read("settings.json", {
            configFolders: [],
        }).configFolders;
        return [...new Set([path.join(os.homedir(), ".claude"), ...extra])];
    }

    addConfigFolder(folder) {
        if (!fs.existsSync(path.join(folder, "projects")))
            throw new Error(
                `${folder} has no "projects" folder, so no transcripts are in it.`,
            );
        const settings = this.#read("settings.json", { configFolders: [] });
        settings.configFolders = [
            ...new Set([...settings.configFolders, path.resolve(folder)]),
        ];
        this.#write("settings.json", settings);
    }

    /** What the last review of this session recorded, or undefined. */
    review(id) {
        const all = this.#read("reviewed-sessions.json", {});
        return Object.hasOwn(all, id) ? all[id] : undefined;
    }

    /** Keeps a digest, with how far into the transcript it goes. Returns the digest's path. */
    saveDigest(id, markdown, extent) {
        this.#write(path.join("digests", `${id}.json`), extent);
        const file = path.join(this.folder, "digests", `${id}.md`);
        fs.writeFileSync(file, markdown);
        return file;
    }

    /**
     * Records that the findings of a session's digest have been dealt with. It records the extent of the
     * digest and not of the transcript, which may have grown while the digest was being read.
     */
    markReviewed(id, outcome) {
        const extent = this.#read(
            path.join("digests", `${id}.json`),
            undefined,
        );
        if (!extent)
            throw new Error(
                `No digest of ${id} has been made, so it has not been reviewed.`,
            );
        const all = this.#read("reviewed-sessions.json", {});
        all[id] = {
            ...extent,
            reviewed: new Date().toISOString().slice(0, 10),
            outcome,
        };
        this.#write("reviewed-sessions.json", all);
    }

    #read(name, otherwise) {
        const file = path.join(this.folder, name);
        return fs.existsSync(file)
            ? JSON.parse(fs.readFileSync(file, "utf8"))
            : otherwise;
    }

    #write(name, value) {
        const file = path.join(this.folder, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(value, undefined, 4) + "\n");
    }
}
