#!/usr/bin/env node
// Keeps copies of a Bloom collection as it was at each stage of a job, so that a job can be undone.
// It uses Git, with Git's own folder kept outside the collection. Run it without arguments for help.
//
// It needs Node 20 or later, and Git, which comes with Bloom. It has no other dependencies.
//
// How it decides what is safe to undo: each snapshot records who made the changes that it holds.
// `done` says "the AI made these changes"; whatever `take` finds was changed by the person or by
// Bloom, and compare/persons-changes.mjs tells which. `restore` puts back only what the AI changed, and
// refuses when the person has changed the same book since.
//
// Two AIs can work in one collection at the same time, each on its own books. A book that another running AI has locked
// is left out: the snapshot has it as the snapshot before did. See findOthersBooks.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { looksLikeBook, readInstanceId } from "../compare/book-folders.mjs";
import { whatPersonChanged } from "../compare/persons-changes.mjs";
import {
    isNeverSaved,
    isWrittenByBloom,
    unitOf,
} from "../lib/collection-files.mjs";
import {
    hintOnQuotes,
    isInside,
    isMainProgram,
    realFolderOf,
    ToolError,
} from "../lib/command.mjs";
import { runThroughBloom } from "../lib/sandbox.mjs";
import { findLocks, samePath, storesRoot } from "./locks.mjs";

const kUsage = `Keeps copies of a Bloom collection so that changes can be undone.

  node snapshot.mjs take <collection> "<what is about to happen>"
      Before you change anything. Whatever changed since the last snapshot is recorded as not
      yours: it is the person's own work, or Bloom's.
  node snapshot.mjs done <collection> "<what you did>" [--except <book>]... [--only <book>]...
      After each stage of your work. Whatever changed since the last snapshot is recorded as your
      work, so that restore may undo it. Name with --except a book that the person changed meanwhile,
      or with --only those that you changed. Saves nothing when none of those has changed.
  node snapshot.mjs list <collection>
  node snapshot.mjs changed <collection> [<snapshot>]
      Which books and files differ now from that snapshot (the latest one if you name none).
  node snapshot.mjs restore <collection> <snapshot> [<book or book/file>]... [--dry-run]
          [--overwrite-later-edits]
      Puts back what you changed after that snapshot. It refuses, and changes nothing, when the
      person has edited one of those books since. What Bloom does to a book by itself does not
      count: laying out pages, making the front and back pages, naming the folder after the title.
  node snapshot.mjs where <collection>
      Where the copies are kept and how much disk space they use.

<collection> is the folder that holds the .bloomCollection file. <snapshot> is a number from list, or
"latest". Options: --json; --moved-from <old folder> when the collection was moved and is not
recognised; --chat <id>, see below.

What a chat in Bloom's AI Helper did is that chat's. For any other chat or AI it counts like the person's edits, so
restore leaves it alone, or refuses. A book that another running AI has locked is left out of take and done. To put back the work of an earlier chat, give
restore that chat's id with --chat; list shows the ids. Exit code: 0 done, 1 failed, 2 refused in order to protect the person's edits.`;

// ---------------------------------------------------------------------------------------------
// What is saved
// ---------------------------------------------------------------------------------------------

const kCollectionFileTypes =
    /\.(bloomCollection|css|json|txt|html?|png|jpe?g|svg|xml)$/i;
const kCollectionFolders = /^(Allowed Words|Sample Texts)$/i;
const kMegabyte = 1024 * 1024;

/** Lists the files to save, and what is being left out because it is not part of the collection. */
function walkCollection(root) {
    const files = [];
    const notSaved = [];
    let bytes = 0;
    const visit = (absolute, relative) => {
        for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
            const rel = relative ? `${relative}/${entry.name}` : entry.name;
            const abs = path.join(absolute, entry.name);
            if (entry.isSymbolicLink()) {
                notSaved.push(`${rel} (a link to another place)`);
            } else if (entry.isDirectory()) {
                if (entry.name.toLowerCase() === ".git") continue;
                if (!relative) {
                    // Bloom itself skips folders whose names start with a dot.
                    if (entry.name.startsWith(".")) continue;
                    if (
                        !kCollectionFolders.test(entry.name) &&
                        !looksLikeBook(fs.readdirSync(abs))
                    ) {
                        notSaved.push(`${rel} (a folder that is not a book)`);
                        continue;
                    }
                }
                visit(abs, rel);
            } else if (entry.isFile() && !isNeverSaved(rel)) {
                if (!relative && !kCollectionFileTypes.test(entry.name)) {
                    notSaved.push(`${rel} (a file beside the books)`);
                    continue;
                }
                files.push(rel);
                bytes += fs.statSync(abs).size;
            }
        }
    };
    visit(root, "");
    return { files, notSaved, bytes };
}

/** The real folder of the collection. Throws when the folder is not a Bloom collection. */
export function findCollection(given) {
    let folder = path.resolve(given);
    if (
        fs.existsSync(folder) &&
        fs.statSync(folder).isFile() &&
        /\.bloomCollection$/i.test(folder)
    )
        folder = path.dirname(folder);
    if (!fs.existsSync(folder))
        throw new ToolError(
            `There is no folder at ${folder}.${hintOnQuotes(folder)}`,
        );
    folder = fs.realpathSync.native(folder);
    // Set when Bloom runs us for an AI in a sandbox, since we can write where that AI cannot.
    const only = process.env.CONNECT_MY_AI_ONLY_COLLECTION;
    if (only && !samePath(folder, fs.realpathSync.native(only)))
        throw new ToolError(
            `You may only keep copies of the collection that Bloom has open, ${only}, and not of ${folder}.`,
        );
    if (!collectionFile(folder)) {
        const parent = path.dirname(folder);
        const hint = collectionFile(parent)
            ? ` It is a book in the collection ${parent}, so use that folder.`
            : "";
        throw new ToolError(
            `${folder} has no .bloomCollection file, so it is not a Bloom collection.${hint}`,
        );
    }
    return folder;
}

function collectionFile(folder) {
    const name = fs
        .readdirSync(folder)
        .find((n) => /\.bloomCollection$/i.test(n));
    return name && path.join(folder, name);
}

/** The id that Bloom gives a collection. Collections made by older Blooms have none. */
function collectionId(folder) {
    const text = fs.readFileSync(collectionFile(folder), "utf8");
    return (
        text.match(/<CollectionId>\s*([^<\s]+)\s*<\/CollectionId>/)?.[1] ?? ""
    );
}

