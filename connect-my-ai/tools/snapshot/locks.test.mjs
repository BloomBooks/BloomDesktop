// Two AIs at work in one collection at the same time, each on its own book.
// Run with: node --test connect-my-ai/tools/snapshot/locks.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runningPrograms } from "../lib/programs.mjs";
import { group, makeCollection, page, textBox } from "../lib/testing.mjs";
import { done, list, restore, take } from "./snapshot.mjs";

const skip = process.platform !== "win32";
const script = fileURLToPath(new URL("./snapshot.mjs", import.meta.url));
const kSidebar = { chat: "aaaa1111" };
const kOther = { chat: "bbbb2222" };

const describeProgram = (id) => ({
    id,
    started: runningPrograms().get(id).Started,
});
// It stands for the Bloom that notes the locks, and which goes on running.
const kBloom = skip ? undefined : describeProgram(process.pid);

/** A collection with the books Cat and Dog, and what the tests do in it. */
function begin(t) {
    const { root, folder, makeBook } = makeCollection(t);
    const write = (book, text) =>
        makeBook(book, { pages: [page(1, group(textBox("en", text)))] });
    const read = (book) =>
        fs
            .readFileSync(path.join(folder, book, `${book}.htm`), "utf8")
            .match(/<p>(?!My Cat)(.*?)<\/p>/)[1];
    write("Cat", "cat 0");
    write("Dog", "dog 0");
    const locks = path.join(root, "snapshots", "locks");
    /** What Bloom does when an AI, a chat or a program, locks a book. Returns what it does when the lock ends. */
    const lock = (book, { chat = null, ai = null, bloom = kBloom }) => {
        fs.mkdirSync(locks, { recursive: true });
        const file = path.join(locks, `${book} ${chat ?? ai?.id}.json`);
        const note = { collection: folder, book: `id-of-${book}`, chat, ai };
        fs.writeFileSync(file, JSON.stringify({ ...note, bloom }));
        return () =>
            fs.renameSync(file, file.replace(/\.json$/, ".ended.json"));
    };
    const notes = () => fs.readdirSync(locks);
    return { root, folder, write, read, lock, notes };
}

/** A program that stands for an AI in a terminal, and goes on until the test ends or kills it. */
async function startAi(t) {
    const program = spawn(process.execPath, [
        "-e",
        "setInterval(() => {}, 1000)",
    ]);
    await once(program, "spawn");
    const kill = async () => {
        if (program.exitCode !== null || program.signalCode) return;
        program.kill();
        await once(program, "exit");
    };
    t.after(kill);
    return { ai: describeProgram(program.pid), kill };
}

test(
    "two AIs at once: each records and undoes its own work, and only that",
    { skip },
    (t) => {
        const { folder, write, read, lock, notes } = begin(t);
        const endSidebar = lock("Cat", kSidebar);
        take(folder, "before the sidebar's job", kSidebar);
        write("Cat", "cat half");

        // The other AI begins in the middle of that.
        const endOther = lock("Dog", kOther);
        const taken = take(folder, "before the other's job", kOther);
        assert.deepEqual(taken.lockedByAnotherAi, ["Cat"]);
        assert.deepEqual(taken.changedByOthers, []);
        write("Dog", "dog half");
        write("Cat", "cat done");

        const recorded = done(folder, "the sidebar's job", kSidebar);
        assert.deepEqual(recorded.changedByYou, ["Cat"]);
        assert.deepEqual(recorded.lockedByAnotherAi, ["Dog"]);
        endSidebar();
        write("Dog", "dog done");
        assert.deepEqual(done(folder, "the other's job", kOther).changedByYou, [
            "Dog",
        ]);
        endOther();

        const undone = restore(folder, 1, [], kSidebar);
        assert.ok(!undone.refused);
        assert.deepEqual(
            undone.restored.map((b) => b.book),
            ["Cat"],
        );
        assert.deepEqual([read("Cat"), read("Dog")], ["cat 0", "dog done"]);
        restore(folder, 2, [], kOther);
        assert.deepEqual([read("Cat"), read("Dog")], ["cat 0", "dog 0"]);
        assert.deepEqual(notes(), [], "nothing is left to remember");
    },
);

