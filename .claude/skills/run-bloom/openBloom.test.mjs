/* eslint-env node */
// Checks openBloom.mjs and openBloomSessions.mjs without starting Bloom.
//   node --test .claude/skills/run-bloom/openBloom.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
    cardIdOf,
    collectionFileIn,
    copyCollection,
    findSessionsProcess,
    parseOpenArgs,
    parseReadyLine,
    sessionNameFor,
    whileOpeningAlone,
} from "./openBloom.mjs";
import {
    chooseSession,
    importE2e,
    sessionsFolder,
    toSessionName,
} from "./openBloomSessions.mjs";

const makeFolder = (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "open-bloom-test-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    return folder;
};

test("parseOpenArgs reads each form of the command", () => {
    assert.deepEqual(parseOpenArgs(["BL-1", "--name", "a", "--fresh"]), {
        action: "open",
        source: "BL-1",
        name: "a",
        fresh: true,
        json: false,
    });
    assert.equal(parseOpenArgs(["x", "--vite-port", "5173"]).vitePort, "5173");
    assert.equal(parseOpenArgs(["--list", "--json"]).action, "list");
    const stop = parseOpenArgs(["--stop", "a"]);
    assert.deepEqual([stop.action, stop.name], ["stop", "a"]);
});

test("parseOpenArgs refuses what it cannot do", () => {
    assert.throws(() => parseOpenArgs(["--fresh"]), /collection folder/);
    assert.throws(() => parseOpenArgs(["a", "b"]), /one collection/);
    assert.throws(() => parseOpenArgs(["a", "--nmae", "b"]), /--nmae/);
    assert.throws(() => parseOpenArgs(["--stop"]), /requires a value/);
    assert.throws(() => parseOpenArgs(["a", "--vite-port", "5199"]), /5173/);
    assert.throws(() => parseOpenArgs(["a", "--name", "../b"]), /be a name/);
});

test("cardIdOf takes a card id in any case, and leaves folders alone", (t) => {
    assert.equal(cardIdOf("bl-17522"), "BL-17522");
    assert.equal(cardIdOf("C:/books/BL-17522"), undefined);
    assert.equal(cardIdOf("My Books"), undefined);
    const folder = path.join(makeFolder(t), "BL-1");
    fs.mkdirSync(folder);
    assert.equal(cardIdOf(folder), undefined);
});

test("collectionFileIn wants one .bloomCollection file", (t) => {
    const folder = makeFolder(t);
    assert.throws(() => collectionFileIn(folder), /holds 0/);
    fs.writeFileSync(path.join(folder, "Ɛ Books.bloomCollection"), "");
    assert.equal(collectionFileIn(folder), "Ɛ Books.bloomCollection");
    fs.writeFileSync(path.join(folder, "b.bloomCollection"), "");
    assert.throws(() => collectionFileIn(folder), /holds 2/);
});

test("the copy of a Team Collection has no link to the team's collection", async (t) => {
    const folder = makeFolder(t);
    const source = path.join(folder, "source");
    fs.mkdirSync(path.join(source, "Book"), { recursive: true });
    fs.writeFileSync(path.join(source, "TeamCollectionLink.txt"), "Z:\\team");
    fs.writeFileSync(path.join(source, "Book", "Book.htm"), "text");
    const { copyFolder } = await importE2e("helpers/folders.ts");
    copyCollection(source, path.join(folder, "copy"), copyFolder);
    assert.deepEqual(fs.readdirSync(path.join(folder, "copy")), ["Book"]);
    assert.ok(fs.existsSync(path.join(folder, "copy", "Book", "Book.htm")));
    assert.ok(fs.existsSync(path.join(source, "TeamCollectionLink.txt")));
});

test("toSessionName makes a usable folder name", () => {
    assert.equal(toSessionName("Adele Books"), "Adele-Books");
    assert.equal(toSessionName("../a:b?"), "a-b");
    assert.equal(toSessionName("x".repeat(60)).length, 40);
});

test("sessionNameFor refuses a collection whose name leaves no session name", (t) => {
    const source = makeFolder(t);
    const file = path.join(source, "📚.bloomCollection");
    fs.writeFileSync(file, "");
    assert.throws(() => sessionNameFor({ source }), /Give one with --name/);
    assert.equal(sessionNameFor({ source, name: "books" }), "books");
    fs.renameSync(file, path.join(source, "My Books.bloomCollection"));
    assert.equal(sessionNameFor({ source }), "My-Books");
});