// ---------------------------------------------------------------------------------------------
// Where the copies are kept
// ---------------------------------------------------------------------------------------------

function readStores() {
    const root = storesRoot();
    if (!fs.existsSync(root)) return [];
    return fs
        .readdirSync(root)
        .map((name) => path.join(root, name))
        .filter((folder) => fs.existsSync(path.join(folder, "collection.json")))
        .map((folder) => ({
            folder,
            ...JSON.parse(
                fs.readFileSync(path.join(folder, "collection.json"), "utf8"),
            ),
        }));
}

function writeStoreInfo(store) {
    const { collection, id } = store;
    fs.writeFileSync(
        path.join(store.folder, "collection.json"),
        JSON.stringify({ collection, id }, null, 2),
    );
}

/** Whether a folder is in the computer's folder for temporary files, as the scratch copies of a test are. */
const isTemporary = (folder) =>
    isInside(folder, fs.realpathSync.native(os.tmpdir()));

/**
 * Finds the copies kept for a collection. The folder path is the main key. When the collection has
 * been renamed or moved, its CollectionId finds it; but a copy of a collection has the same id as
 * the original, so the id counts only when the old folder is gone (and its drive is present, so
 * that an unplugged drive is not mistaken for a move).
 */
function findStore(collection, movedFrom, notes) {
    const stores = readStores();
    const byPath = stores.find((s) => samePath(s.collection, collection));
    if (byPath && !movedFrom) return byPath;
    const id = collectionId(collection);
    const isGone = (s) =>
        fs.existsSync(path.parse(s.collection).root) &&
        !fs.existsSync(s.collection);
    let moved;
    if (movedFrom) {
        const old = path.resolve(movedFrom);
        moved = stores.find((s) => samePath(s.collection, old));
        if (!moved) throw new ToolError(`There are no snapshots for ${old}`);
        if (byPath)
            throw new ToolError(
                `${collection} already has snapshots of its own`,
            );
        if (!isGone(moved))
            throw new ToolError(
                `${old} is still there, so its snapshots stay with it`,
            );
    } else {
        const candidates = stores.filter((s) => id && s.id === id && isGone(s));
        if (candidates.length === 1) moved = candidates[0];
    }
    if (moved) {
        notes.push(
            `This collection was at ${moved.collection}. Its earlier snapshots are kept.`,
        );
        moved.collection = collection;
        writeStoreInfo(moved);
        return moved;
    }
    // Only those that may be this collection under another path. An id tells; older collections have none.
    const lost = stores.filter(
        (s) =>
            isGone(s) &&
            (isTemporary(collection) || !isTemporary(s.collection)) &&
            (s.id ?? "") === id,
    );
    if (lost.length)
        notes.push(
            "There are snapshots of a collection that is no longer where it was, and it may be this one. If so, " +
                `use --moved-from: ${lost.map((s) => s.collection).join("; ")}`,
        );
    return undefined;
}

// Text is kept exactly as it is (no line-ending changes), long paths work, and Git never starts
// housekeeping of its own. Files over 1 MB are nearly all pictures, sound and video that are already
// compressed, so they are stored as they are.
const kGitSettings = `[core]
	hooksPath = /dev/null
	repositoryformatversion = 0
	bare = false
	autocrlf = false
	safecrlf = false
	longpaths = true
	quotepath = false
	precomposeunicode = true
	symlinks = false
	filemode = false
	fsyncMethod = batch
	bigFileThreshold = 1m
	preloadindex = true
	fscache = true
	ignorecase = ${process.platform !== "linux"}
[pack]
	compression = 0
[gc]
	auto = 0
[maintenance]
	auto = false
`;
// This outranks any .gitattributes file inside a book, so bytes are always kept as they are.
const kGitAttributes = "* -text -filter -ident -diff\n";

/**
 * Puts Git's settings for a store back as we want them. Git runs the commands that its settings name. Bloom starts us
 * outside of the sandbox that an AI can be in, and that AI may write in the store.
 */
function writeGitSettings(gitDir) {
    if (
        !isInside(
            fs.realpathSync.native(gitDir),
            fs.realpathSync.native(storesRoot()),
        )
    )
        throw new ToolError(
            `The kept copies are not in ${gitDir}, but a link to another place is.`,
        );
    for (const [name, content] of [
        ["config", kGitSettings],
        ["info/attributes", kGitAttributes],
    ]) {
        const file = path.join(gitDir, name);
        if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content)
            continue;
        fs.rmSync(file, { force: true });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }
}

// The first snapshot of a big collection is much faster when smaller pictures are left as they are
// too. Later snapshots hold mostly pages, which are worth compressing.
const kFirstSnapshotThreshold = "core.bigFileThreshold=32k";

function createStore(collection) {
    const name = path
        .basename(collection)
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .slice(0, 30);
    const folder = path.join(
        storesRoot(),
        `${name}-${crypto.randomBytes(3).toString("hex")}`,
    );
    if (isInside(folder, collection))
        throw new ToolError(
            `The copies cannot be kept inside the collection (${folder})`,
        );
    fs.mkdirSync(folder, { recursive: true });
    const store = { folder, collection, id: collectionId(collection) };
    const gitDir = path.join(folder, "git");
    runGit(["init", "--quiet", "--bare", gitDir], { gitDir: undefined });
    writeGitSettings(gitDir);
    // Last, because a folder without this file is not looked at: an interrupted start is ignored.
    writeStoreInfo(store);
    return store;
}

// ---------------------------------------------------------------------------------------------
// Git
// ---------------------------------------------------------------------------------------------

/** The Git that came with Bloom, which stands beside this package, or else the one on this computer. */
// Why not LibGit2Sharp: see kGit in build/get-ai-helper-programs.mjs.
const kGit =
    process.env.CONNECT_MY_AI_GIT ??
    // An installed Bloom, and a developer's.
    ["../../../git/git.exe", "../../../DistFiles/git/git.exe"]
        .map((relative) => fileURLToPath(new URL(relative, import.meta.url)))
        .find((file) => fs.existsSync(file)) ??
    "git";

const kNoGit =
    "Git, the free program that keeps the copies, is not installed on this computer. Nothing was " +
    'saved, so do not change any books yet. Say to the person: "Before I change your books I want ' +
    "to be able to put everything back. For that I need a free program called Git for Windows, from " +
    'https://git-scm.com/downloads/win. May I install it, or would you like to?"';

