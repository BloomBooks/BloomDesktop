import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { bloomsAmong, runBloom } from "../bloom/bloom.mjs";
import { bloomFolders } from "./installed-bloom.mjs";
import { group, makeCollection, page, runCli, textBox } from "./testing.mjs";

const kShutIn = { LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local\\Packages\\sandbox.1\\AC" };

/** Runs a tool while this process goes on, so that it can answer the tool. */
const run = (tool, args, env) =>
    new Promise((resolve) => {
        const child = spawn(
            process.execPath,
            [fileURLToPath(new URL(tool, import.meta.url)), ...args],
            { env: { ...process.env, ...env } },
        );
        const result = { out: "", err: "" };
        child.stdout.setEncoding("utf8").on("data", (t) => (result.out += t));
        child.stderr.setEncoding("utf8").on("data", (t) => (result.err += t));
        child.on("close", (code) => resolve({ code, ...result }));
    });

/** A server that stands in for Bloom's assistant-tool endpoints. `asked` gets each request to run a tool. */
async function fakeBloom(t, asked, refusal) {
    let polls = 0;
    const server = http.createServer(async (request, response) => {
        if (request.url.endsWith("/external/assistant-tool")) {
            let body = "";
            for await (const part of request) body += part;
            asked.push(JSON.parse(body));
            if (refusal) response.statusCode = 403;
            response.end(refusal ?? '{"jobId":"j1"}');
        } else {
            assert.match(request.url, /assistant-tool-status\?jobId=j1$/);
            response.end(
                JSON.stringify(
                    ++polls < 2
                        ? { isDone: false }
                        : { isDone: true, exitCode: 2, output: "wá ɔ\n", errors: "careful\n" },
                ),
            );
        }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    return {
        BLOOM_ASSISTANT_BLOOM: `http://127.0.0.1:${server.address().port}`,
        BLOOM_ASSISTANT_CHAT: "chat1",
    };
}

for (const [tool, args] of [
    ["bloom/bloom.mjs", ["lock", "The dog can’t swim"]],
    ["pictures/check-fit.mjs", ["x", "--json"]],
    ["pictures/check-theme.mjs", ["x"]],
    ["pictures/page-pictures.mjs", ["x", "--out", "y"]],
    ["pictures/text-sizes.mjs", ["x"]],
    ["pictures/try-themes.mjs", ["x"]],
    ["pictures/list-pictures.mjs", ["x"]],
    ["pictures/old-game-places.mjs", ["x"]],
    ["pictures/picture-colors.mjs", ["x"]],
    ["snapshot/snapshot.mjs", ["take", "x", "Before"]],
])
    test(`Bloom runs ${tool} for an AI that is shut in`, async (t) => {
        const asked = [];
        const env = await fakeBloom(t, asked);
        const result = await run(`../${tool}`, args, env);
        assert.deepEqual(asked, [{ chat: "chat1", tool, arguments: args, folder: process.cwd() }]);
        assert.deepEqual(result, { code: 2, out: "wá ɔ\n", err: "careful\n" });
    });

test("when Bloom refuses to run a tool, the AI hears why", async (t) => {
    const env = await fakeBloom(t, [], "The person has stopped you.");
    const { code, err } = await run("../bloom/bloom.mjs", ["lock", "x"], env);
    assert.equal(code, 1);
    assert.match(err, /The person has stopped you\./);
});

test("when Bloom does not answer, nobody claims that no Bloom is running", () => {
    const { code, out, err } = runCli(import.meta.url, "../bloom/bloom.mjs", ["lock", "x"], {
        BLOOM_ASSISTANT_BLOOM: "http://127.0.0.1:1",
    });
    assert.equal(code, 1);
    assert.equal(out, "");
    assert.match(err, /not known whether.*Change no books/);
});

test("a command that cannot see other programs does not say that no Bloom is running", () => {
    assert.throws(
        () => bloomsAmong({ seesOthers: false, processes: [] }),
        /Not known whether Bloom is running/,
    );
    const hidden = { id: 1, path: null, ports: [] };
    assert.throws(
        () => bloomsAmong({ seesOthers: true, processes: [{ ...hidden, name: "BloomAlpha" }] }),
        /may not find out what it has open/,
    );
    // Another product, whose name starts the same way.
    assert.deepEqual(
        bloomsAmong({ seesOthers: true, processes: [{ ...hidden, name: "BloomBridge" }] }),
        [],
    );
});

test("where Windows shuts us in, a tool that needs a browser says what to do", (t) => {
    const { makeBook } = makeCollection(t);
    const book = makeBook("Cat", { pages: [page(1, group(textBox("en", "Hi")))] });
    const { code, err } = runCli(import.meta.url, "../pictures/check-fit.mjs", [book], kShutIn);
    assert.equal(code, 1);
    assert.match(err, /Ask for permission to run this command outside/);
});

test("where Windows shuts us in, no snapshot goes where it would be lost", (t) => {
    const { folder } = makeCollection(t);
    const take = (env) =>
        runCli(import.meta.url, "../snapshot/snapshot.mjs", ["take", folder, "Before"], env);
    const lost = take({ ...kShutIn, BLOOM_ASSISTANT_SNAPSHOTS: "" });
    assert.equal(lost.code, 1);
    assert.match(lost.err, /outside/);
    // Bloom says where, so that its Undo button finds it.
    const kept = take(kShutIn);
    assert.equal(kept.code, 0, kept.err);
    assert.equal(fs.readdirSync(process.env.BLOOM_ASSISTANT_SNAPSHOTS).length, 1);
});

test("Bloom's own files are those beside assistant-skills, and then those of an installed Bloom, also where we are shut in", (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-test-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const make = (...names) => {
        const file = path.join(root, ...names);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, "");
        return path.dirname(file);
    };
    const release = make("Bloom", "current", "x");
    const ours = make("BloomAlpha", "current", "Bloom.dll");
    const before = { local: process.env.LOCALAPPDATA, folder: process.env.BLOOM_FOLDER };
    t.after(() => {
        process.env.LOCALAPPDATA = before.local;
        if (before.folder) process.env.BLOOM_FOLDER = before.folder;
    });
    delete process.env.BLOOM_FOLDER;
    for (const local of [root, path.join(root, "Packages", "sandbox.1", "AC")]) {
        process.env.LOCALAPPDATA = local;
        const found = bloomFolders(path.join(ours, "assistant-skills"));
        assert.deepEqual(found, [ours, release, ours]);
    }
});

test("when Bloom runs us, we write only in the folder of the chat", (t) => {
    const { root, makeBook } = makeCollection(t);
    const book = makeBook("Cat", { pages: [page(1, group(textBox("en", "Hi")))] });
    const chat = path.join(root, "chat");
    fs.mkdirSync(chat);
    fs.symlinkSync(root, path.join(chat, "way out"), "junction");
    const write = (out) =>
        runCli(import.meta.url, "../pictures/page-pictures.mjs", [book, "--out", out], {
            BLOOM_ASSISTANT_OUTPUT: chat,
        });
    for (const out of [path.join(root, "chat2"), path.join(chat, "way out", "new")]) {
        const { code, err } = write(out);
        assert.equal(code, 1);
        assert.match(err, /Choose a place in/);
        assert.equal(fs.existsSync(out), false);
    }
    const good = write(path.join(chat, "new", "pictures"));
    assert.equal(good.code, 0, good.err);
});

for (const [tool, args] of [
    ["bloom/bloom.mjs", (book) => ["lock", book]],
    ["snapshot/snapshot.mjs", (book) => ["take", book, "Before"]],
    ["survey/survey.mjs", (book) => [book]],
    ["validate/validate-book.mjs", (book) => [book]],
])
    test(`${tool} says so when the shell broke a name at its quote`, (t) => {
        const { folder, makeBook } = makeCollection(t);
        makeBook("The dog can’t swim", { pages: [] });
        // What PowerShell makes of 'The dog can’t swim'.
        const broken = runCli(
            import.meta.url,
            `../${tool}`,
            args(path.join(folder, "The dog cant swim")),
        );
        assert.notEqual(broken.code, 0);
        assert.match(broken.err, /If you mean "The dog can’t swim".*double quotes/);
        const other = runCli(import.meta.url, `../${tool}`, args(path.join(folder, "Dog")));
        assert.doesNotMatch(other.err, /If you mean/);
    });

test(
    "a program that an AI put in the folder of the command does not run in place of Windows' own",
    { skip: process.platform !== "win32" },
    (t) => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), "planted-"));
        t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
        // This one fails with the arguments of PowerShell.
        fs.copyFileSync(
            path.join(process.env.SystemRoot, "System32", "whoami.exe"),
            path.join(folder, "powershell.exe"),
        );
        const env = { ...process.env };
        delete env.NoDefaultCurrentDirectoryInExePath;
        const tool = fileURLToPath(new URL("../bloom/bloom.mjs", import.meta.url));
        const { stdout, stderr } = spawnSync(process.execPath, [tool, "find"], {
            cwd: folder,
            env,
            encoding: "utf8",
        });
        assert.match(stdout, /Running:/, stderr);
    },
);

test("when Bloom runs us, we start no other program that passes for a Bloom", (t) => {
    t.after(() => delete process.env.BLOOM_ASSISTANT_ONLY_BLOOM);
    process.env.BLOOM_ASSISTANT_ONLY_BLOOM = "C:/Programs/Bloom/Bloom.exe";
    assert.throws(
        () => runBloom({ exe: "C:/chat/Bloom.exe" }, ["createArtifacts"]),
        /only use the Bloom that you work for/,
    );
});