test(
    "undoing while another AI is at work leaves its half of a book out too",
    { skip },
    (t) => {
        const { folder, write, read, lock } = begin(t);
        take(folder, "before", kSidebar);
        write("Cat", "cat done");
        done(folder, "the sidebar's job", kSidebar);
        lock("Dog", kOther);
        take(folder, "before the other's job", kOther);
        write("Dog", "dog half");

        restore(folder, 1, [], kSidebar);
        assert.deepEqual([read("Cat"), read("Dog")], ["cat 0", "dog half"]);

        write("Dog", "dog done");
        done(folder, "the other's job", kOther);
        assert.deepEqual(
            restore(folder, 3, [], kOther).restored.map((b) => b.book),
            ["Dog"],
        );
        assert.equal(read("Dog"), "dog 0");
    },
);

test("a book that another AI is changing is not put back", { skip }, (t) => {
    const { folder, write, read, lock } = begin(t);
    take(folder, "before", kSidebar);
    write("Cat", "cat 1");
    done(folder, "the sidebar's job", kSidebar);
    lock("Cat", kOther);
    for (const overwriteLaterEdits of [false, true])
        assert.throws(
            () => restore(folder, 1, [], { ...kSidebar, overwriteLaterEdits }),
            /another AI is changing "Cat"/,
        );
    assert.equal(read("Cat"), "cat 1");
    assert.equal(list(folder).snapshots.length, 2, "nothing was recorded");
});

test(
    "a book that another AI renames is left out under both names",
    { skip },
    (t) => {
        const { folder, lock } = begin(t);
        take(folder, "before", kSidebar);
        lock("Dog", kOther);
        fs.renameSync(path.join(folder, "Dog"), path.join(folder, "Hound"));
        const recorded = done(folder, "nothing", kSidebar);
        assert.deepEqual(recorded.changedByYou, []);
        assert.deepEqual(recorded.lockedByAnotherAi, ["Dog", "Hound"]);
        const others = done(folder, "renamed", kOther).changedByYou.sort();
        assert.deepEqual(others, ["Dog", "Hound"]);
    },
);

test("the first snapshot has every book", { skip }, (t) => {
    const { folder, write, lock } = begin(t);
    lock("Dog", kOther);
    assert.deepEqual(take(folder, "before", kSidebar).lockedByAnotherAi, []);
    write("Dog", "dog 1");
    assert.deepEqual(done(folder, "the other's job", kOther).changedByYou, [
        "Dog",
    ]);
    restore(folder, 1, [], kOther);
    assert.ok(fs.existsSync(path.join(folder, "Dog", "Dog.htm")));
});

test(
    "when an AI has crashed, the next snapshot has its book, with what the person does there",
    { skip },
    async (t) => {
        const { folder, write, read, lock, notes } = begin(t);
        take(folder, "before", kSidebar);
        const { ai, kill } = await startAi(t);
        lock("Dog", { ai });
        write("Dog", "dog half");
        const during = take(folder, "a", kSidebar);
        assert.deepEqual(during.lockedByAnotherAi, ["Dog"], "sanity check");

        await kill();
        write("Dog", "the person's");
        const after = take(folder, "b", kSidebar);
        assert.deepEqual(after.lockedByAnotherAi, []);
        assert.deepEqual(after.changedByOthers, ["Dog"]);
        assert.deepEqual(notes(), [], "its lock counts for nothing anymore");
        write("Dog", "dog 1");
        done(folder, "the sidebar's job", kSidebar);
        restore(folder, 3, [], kSidebar);
        assert.equal(read("Dog"), "the person's");
    },
);

for (const [how, end] of [
    ["crashed", ({ kill }) => kill()],
    ["gave the book back", ({ endLock }) => endLock()],
])
    for (const wasLeftOut of [true, false])
        test(
            `what an AI that ${how} left in a book is not another AI's work${wasLeftOut ? ", also when a snapshot had left it out" : ""}`,
            { skip },
            async (t) => {
                const { folder, write, read, lock } = begin(t);
                take(folder, "first", kSidebar);
                const { ai, kill } = await startAi(t);
                const endLock = lock("Dog", { ai });
                write("Dog", "dog half");
                if (wasLeftOut) take(folder, "before the job", kSidebar);
                write("Cat", "cat 1");
                await end({ kill, endLock });

                const recorded = done(folder, "the sidebar's job", kSidebar);
                assert.deepEqual(recorded.changedByYou, ["Cat"]);
                assert.deepEqual(recorded.leftByAnotherAi, ["Dog"]);
                assert.deepEqual(
                    restore(folder, 1, [], kSidebar).restored.map(
                        (b) => b.book,
                    ),
                    ["Cat"],
                );
                assert.equal(read("Dog"), "dog half");
            },
        );