/** Runs git with none of the person's own Git settings, and returns its output as a string. */
function runGit(args, { gitDir, workTree, indexFile, input, binary } = {}) {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
    Object.assign(env, {
        GIT_CONFIG_NOSYSTEM: "1",
        // Git understands this name on Windows too, but not Node's os.devNull there.
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_LITERAL_PATHSPECS: "1",
        GIT_AUTHOR_NAME: "Bloom snapshot",
        GIT_AUTHOR_EMAIL: "snapshot@localhost",
        GIT_COMMITTER_NAME: "Bloom snapshot",
        GIT_COMMITTER_EMAIL: "snapshot@localhost",
        LC_ALL: "C",
    });
    // Passing both folders in the environment is what keeps a .git file out of the collection.
    if (gitDir) {
        writeGitSettings(gitDir);
        env.GIT_DIR = gitDir;
        // Otherwise a file in the store could name another folder with other settings.
        env.GIT_COMMON_DIR = gitDir;
    }
    if (workTree) env.GIT_WORK_TREE = workTree;
    if (indexFile) env.GIT_INDEX_FILE = indexFile;
    const result = spawnSync(kGit, args, {
        env,
        input,
        cwd: workTree ?? os.tmpdir(),
        maxBuffer: 4096 * kMegabyte,
        windowsHide: true,
    });
    if (result.error?.code === "ENOENT") throw new ToolError(kNoGit);
    if (result.error) throw result.error;
    if (result.status !== 0) {
        const message = result.stderr.toString("utf8").trim();
        if (/index\.lock/.test(message))
            throw new ToolError(
                "Another snapshot command is running on this collection, or one was interrupted. " +
                    `If none is running, delete the .lock file named here and try again: ${message}`,
            );
        if (
            /unable to index file|Permission denied|failed to insert|could not open/i.test(
                message,
            )
        )
            throw new ToolError(
                `A file could not be read, probably because Bloom or another program has it open. Close it and try again. ${message}`,
            );
        throw new ToolError(`git ${args[0]} failed: ${message}`);
    }
    return binary ? result.stdout : result.stdout.toString("utf8");
}

/** One collection and the copies kept for it. */
class Snapshots {
    /** @param chat the conversation of Bloom's AI Helper that the caller belongs to, or undefined */
    constructor(collection, store, notes, chat) {
        // Bloom sets this for the AI of its AI Helper.
        const callersChat = process.env.CONNECT_MY_AI_CHAT;
        // Whose work the caller asks about, and to whom new snapshots belong.
        this.chat = chat ?? callersChat;
        this.owner = callersChat ?? chat;
        this.collection = collection;
        this.store = store;
        this.notes = notes;
        this.gitDir = path.join(store.folder, "git");
        this.knownFiles = new Map();
    }

    git(args, options = {}) {
        return runGit(args, {
            gitDir: this.gitDir,
            workTree: this.collection,
            ...options,
        });
    }

    /** Every snapshot, oldest first, numbered from 1. */
    all() {
        if (!this.git(["for-each-ref", "refs/heads/snapshots"])) return [];
        const out = this.git([
            "log",
            "--reverse",
            "--format=%H%x00%T%x00%cI%x00%B%x00%x01",
            "refs/heads/snapshots",
            "--",
        ]);
        return out
            .split("\x01")
            .map((record) => record.replace(/^\n/, ""))
            .filter(Boolean)
            .map((record, index) => {
                const [sha, tree, when, body] = record.split("\0");
                const [, kind, description, chat] = body.match(
                    /^(\w+): ([\s\S]*?)(?:\n\nChat: (\S+))?\s*$/,
                );
                return {
                    number: index + 1,
                    sha,
                    tree,
                    when,
                    kind,
                    description,
                    chat,
                };
            });
    }

    find(name) {
        const all = this.all();
        if (!all.length)
            throw new ToolError(
                "There are no snapshots of this collection yet",
            );
        const found =
            name === "latest"
                ? all.at(-1)
                : all.find((s) => String(s.number) === String(name));
        if (!found)
            throw new ToolError(
                `There is no snapshot ${name}. There are ${all.length}; see: snapshot.mjs list "${this.collection}"`,
            );
        return found;
    }

    /** Stores the collection's files as they are now, and returns the id of that state. */
    storeCurrentState() {
        const { files, notSaved, bytes } = walkCollection(this.collection);
        this.notSaved = notSaved;
        const known = new Set(
            this.git(["ls-files", "-z"]).split("\0").filter(Boolean),
        );
        const present = new Set(files);
        if (!known.size) this.checkDiskSpace(bytes);
        const gone = [...known].filter((f) => !present.has(f));
        const list = (paths) =>
            Buffer.from(paths.map((p) => p + "\0").join(""), "utf8");
        // Removals go first, so that a file that became a folder (or changed case) is not in the way.
        if (gone.length)
            this.git(["update-index", "--force-remove", "-z", "--stdin"], {
                input: list(gone),
            });
        const speedUp = known.size ? [] : ["-c", kFirstSnapshotThreshold];
        this.git(
            [...speedUp, "update-index", "--add", "--replace", "-z", "--stdin"],
            {
                input: list(files),
            },
        );
        return this.git(["write-tree"]).trim();
    }

    checkDiskSpace(bytes) {
        const { bavail, bsize } = fs.statfsSync(this.store.folder);
        const free = Number(bavail) * Number(bsize);
        if (free < bytes + 500 * kMegabyte)
            throw new ToolError(
                `The first snapshot may need ${inMegabytes(bytes)}, and the drive that holds ${this.store.folder} has only ${inMegabytes(free)} free. Nothing was saved.`,
            );
    }

    commit(tree, kind, description) {
        const parent = this.all().at(-1);
        let message = `${kind}: ${description.replaceAll("\0", " ").trim()}`;
        if (this.owner) message += `\n\nChat: ${this.owner}`;
        const args = ["commit-tree", tree, "-F", "-"];
        if (parent) args.push("-p", parent.sha);
        const sha = this.git(args, {
            input: Buffer.from(message, "utf8"),
        }).trim();
        this.git(["update-ref", "refs/heads/snapshots", sha]);
        return {
            number: (parent?.number ?? 0) + 1,
            sha,
            tree,
            kind,
            description,
        };
    }

    /** The files that differ between two states: [{ status: "added"|"removed"|"changed", path }]. */
    diff(fromTree, toTree) {
        return this.diffs([[fromTree, toTree]])[0];
    }