test("two opens of one session, in any case, take turns, and another session's does not wait", async (t) => {
    const folder = makeFolder(t);
    const events = [];
    let finishFirst;
    const open = (label, name, action) =>
        whileOpeningAlone(
            name,
            () => true,
            async () => {
                events.push(`${label} starts`);
                await action?.();
                events.push(`${label} ends`);
            },
            folder,
        );
    let first;
    await new Promise((started) => {
        first = open("first", "Demo", () => {
            started();
            return new Promise((resolve) => (finishFirst = resolve));
        });
    });
    const second = open("second", "demo");
    await open("other", "Other");
    assert.deepEqual(events, ["first starts", "other starts", "other ends"]);
    finishFirst();
    await Promise.all([first, second]);
    assert.deepEqual(events.slice(3), [
        "first ends",
        "second starts",
        "second ends",
    ]);
    assert.deepEqual(fs.readdirSync(folder), []);
});

test("an open that fails lets the next one start", async (t) => {
    const folder = makeFolder(t);
    const fail = () => Promise.reject(new Error("no Bloom"));
    await assert.rejects(
        whileOpeningAlone("a", () => true, fail, folder),
        /no Bloom/,
    );
    assert.equal(
        await whileOpeningAlone(
            "a",
            () => true,
            async () => "open",
            folder,
        ),
        "open",
    );
});

test("each worktree keeps its open Blooms in a folder of its own", () => {
    assert.notEqual(sessionsFolder("D:/bloom/a"), sessionsFolder("D:/bloom/b"));
    assert.equal(sessionsFolder("D:/bloom/a"), sessionsFolder("d:\\Bloom\\A"));
});

test("chooseSession needs a name only when several Blooms are open", () => {
    const a = { name: "a" };
    const b = { name: "b" };
    assert.equal(chooseSession([a]), a);
    assert.equal(chooseSession([a, b], "b"), b);
    assert.equal(chooseSession([a, b], "B"), b);
    assert.throws(() => chooseSession([a, b]), /--name. Open: a, b/);
    assert.throws(() => chooseSession([a], "c"), /"c". Open: a/);
    assert.throws(() => chooseSession([]), /no open Bloom/);
});

test("parseReadyLine finds Bloom's ports among the rest of its output", () => {
    assert.equal(
        parseReadyLine("starting\nBLOOM_AUTOMATION_READY {"),
        undefined,
    );
    assert.deepEqual(
        parseReadyLine(
            'a\r\nBLOOM_AUTOMATION_READY {"processId":7,"httpPort":8092,"cdpPort":8094}\r\nb',
        ),
        { processId: 7, httpPort: 8092, cdpPort: 8094 },
    );
});

// What stands in for a Bloom that keeps its settings in `userSettingsFolder`.
const serveInstanceInfo = async (t, info) => {
    const server = http.createServer((_, response) =>
        response.end(JSON.stringify(info)),
    );
    await new Promise((resolve) => server.listen(0, "localhost", resolve));
    t.after(() => server.close());
    return server.address().port;
};

test("the process to stop is the one that answers with the session's settings folder", async (t) => {
    const httpPort = await serveInstanceInfo(t, {
        processId: 77,
        userSettingsFolder: "c:\\t\\A\\settings",
    });
    const session = {
        httpPort,
        processId: 5,
        settingsDir: "C:\\t\\a\\settings",
    };
    assert.equal(await findSessionsProcess(session, {}), 77);
});

test("another Bloom on the session's old port, or another program with its old process id, is not stopped", async (t) => {
    const httpPort = await serveInstanceInfo(t, {
        processId: 77,
        userSettingsFolder: "C:\\t\\other\\settings",
    });
    const launch = await importE2e("fixtures/launchBloom.ts");
    const session = {
        httpPort,
        processId: process.pid,
        settingsDir: "C:\\t\\a\\settings",
    };
    assert.ok(launch.isProcessAlive(process.pid));
    assert.equal(await findSessionsProcess(session, launch), undefined);
});

test("a Bloom that no longer answers is known by its command line", async (t) => {
    const launch = await importE2e("fixtures/launchBloom.ts");
    const settingsDir = "C:\\t\\hung\\settings";
    const hung = spawn(
        process.execPath,
        ["-e", "setInterval(() => {}, 1000)", settingsDir],
        { stdio: "ignore" },
    );
    t.after(() => hung.kill());
    await new Promise((resolve) => hung.once("spawn", resolve));
    const session = { httpPort: 1, processId: hung.pid, settingsDir };
    assert.equal(await findSessionsProcess(session, launch), hung.pid);
});