test(
    "a lock counts only while the AI and its Bloom run, and not when Windows gave their ids to others",
    { skip },
    async (t) => {
        const { folder, lock } = begin(t);
        take(folder, "first", kSidebar);
        const { ai } = await startAi(t);
        const lockedWith = (who) => {
            lock("Dog", who);
            return take(folder, "x", kSidebar).lockedByAnotherAi;
        };
        const started = "2001-01-01T00:00:00";
        assert.deepEqual(lockedWith({ ai: { ...ai, started } }), []);
        assert.deepEqual(lockedWith({ ai, bloom: { ...kBloom, started } }), []);
        assert.deepEqual(lockedWith({ ai }), ["Dog"]);
    },
);

test(
    "an AI in a terminal knows its own lock from that of another AI",
    { skip },
    async (t) => {
        const { folder, write, read, lock } = begin(t);
        // The tool knows the AI by the name of its program.
        const home = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-claude-"));
        const claude = path.join(home, "claude.exe");
        fs.copyFileSync(process.execPath, claude);
        // It runs a tool for each line that it gets, and prints what the tool says as one line.
        const program = spawn(claude, [
            "-e",
            `require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
            const { stdout, stderr } = require("child_process").spawnSync(${JSON.stringify(process.execPath)}, JSON.parse(line), { encoding: "utf8" });
            console.log(JSON.stringify(stdout ? JSON.parse(stdout) : { stderr }));
        })`,
        ]);
        t.after(async () => {
            program.kill();
            await once(program, "exit");
            fs.rmSync(home, { recursive: true, maxRetries: 5 });
        });
        program.stdout.setEncoding("utf8");
        const ask = async (...args) => {
            const command = [script, ...args, "--json"];
            program.stdin.write(JSON.stringify(command) + "\n");
            let line = "";
            while (!line.endsWith("\n"))
                line += (await once(program.stdout, "data"))[0];
            return JSON.parse(line);
        };
        const { ai } = await startAi(t);

        lock("Dog", { ai: describeProgram(program.pid) });
        lock("Cat", { ai });
        await ask("take", folder, "before");
        write("Dog", "dog 1");
        write("Cat", "cat half");
        const recorded = await ask("done", folder, "the terminal's job");
        assert.deepEqual(
            recorded.changedByYou,
            ["Dog"],
            JSON.stringify(recorded),
        );
        assert.deepEqual(recorded.lockedByAnotherAi, ["Cat"]);
        await ask("restore", folder, "1");
        assert.deepEqual([read("Dog"), read("Cat")], ["dog 0", "cat half"]);
    },
);

test("an AI in a terminal does not undo a chat's work unless it names the chat", (t) => {
    const { folder, write, read } = begin(t);
    take(folder, "before", kSidebar);
    write("Cat", "cat 1");
    done(folder, "the chat's job", kSidebar);
    assert.deepEqual(restore(folder, 1).restored, []);
    assert.equal(read("Cat"), "cat 1");
    restore(folder, 1, [], kSidebar);
    assert.equal(read("Cat"), "cat 0");
});

test(
    "commands at the same moment wait for each other, and none is lost",
    { skip },
    async (t) => {
        const { folder } = begin(t);
        take(folder, "first");
        const names = ["a", "b", "c", "d"];
        const run = async (name) =>
            (
                await once(
                    spawn(process.execPath, [script, "take", folder, name]),
                    "exit",
                )
            )[0];
        assert.deepEqual(await Promise.all(names.map(run)), [0, 0, 0, 0]);
        assert.deepEqual(
            list(folder)
                .snapshots.map((s) => s.description)
                .sort(),
            [...names, "first"],
        );
    },
);