    /**
     * The changes between the two states of each pair, in one run of Git, since starting Git takes
     * longer than the comparing.
     */
    diffs(pairs) {
        const out = this.git(
            [
                "diff-tree",
                "-r",
                "-z",
                "--no-renames",
                "--name-status",
                "--stdin",
            ],
            { input: pairs.map((pair) => pair.join(" ") + "\n").join("") },
        );
        const names = { A: "added", D: "removed" };
        const all = [];
        let position = 0;
        const readTo = (end) => {
            const start = position;
            position = out.indexOf(end, start) + 1;
            return out.slice(start, position - 1);
        };
        while (position < out.length) {
            // Git writes the two states on a line before the changes between them.
            if (/^[0-9a-f]{40}/.test(out.slice(position, position + 40))) {
                readTo("\n");
                all.push([]);
                continue;
            }
            const status = names[readTo("\0")] ?? "changed";
            all.at(-1).push({ status, path: readTo("\0") });
        }
        return all;
    }

    /** Every file in a state: Map of path to { sha }. */
    filesIn(tree) {
        // One command asks for the same state several times, and Git takes long to list a big collection.
        if (this.knownFiles.has(tree)) return this.knownFiles.get(tree);
        const files = new Map();
        for (const line of this.git(["ls-tree", "-r", "-z", tree]).split(
            "\0",
        )) {
            const match = line.match(/^\d+ blob (\w+)\t([\s\S]+)$/);
            if (!match) continue;
            const file = path.resolve(this.collection, match[2]);
            // We never store such a one, but whoever can write in the store can.
            if (!isInside(file, this.collection))
                throw new ToolError(
                    `The kept copies in ${this.store.folder} are damaged: they have a file outside of the collection, ${match[2]}`,
                );
            files.set(match[2], { sha: match[1] });
        }
        this.knownFiles.set(tree, files);
        return files;
    }

    /**
     * The sizes of stored files: Map of sha to a number of bytes. Git opens every one of them for this, which can
     * take a minute for a big collection that it has not read lately. So ask only when a size is needed.
     */
    sizesOf(shas) {
        const lines = this.git(
            ["cat-file", "--batch-check=%(objectname) %(objectsize)"],
            { input: [...new Set(shas)].map((sha) => sha + "\n").join("") },
        );
        const sizes = new Map();
        for (const line of lines.split("\n").filter(Boolean)) {
            const [sha, size] = line.split(" ");
            if (size === "missing")
                throw new ToolError(
                    `The kept copies in ${this.store.folder} are damaged: the stored file ${sha} is missing. Nothing was put back. Name single books, since others may still be whole.`,
                );
            sizes.set(sha, Number(size));
        }
        return sizes;
    }

    /** The contents of several stored files at once: Map of sha to Buffer. */
    readMany(shas) {
        const wanted = [...new Set(shas)];
        const contents = new Map();
        if (!wanted.length) return contents;
        const out = this.git(["cat-file", "--batch"], {
            input: Buffer.from(wanted.join("\n") + "\n"),
            binary: true,
        });
        let at = 0;
        for (const sha of wanted) {
            const endOfHeader = out.indexOf(10, at);
            const size = Number(
                out.toString("latin1", at, endOfHeader).split(" ")[2],
            );
            contents.set(
                sha,
                out.subarray(endOfHeader + 1, endOfHeader + 1 + size),
            );
            at = endOfHeader + 1 + size + 1;
        }
        return contents;
    }

    /** Map of book folder to bookInstanceId for a state. */
    bookIds(tree) {
        const metas = [...this.filesIn(tree)].filter(([p]) =>
            /^[^/]+\/meta\.json$/.test(p),
        );
        const contents = this.readMany(metas.map(([, f]) => f.sha));
        return new Map(
            metas.map(([p, f]) => [
                unitOf(p),
                readInstanceId(contents.get(f.sha).toString("utf8")),
            ]),
        );
    }
}

const inMegabytes = (bytes) =>
    `${Math.max(1, Math.round(bytes / kMegabyte)).toLocaleString("en-US")} MB`;

/** Opens the copies kept for a collection. Used by the comparison tool too. */
export function openSnapshots(given, { create = false, movedFrom, chat } = {}) {
    const collection = findCollection(given);
    // Checked here so that a missing Git is the first thing reported, before any folder is made.
    runGit(["--version"]);
    const notes = [];
    let store = findStore(collection, movedFrom, notes);
    if (!store) {
        if (!create)
            throw new ToolError(
                [`There are no snapshots of ${collection}.`, ...notes].join(
                    "\n",
                ),
            );
        store = createStore(collection);
    }
    return new Snapshots(collection, store, notes, chat);
}

// ---------------------------------------------------------------------------------------------
// The commands
// ---------------------------------------------------------------------------------------------

/**
 * The folders of the books that are another AI's affair, as they are called in any of the given states: those that a
 * running AI has `locked`, and those that an AI `left` in a state that no snapshot has yet. Call it when the state of
 * the files has been stored: what an AI changed before that, it had locked before that. When a snapshot of that has
 * been made, call `noteSnapshot`.
 */
function findOthersBooks(snapshots, trees) {
    const locks = findLocks(snapshots.collection, snapshots.owner);
    const others = locks.filter((l) => !l.isMine);
    const all = others.length
        ? trees.flatMap((tree) => [...snapshots.bookIds(tree)])
        : [];
    const foldersOf = (some) =>
        new Set(
            all
                .filter(([, id]) => some.some((l) => l.book === id))
                .map(([folder]) => folder),
        );
    const held = others.filter((l) => l.isHeld);
    const isFree = (l) => !l.isHeld && !held.some((h) => h.book === l.book);
    return {
        locked: foldersOf(held),
        left: foldersOf(others.filter(isFree)),
        noteSnapshot: () =>
            locks
                .filter(isFree)
                .forEach((l) => fs.rmSync(l.file, { force: true })),
    };
}

/** The state `to`, but with some books as they are in the state `from`. */
function leaveOut(snapshots, from, to, books) {
    if (!books.size) return to;
    return applyChanges(
        snapshots,
        from,
        to,
        snapshots.diff(from, to).filter((c) => !books.has(unitOf(c.path))),
    );
}

/** Groups the files that differ between two states by book: [{ book, files: [{status, path}] }]. */
function groupByBook(changes) {
    const books = new Map();
    for (const change of changes) {
        const book = unitOf(change.path);
        if (!books.has(book)) books.set(book, []);
        books.get(book).push(change);
    }
    return [...books].map(([book, files]) => ({ book, files }));
}

/**
 * The books that differ between two states, as groupByBook gives them, each with what a person changed in it,
 * such as ["text"], and onlyWrittenByBloom when Bloom alone can have made all of the changes. It reads the books.
 */
