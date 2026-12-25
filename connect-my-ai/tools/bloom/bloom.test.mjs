import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { linkToPackage, makeCollection, runCli } from "../lib/testing.mjs";
import {
    checkLines,
    chooseBloom,
    estimateLines,
    madeLines,
    picturesRequest,
    refreshIn,
    refusalMessage,
} from "./bloom.mjs";

const pictures = [
    { id: "p1:0", file: "cat.png", where: ["Front Cover", "Page 1"] },
    { id: "p2:0", file: "dog.png", where: ["Page 2"] },
];

/** A folder with installed Blooms, each { product, folder, version }, in place of the person's own. */
function installBlooms(t, blooms) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-installed-"));
    for (const { product, folder, version } of blooms) {
        const place = path.join(root, product, folder);
        fs.mkdirSync(place, { recursive: true });
        const [major, minor, build] = version.split(".").map(Number);
        const info = Buffer.alloc(24);
        info.set([0xbd, 0x04, 0xef, 0xfe, 0, 0, 1, 0]);
        info.writeUInt16LE(minor, 8);
        info.writeUInt16LE(major, 10);
        info.writeUInt16LE(build, 14);
        fs.writeFileSync(path.join(place, `${product}.exe`), info);
    }
    const before = { ...process.env };
    process.env.LOCALAPPDATA = root;
    delete process.env.BLOOM_EXE;
    t.after(() => {
        process.env.LOCALAPPDATA = before.LOCALAPPDATA;
        if (before.BLOOM_EXE) process.env.BLOOM_EXE = before.BLOOM_EXE;
        fs.rmSync(root, { recursive: true, force: true });
    });
}

for (const { name, blooms, expected } of [
    {
        name: "the newest of the versions that the installer left",
        blooms: [
            { product: "Bloom", folder: "app-6.2.9", version: "6.2.9" },
            { product: "Bloom", folder: "app-6.2.10", version: "6.2.10" },
        ],
        expected: "6.2.10",
    },
    {
        name: "the release and not the newer beta",
        blooms: [
            { product: "BloomBeta", folder: "current", version: "6.5.1" },
            { product: "Bloom", folder: "current", version: "6.4.5" },
        ],
        expected: "6.4.5",
    },
    {
        name: "the beta when it is all there is, whatever older ones are beside it",
        blooms: [
            { product: "BloomBeta", folder: "app-6.2.1", version: "6.2.1" },
            { product: "BloomBeta", folder: "current", version: "6.5.1" },
        ],
        expected: "6.5.1",
    },
])
    test(`which installed Bloom does the work: ${name}`, (t) => {
        installBlooms(t, blooms);
        assert.equal(chooseBloom().version, expected);
    });

test("with two test versions and no release, the person chooses", (t) => {
    installBlooms(t, [
        { product: "BloomBeta", folder: "current", version: "6.5.1" },
        { product: "BloomAlpha", folder: "current", version: "6.6.1" },
    ]);
    assert.throws(() => chooseBloom(), /Ask the person which one they use/);
});

test("the tool runs when it is started through a link to its folder", (t) => {
    const { out } = runCli(linkToPackage(t), "./tools/bloom/bloom.mjs", [
        "--help",
    ]);
    assert.match(out, /node bloom\.mjs find/);
});

test("the options become the request that Bloom takes", () => {
    assert.deepEqual(
        picturesRequest("run", "D:/books/cat", {
            tool: "custom",
            set: ["prompt=Write 2+2=4 on the board"],
            picture: ["cat.png"],
            "max-cost": "2.5",
        }),
        {
            action: "run",
            bookFolder: "D:/books/cat",
            tool: "custom",
            // Only the first = separates the name from the value.
            params: { prompt: "Write 2+2=4 on the board" },
            model: undefined,
            pictures: ["cat.png"],
            maxCostUsd: 2.5,
        },
    );
});

test("without --max-cost, Bloom's own limit applies", () => {
    const request = picturesRequest("run", "x", { tool: "custom" });
    assert.equal(request.maxCostUsd, undefined);
});