function findWhoChanged(snapshots, from, to) {
    const changes = snapshots.diff(from, to);
    const real = personsChanges(snapshots, from, to, changes);
    // A book that got a new folder is there twice, and what changed in it is told of the new one.
    const renamed = matchRenamedBooks(snapshots, from, to);
    return groupByBook(changes).map((group) => {
        const newName = [...renamed].find(([, old]) => old === group.book)?.[0];
        const what = real.get(group.book) ?? real.get(newName) ?? [];
        return { ...group, what, onlyWrittenByBloom: !what.length };
    });
}

/** What a person changed between two states, without what Bloom writes by itself. See whatPersonChanged. */
function personsChanges(snapshots, from, to, changes, isOfInterest) {
    return whatPersonChanged(
        snapshots,
        from,
        to,
        changes.filter((c) => !isWrittenByBloom(c.path)),
        isOfInterest,
    );
}

export function take(given, description, options = {}) {
    const snapshots = openSnapshots(given, { ...options, create: true });
    const previous = snapshots.all().at(-1);
    const now = snapshots.storeCurrentState();
    const others = findOthersBooks(snapshots, [previous?.tree ?? now, now]);
    // The first snapshot has everything, since without a book, it would say that the book was not there.
    const locked = previous ? others.locked : new Set();
    const tree = leaveOut(snapshots, previous?.tree, now, locked);
    const books = previous
        ? findWhoChanged(snapshots, previous.tree, tree)
        : [];
    const saved = snapshots.commit(tree, "before", description);
    others.noteSnapshot();
    return result(snapshots, {
        snapshot: saved.number,
        lockedByAnotherAi: [...locked],
        changedByOthers: books
            .filter((b) => !b.onlyWrittenByBloom)
            .map((b) => b.book),
        rewrittenByBloom: books
            .filter((b) => b.onlyWrittenByBloom)
            .map((b) => b.book),
    });
}

export function done(given, description, options = {}) {
    const snapshots = openSnapshots(given, options);
    const previous = snapshots.find("latest");
    const now = snapshots.storeCurrentState();
    const others = findOthersBooks(snapshots, [previous.tree, now]);
    const tree = leaveOut(snapshots, previous.tree, now, others.locked);
    let books = groupByBook(snapshots.diff(previous.tree, tree));
    // A book that got a new folder differs under both names, and either of them means the book.
    const renamed = [...matchRenamedBooks(snapshots, previous.tree, tree)];
    const foldersOf = (names) =>
        (names ?? [])
            .map((b) => b.replace(/[\\/]+$/, ""))
            .flatMap((b) => renamed.find((pair) => pair.includes(b)) ?? [b]);
    const only = foldersOf(options.only);
    if (only.length && !books.some((b) => only.includes(b.book)))
        return result(snapshots, {
            snapshot: previous.number,
            changedByYou: [],
            lockedByAnotherAi: [...others.locked],
            leftByAnotherAi: [],
        });
    const named = only.length
        ? books.map((b) => b.book).filter((name) => !only.includes(name))
        : foldersOf(options.except);
    for (const name of named)
        if (!books.some((b) => b.book === name))
            throw new ToolError(
                `--except ${name}: no such book has changed since snapshot ${previous.number}`,
            );
    const left = books.map((b) => b.book).filter((b) => others.left.has(b));
    const except = [...named, ...left];
    if (except.length) {
        // The books of the person and of other AIs get a snapshot of their own first, so that the next one is all yours.
        const theirs = books
            .filter((b) => except.includes(b.book))
            .flatMap((b) => b.files);
        const theirTree = applyChanges(snapshots, previous.tree, tree, theirs);
        snapshots.commit(
            theirTree,
            "person",
            `Changed by the person${left.length ? " or another AI" : ""} during: ${description}`,
        );
        books = books.filter((b) => !except.includes(b.book));
    }
    const saved = snapshots.commit(tree, "done", description);
    others.noteSnapshot();
    return result(snapshots, {
        snapshot: saved.number,
        changedByYou: books.map((b) => b.book),
        lockedByAnotherAi: [...others.locked],
        leftByAnotherAi: left,
    });
}

/** The state `from` with only the given changes on the way to `to` applied. */
function applyChanges(snapshots, from, to, changes) {
    const files = snapshots.filesIn(to);
    const lines = changes.map(({ status, path: p }) =>
        status === "removed"
            ? `0 ${"0".repeat(40)}\t${p}`
            : `100644 ${files.get(p).sha}\t${p}`,
    );
    // A list of its own, because the main one remembers which files on disk it has already read.
    const indexFile = path.join(snapshots.gitDir, "partial-index");
    snapshots.git(["read-tree", from], { indexFile });
    snapshots.git(["update-index", "-z", "--index-info"], {
        indexFile,
        input: Buffer.from(lines.map((l) => l + "\0").join(""), "utf8"),
    });
    return snapshots.git(["write-tree"], { indexFile }).trim();
}

export function list(given, options = {}) {
    const snapshots = openSnapshots(given, options);
    const all = snapshots.all();
    const changes = snapshots.diffs(
        all.slice(1).map((s, i) => [all[i].tree, s.tree]),
    );
    const rows = all.map((s, i) => ({
        snapshot: s.number,
        when: s.when,
        kind: s.kind,
        // Whether another AI recorded it than the one of the conversation that the caller asks about.
        byOther: s.chat !== snapshots.chat,
        chat: s.chat,
        description: s.description,
        booksChanged: i ? groupByBook(changes[i - 1]).length : 0,
    }));
    return result(snapshots, { snapshots: rows });
}

export function changed(given, since = "latest", options = {}) {
    const snapshots = openSnapshots(given, options);
    const from = snapshots.find(since);
    const now = snapshots.storeCurrentState();
    return result(snapshots, {
        since: from.number,
        books: findWhoChanged(snapshots, from.tree, now),
    });
}

/**
 * Puts back the state of a snapshot, for the books that the AI changed after it. See the top of
 * this file for how it tells the AI's changes from the person's.
 */
export function restore(given, name, only = [], options = {}) {
    const snapshots = openSnapshots(given, options);
    const target = snapshots.find(name);
    const all = snapshots.all();
    const now = snapshots.storeCurrentState();

    // Follow a book whose folder was renamed after the snapshot, so that putting back the old
    // folder does not leave two copies of one book.
    const sameBook = matchRenamedBooks(snapshots, target.tree, now);
    // It may have had other names in between.
    const since = all.slice(target.number);
    const names = new Map([
        ...since.flatMap((s) => [
            ...matchRenamedBooks(snapshots, target.tree, s.tree),
        ]),
        ...sameBook,
    ]);
    const bookOf = (p) => names.get(unitOf(p)) ?? unitOf(p);

    // Who changed each book after the target snapshot?
    const byAi = new Set();
    const others = [];
    const states = [target.tree, ...since.map((s) => s.tree), now];
    const steps = states.slice(1).map((to, i) => [states[i], to]);
    snapshots.diffs(steps).forEach((changes, i) => {
        const snapshot = since[i]; // None holds what has changed after the latest one.
        const isByAi =
            snapshot?.kind === "done" || snapshot?.kind === "restored";
        if (isByAi && snapshot.chat === snapshots.chat) {
            changes.forEach((c) => byAi.add(bookOf(c.path)));
            return;
        }
        const [from, to] = steps[i];
        const when = snapshot
            ? `between snapshots ${snapshot.number - 1} and ${snapshot.number}`
            : `after snapshot ${all.length}, the latest one`;
        others.push({ from, to, changes, when });
    });

    // What would have to change on disk?
    // A book may be named by its folder's path too, as the other tools take it.
    const wanted = only.map((o) =>
        (path.isAbsolute(o) ? path.relative(snapshots.collection, o) : o)
            .replaceAll("\\", "/")
            .replace(/\/+$/, ""),
    );
    const isWanted = (p) =>
        wanted.length
            ? wanted.some(
                  (w) =>
                      p === w ||
                      p.startsWith(w + "/") ||
                      (!w.includes("/") && bookOf(p) === bookOf(w)),
              )
            : byAi.has(bookOf(p));
    const everything = snapshots.diff(now, target.tree);
    const plan = everything.filter((c) => isWanted(c.path));
    for (const w of wanted)
        if (
            !plan.some(
                (c) =>
                    c.path === w ||
                    c.path.startsWith(w + "/") ||
                    bookOf(c.path) === bookOf(w),
            )
        ) {
            const exists = [...snapshots.filesIn(target.tree).keys()].some(
                (p) => p === w || p.startsWith(w + "/"),
            );
            if (!exists)
                throw new ToolError(
                    `Snapshot ${target.number} has nothing called "${w}", and nothing by that name was added since`,
                );
        }

    const books = groupByBook(plan);
    const othersBooks = findOthersBooks(snapshots, [all.at(-1).tree, now]);
    const locked = books
        .map((b) => b.book)
        .filter((name) => othersBooks.locked.has(name));
    if (locked.length)
        throw new ToolError(
            `Nothing was put back, because another AI is changing ${locked.map((name) => `"${name}"`).join(", ")} at this moment. Try again when it has finished.`,
        );
    const inTheWay = findPersonsWork(
        snapshots,
        others,
        new Set(books.map((b) => bookOf(b.book))),
        bookOf,
    );
    const leftAlone = [
        ...new Set(
            everything
                .filter((c) => !isWanted(c.path))
                .map((c) => unitOf(c.path)),
        ),
    ];
    const summary = {
        snapshot: target.number,
        restored: books.map(({ book, files }) => ({
            book,
            files: files.length,
        })),
        leftAlone,
        inTheWay,
    };
    if (inTheWay.length && !options.overwriteLaterEdits)
        return result(snapshots, { ...summary, restored: [], refused: true });
    if (options.dryRun) return result(snapshots, { ...summary, dryRun: true });
    if (!plan.length) return result(snapshots, summary);

    // Everything as it is now is saved first, so a restore can itself be undone.
    const saved = leaveOut(snapshots, all.at(-1).tree, now, othersBooks.locked);
    const before = snapshots.commit(
        saved,
        "before",
        `Going back to snapshot ${target.number}`,
    );
    othersBooks.noteSnapshot();
    checkForLinks(snapshots.collection, plan);
    keepBloomsOwnFiles(snapshots.collection, sameBook, plan);
    writeFiles(snapshots, target.tree, plan);

    const after = snapshots.storeCurrentState();
    const failed = snapshots
        .diff(after, target.tree)
        .filter((c) => isWanted(c.path));
    // What anybody else changed in the meantime is not in it, since we did not do that.
    const ours = snapshots.diff(saved, after).filter((c) => isWanted(c.path));
    snapshots.commit(
        applyChanges(snapshots, saved, after, ours),
        "restored",
        `Went back to snapshot ${target.number}`,
    );
    if (failed.length)
        throw new ToolError(
            `${plural(failed.length, "file")} could not be put back, probably because Bloom or another program has them open. Close Bloom and run the same command again. The first: ${failed
                .slice(0, 5)
                .map((c) => c.path)
                .join("; ")}`,
        );
    return result(snapshots, { ...summary, undoThisWith: before.number });
}

/**
 * Which of the books a person changed in the given stretches of time, that is, between two states that
 * the AI had no part in: [{ book, when, what }]. `bookOf` gives the first name of a book that was renamed.
 */
function findPersonsWork(snapshots, stretches, books, bookOf) {
    const found = new Map();
    for (const { from, to, changes, when } of stretches) {
        const isOfInterest = (name) => books.has(bookOf(name));
        for (const [name, what] of personsChanges(
            snapshots,
            from,
            to,
            changes,
            isOfInterest,
        ))
            if (!found.has(bookOf(name)))
                found.set(bookOf(name), { book: bookOf(name), when, what });
    }
    return [...found.values()];
}

/** Map from a book's folder name now to its folder name in the older state, when it was renamed. */
function matchRenamedBooks(snapshots, oldTree, newTree) {
    const before = snapshots.bookIds(oldTree);
    const after = snapshots.bookIds(newTree);
    const renamed = new Map();
    for (const [oldFolder, id] of before) {
        if (!id || after.has(oldFolder)) continue;
        for (const [newFolder, newId] of after)
            if (newId === id && !before.has(newFolder))
                renamed.set(newFolder, oldFolder);
    }
    return renamed;
}

/** Refuses to go on when a folder of the collection is a link, because we would then change files somewhere else. */
function checkForLinks(root, plan) {
    for (const folder of new Set(plan.map((c) => path.dirname(c.path))))
        if (!isInside(realFolderOf(path.join(root, folder, "x")), root))
            throw new ToolError(
                `Nothing was put back, because ${folder} is a link to a folder outside of the collection.`,
            );
}

/**
 * When a renamed book goes back to its old folder, its history and Team Collection status are in no
 * snapshot, so they are copied across before the newer folder is deleted.
 */