test("a wrong option is refused before Bloom is asked", () => {
    assert.throws(() => picturesRequest("run", "x", {}), /--tool/);
    assert.throws(
        () => picturesRequest("run", "x", { tool: "t", set: ["prompt"] }),
        /name=value/,
    );
    assert.throws(
        () => picturesRequest("run", "x", { tool: "t", "max-cost": "$2" }),
        /not a number/,
    );
});

test("an estimate says what to do when make-pictures would refuse the job", () => {
    const editor = {
        costsMoney: true,
        totalUsd: 1.5,
        model: { name: "M" },
        creditLeftUsd: 4,
        refusal: null,
    };
    const report = (refusal) =>
        estimateLines({ editor: { ...editor, refusal }, pictures }).join("\n");
    assert.match(report(null), /2 pictures with M: about \$1\.50 in all/);
    assert.doesNotMatch(report(null), /refuse/);
    assert.match(
        report({ reason: "over-limit", message: "Too much." }),
        /Too much\. .*wait for their yes/,
    );
    assert.match(
        report({ reason: "not-connected", message: "No." }),
        /asks them to connect/,
    );
    // A reason that a later editor adds still says what it is.
    assert.match(report({ reason: "new", message: "Because." }), /Because\./);
});

test("a refusal to use pictures says how to go on without making them again", () => {
    const again = 'run: use-pictures "D:/books/cat" abc';
    assert.equal(
        refusalMessage({ error: "It changed.", reason: "changed" }, again),
        `It changed. If it is the new one, ${again} --replace-changed`,
    );
    assert.ok(
        refusalMessage({ error: "x", reason: "needs-lock" }, again).endsWith(
            `Run "lock" for it, then ${again}.`,
        ),
    );
    assert.equal(
        refusalMessage({ error: "No such book." }, again),
        "No such book.",
    );
});

test("the report of a run gives the file of each picture and names the failures", () => {
    const lines = madeLines({
        editor: {
            spentUsd: 0.02,
            results: [{ imageId: "p1:0", resultId: "abc" }],
            failures: [{ imageId: "p2:0", error: "The service was busy." }],
        },
        pictures,
        resultFiles: { abc: "D:/x/abc.png" },
    }).join("\n");
    assert.match(lines, /Made 1 of 2, for \$0\.02/);
    assert.match(lines, /abc  from cat\.png  \(Front Cover, Page 1\)/);
    assert.match(lines, /D:\/x\/abc\.png/);
    assert.match(lines, /FAILED: dog\.png: The service was busy\./);
});

test("the report on a book says first that Bloom would not publish it", () => {
    const result = {
        bloomVersion: "6.7.1",
        pages: [],
        dropped: [],
        languagesInBook: [],
        languagesPublished: [],
    };
    assert.doesNotMatch(checkLines("C:/Cat", result).join(), /PUBLISHABLE/);
    result.cannotPublish = "Page 3 uses Table";
    assert.match(
        checkLines("C:/Cat", result)[2],
        /NOT PUBLISHABLE: Page 3 uses Table/,
    );
});

test("only the Bloom that has the collection open is told to read its books again", async (t) => {
    const { folder, makeBook } = makeCollection(t);
    const book = makeBook("Cat", { pages: [] });
    const told = [];
    const server = http.createServer(async (request, response) => {
        let body = "";
        for await (const part of request) body += part;
        told.push([request.url, JSON.parse(body).keepPlace]);
        response.end("{}");
    });
    await new Promise((resolve) => server.listen(0, "localhost", resolve));
    t.after(() => server.close());
    const bloom = {
        version: "6.7",
        httpPort: server.address().port,
        collectionFolder: folder,
    };

    const elsewhere = { ...bloom, collectionFolder: os.tmpdir() };
    assert.equal((await refreshIn([elsewhere], [book])).exitCode, 0);
    assert.deepEqual(told, []);

    const { lines } = await refreshIn([elsewhere, bloom], [book]);
    assert.deepEqual(told, [["/bloom/api/external/update-book", true]]);
    assert.match(lines[0], /read "Cat" again/);
});