function keepBloomsOwnFiles(root, renamed, plan) {
    for (const [newFolder, oldFolder] of renamed) {
        if (
            !plan.some(
                (c) => c.status === "removed" && unitOf(c.path) === newFolder,
            )
        )
            continue;
        for (const entry of fs.readdirSync(path.join(root, newFolder), {
            withFileTypes: true,
        })) {
            if (!entry.isFile() || !isNeverSaved(`${newFolder}/${entry.name}`))
                continue;
            fs.mkdirSync(path.join(root, oldFolder), { recursive: true });
            fs.copyFileSync(
                path.join(root, newFolder, entry.name),
                path.join(root, oldFolder, entry.name),
            );
        }
    }
}

/** Makes the planned files on disk match a stored state. */
function writeFiles(snapshots, tree, plan) {
    const root = snapshots.collection;
    const inTree = snapshots.filesIn(tree);
    const toWrite = plan.map((c) => c.path).filter((p) => inTree.has(p));
    // Before anything on disk changes, because this finds out whether a stored file is missing.
    const sizes = snapshots.sizesOf(toWrite.map((p) => inTree.get(p).sha));
    // Deletions go first, so that a file whose name changed only in case is not deleted afterwards.
    for (const { path: p } of plan.filter((c) => c.status === "removed")) {
        try {
            fs.rmSync(path.join(root, p), { force: true, maxRetries: 3 });
        } catch {
            continue; // The caller compares the result with the snapshot and reports this file.
        }
        // Remove folders that this leaves empty, but never the collection itself.
        for (
            let dir = path.posix.dirname(p);
            dir !== ".";
            dir = path.posix.dirname(dir)
        ) {
            const abs = path.join(root, dir);
            if (!fs.existsSync(abs) || !removeIfNothingIsLeft(abs, dir)) break;
        }
    }
    // A few at a time, because all of a big collection's media would not fit in memory.
    let batch = [];
    let batchBytes = 0;
    const flush = () => {
        const contents = snapshots.readMany(
            batch.map((p) => inTree.get(p).sha),
        );
        for (const p of batch) {
            const abs = path.join(root, p);
            const temporary = `${abs}.restoring.tmp`;
            try {
                fs.mkdirSync(path.dirname(abs), { recursive: true });
                // Writing beside the file and then renaming means that it is never half written.
                fs.writeFileSync(temporary, contents.get(inTree.get(p).sha));
                // Windows will not replace a file that is marked read-only.
                if (fs.existsSync(abs)) fs.chmodSync(abs, 0o666);
                fs.renameSync(temporary, abs);
            } catch {
                fs.rmSync(temporary, { force: true }); // Reported by the caller, as above.
            }
        }
        batch = [];
        batchBytes = 0;
    };
    for (const p of toWrite) {
        batch.push(p);
        batchBytes += sizes.get(inTree.get(p).sha);
        if (batchBytes > 200 * kMegabyte) flush();
    }
    if (batch.length) flush();
}

/** Whether a folder holds no files, or only files that Bloom keeps for itself. */
function isNothingLeft(folder, relative) {
    return fs.readdirSync(folder, { withFileTypes: true }).every((e) => {
        const rel = `${relative}/${e.name}`;
        return e.isDirectory()
            ? isNothingLeft(path.join(folder, e.name), rel)
            : e.isFile() && isNeverSaved(rel);
    });
}

/** Deletes a folder if nothing is left in it. */
function removeIfNothingIsLeft(folder, relative) {
    if (!isNothingLeft(folder, relative)) return false;
    fs.rmSync(folder, { recursive: true, force: true });
    return true;
}

export function where(given, options = {}) {
    const snapshots = openSnapshots(given, options);
    let bytes = 0;
    for (const entry of fs.readdirSync(snapshots.store.folder, {
        recursive: true,
        withFileTypes: true,
    }))
        if (entry.isFile())
            bytes += fs.statSync(
                path.join(entry.parentPath ?? entry.path, entry.name),
            ).size;
    return result(snapshots, {
        folder: snapshots.store.folder,
        megabytes: Math.round(bytes / kMegabyte),
        snapshots: snapshots.all().length,
    });
}

function result(snapshots, details) {
    return {
        collection: snapshots.collection,
        ...details,
        notes: snapshots.notes,
        notSaved: snapshots.notSaved ?? [],
    };
}

// ---------------------------------------------------------------------------------------------
// The command line
// ---------------------------------------------------------------------------------------------

const plural = (n, word) =>
    `${n} ${n === 1 ? word : word.replace(/\w+/g, (w) => (w === "or" ? w : `${w}s`))}`;
const kKinds = {
    before: "before a job",
    done: "done by the AI",
    person: "the person's",
    restored: "went back",
};

/** At most `max` names on indented lines. */
function lines(items, max = 30) {
    const shown = items.slice(0, max).map((i) => `  ${i}`);
    if (items.length > max)
        shown.push(
            `  ... and ${items.length - max} more (use --json to see all)`,
        );
    return shown.join("\n");
}

/** What the AI has to know about the books of another AI that are not in its snapshot. */
const describeLocked = (r) =>
    r.lockedByAnotherAi.length
        ? `\nAnother AI is changing these at this moment. Leave them alone. This snapshot does not have what it has changed since the one before:\n${lines(r.lockedByAnotherAi)}`
        : "";

const describe = {
    take: (r) =>
        `Snapshot ${r.snapshot} is saved. You can start.` +
        (r.changedByOthers.length
            ? `\n${plural(r.changedByOthers.length, "book or file")} changed since the last snapshot, recorded as the person's work:\n${lines(r.changedByOthers)}\nIf you made those changes, you forgot to run "done" for them.`
            : "") +
        (r.rewrittenByBloom.length
            ? `\nBloom itself wrote ${plural(r.rewrittenByBloom.length, "book")} anew since then, with no change by the person.`
            : "") +
        describeLocked(r),
    done: (r) =>
        `Snapshot ${r.snapshot} is saved. It records ${plural(r.changedByYou.length, "book or file")} as changed by you:\n${lines(r.changedByYou)}\nIf that is more than you changed, the person was editing too.` +
        (r.leftByAnotherAi.length
            ? `\nNot recorded as yours, because another AI had locked them before and did not record what it did. An undo of your work will not cover them, so tell the person if you changed them too:\n${lines(r.leftByAnotherAi)}`
            : "") +
        describeLocked(r),
    list: (r) =>
        r.snapshots
            .map(
                (s) =>
                    `${s.snapshot}. ${new Date(s.when).toLocaleString("sv")}  [${kKinds[s.kind]}] ${s.description}` +
                    (s.booksChanged
                        ? ` (${plural(s.booksChanged, "book or file")} changed since the one before)`
                        : "") +
                    (s.byOther && ["done", "restored"].includes(s.kind)
                        ? ` (${s.chat ? `by chat ${s.chat}` : "by another AI"})`
                        : ""),
            )
            .join("\n"),
    changed: (r) =>
        r.books.length
            ? `Since snapshot ${r.since}, ${plural(r.books.length, "book or file")} changed:\n` +
              lines(
                  r.books.map(
                      (b) =>
                          `${b.book}: ${b.files
                              .slice(0, 4)
                              .map(
                                  (f) =>
                                      `${f.path.slice(b.book.length + 1) || f.path} ${f.status}`,
                              )
                              .join(
                                  ", ",
                              )}${b.files.length > 4 ? ` and ${b.files.length - 4} more` : ""}` +
                          (b.onlyWrittenByBloom
                              ? " [only what Bloom does by itself]"
                              : ` [${b.what.join(", ")}]`),
                  ),
              )
            : `Nothing has changed since snapshot ${r.since}.`,
    restore: (r) => {
        const where = r.inTheWay.map(
            (b) => `${b.book} (${b.what.join(", ")} changed ${b.when})`,
        );
        if (r.refused)
            return (
                `Nothing was put back, because ${plural(r.inTheWay.length, "book or file")} changed after your own work:\n${lines(where)}\n` +
                'If you made those changes, run "done" and then this again. If the person did, ask them ' +
                "which version they want. To put back the other books only, name them. To replace these too, add --overwrite-later-edits."
            );
        if (!r.restored.length)
            return (
                `Nothing was put back: no change recorded as yours differs from snapshot ${r.snapshot}.` +
                (r.leftAlone.length
                    ? `\nThese did change, but not in a stage that you recorded with "done". If you changed them, run "done" and then this again:\n${lines(r.leftAlone)}`
                    : "")
            );
        return (
            `${r.dryRun ? "Would put back" : "Put back"} ${plural(r.restored.length, "book or file")} from snapshot ${r.snapshot}:\n` +
            lines(
                r.restored.map((b) => `${b.book} (${plural(b.files, "file")})`),
            ) +
            (where.length
                ? `\nThis replaces later edits in:\n${lines(where)}`
                : "") +
            (r.leftAlone.length
                ? `\nLeft alone, because only the person changed them or you did not name them:\n${lines(r.leftAlone)}`
                : "") +
            (r.dryRun
                ? ""
                : `\nThe collection as it was a moment ago is snapshot ${r.undoThisWith}. Now run "bloom.mjs refresh" for these books, so that a running Bloom does not save its older copy over them.`)
        );
    },
    where: (r) =>
        `${r.folder}\n${plural(r.snapshots, "snapshot")}, ${r.megabytes.toLocaleString("en-US")} MB`,
};

function parseArguments(argv) {
    const options = { except: [], only: [] };
    const positional = [];
    const args = [...argv];
    const valueOf = (flag) => {
        if (!args.length) throw new ToolError(`${flag} needs a value`);
        return args.shift();
    };
    while (args.length) {
        const arg = args.shift();
        if (arg === "--json") options.json = true;
        else if (arg === "--dry-run") options.dryRun = true;
        else if (arg === "--overwrite-later-edits")
            options.overwriteLaterEdits = true;
        else if (arg === "--except") options.except.push(valueOf(arg));
        else if (arg === "--only") options.only.push(valueOf(arg));
        else if (arg === "--moved-from") options.movedFrom = valueOf(arg);
        else if (arg === "--chat") options.chat = valueOf(arg);
        else if (arg.startsWith("--"))
            throw new ToolError(`Unknown option ${arg}\n\n${kUsage}`);
        else positional.push(arg);
    }
    return { positional, options };
}

/**
 * Does the work of a command when no other command is at work on the same collection. Each reads the latest snapshot
 * first and adds one at the end, so of two at the same time, one would undo what the other recorded.
 */
async function inTurn(collection, work) {
    // Only one program can have a pipe with this name, and Windows removes it when that program ends in any way.
    if (process.platform !== "win32") return work();
    const id = crypto
        .createHash("sha256")
        .update(findCollection(collection).toLowerCase())
        .digest("hex");
    const giveUpAt = Date.now() + 5 * 60 * 1000;
    for (;;) {
        const server = net.createServer();
        const error = await new Promise((resolve) => {
            server.once("error", resolve);
            server.listen(`\\\\.\\pipe\\bloom-snapshot-${id}`, () => resolve());
        });
        if (!error) {
            try {
                return work();
            } finally {
                server.close();
            }
        }
        if (error.code !== "EADDRINUSE") throw error;
        if (Date.now() > giveUpAt)
            throw new ToolError(
                "Another snapshot command has been at work on this collection for minutes. Try again later.",
            );
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
}

async function main(argv) {
    if (argv.includes("--help") || argv.includes("-h")) {
        console.log(kUsage);
        return 0;
    }
    const code = await runThroughBloom(import.meta.url);
    if (code !== undefined) return code;
    const { positional, options } = parseArguments(argv);
    const [command, collection, ...rest] = positional;
    const need = (value, what) => {
        if (!value)
            throw new ToolError(`${command} needs ${what}\n\n${kUsage}`);
        return value;
    };
    const commands = {
        take: () =>
            take(
                collection,
                need(rest[0], "a description of what is about to happen"),
                options,
            ),
        done: () =>
            done(
                collection,
                need(rest[0], "a description of what you did"),
                options,
            ),
        list: () => list(collection, options),
        changed: () => changed(collection, rest[0], options),
        restore: () =>
            restore(
                collection,
                need(rest[0], "the number of a snapshot"),
                rest.slice(1),
                options,
            ),
        where: () => where(collection, options),
    };
    if (!commands[command]) {
        console.log(kUsage);
        return command ? 1 : 0;
    }
    need(collection, "a collection folder");
    const outcome = await inTurn(collection, commands[command]);
    if (options.json) {
        console.log(JSON.stringify(outcome, null, 2));
    } else {
        for (const note of outcome.notes) console.log(`Note: ${note}`);
        console.log(describe[command](outcome));
        if (outcome.notSaved.length && command === "take")
            console.log(
                `Not saved, so do not change these:\n${lines(outcome.notSaved)}`,
            );
    }
    return outcome.refused ? 2 : 0;
}

if (isMainProgram(import.meta.url)) {
    try {
        process.exitCode = await main(process.argv.slice(2));
    } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
    }
}
