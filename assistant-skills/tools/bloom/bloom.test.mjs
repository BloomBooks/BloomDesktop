import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { linkToPackage, runCli } from "../lib/testing.mjs";
import {
    checkLines,
    checkUpload,
    chooseBloom,
    estimateLines,
    madeLines,
    newBloomWithCollection,
    PersonMustAct,
    picturesRequest,
    refusalMessage,
    runningBlooms,
    select,
    signIn,
} from "./bloom.mjs";

test("the Assistant's own Bloom is asked, and others are looked for only when it does not have the collection open", async (t) => {
    const bloom = http.createServer((request, response) =>
        response.end(
            JSON.stringify({
                editableCollectionFolder: "C:/books/Cats",
                executablePath: process.execPath,
            }),
        ),
    );
    await new Promise((resolve) => bloom.listen(0, "localhost", resolve));
    const { port } = bloom.address();
    process.env.BLOOM_ASSISTANT_HOST = `http://localhost:${port}`;
    t.after(() => {
        delete process.env.BLOOM_ASSISTANT_HOST;
        bloom.close();
    });
    const others = [{ collectionFolder: "C:/books/Dogs" }];
    const portsFor = async (collections) =>
        (await runningBlooms(collections, () => others)).map((b) => b.httpPort);
    assert.deepEqual(await portsFor([]), [port]);
    assert.deepEqual(await portsFor(["c:\\books\\cats"]), [port]);
    assert.deepEqual(await portsFor(["C:/books/Cats", "C:/books/Dogs"]), [
        undefined,
    ]);

    await new Promise((resolve) => bloom.close(resolve));
    assert.deepEqual(await portsFor([]), [undefined], "it does not answer");
});

for (const isInCollectionTab of [true, false])
    test(`select tells whether Bloom selected the book (${isInCollectionTab ? "in" : "outside"} the Collection tab)`, async (t) => {
        const collection = fs.mkdtempSync(
            path.join(os.tmpdir(), "bloom-select-"),
        );
        const book = path.join(collection, "Dog");
        fs.mkdirSync(book);
        fs.writeFileSync(path.join(collection, "Pets.bloomCollection"), "");
        fs.writeFileSync(path.join(book, "Dog.htm"), "<html></html>");
        fs.writeFileSync(
            path.join(book, "meta.json"),
            JSON.stringify({ bookInstanceId: "dog-id" }),
        );
        let selectedBookFolder = path.join(collection, "Cat");
        const asked = [];
        const bloom = http.createServer(async (request, response) => {
            if (request.url.includes("external/select-book")) {
                let body = "";
                for await (const part of request) body += part;
                asked.push(JSON.parse(body).id);
                if (isInCollectionTab) selectedBookFolder = book;
                response.end("OK");
                return;
            }
            response.end(
                JSON.stringify({
                    editableCollectionFolder: collection,
                    executablePath: process.execPath,
                    selectedBookFolder,
                }),
            );
        });
        await new Promise((resolve) => bloom.listen(0, "localhost", resolve));
        process.env.BLOOM_ASSISTANT_HOST = `http://localhost:${bloom.address().port}`;
        t.after(() => {
            delete process.env.BLOOM_ASSISTANT_HOST;
            bloom.close();
            fs.rmSync(collection, { recursive: true, force: true });
        });
        const { exitCode, result } = await select([book]);
        assert.deepEqual(asked, ["dog-id"]);
        assert.equal(exitCode, 0);
        assert.equal(result.isSelected, isInCollectionTab);
    });

for (const { name, before, after, again, opensPage, exitCode } of [
    {
        name: "already signed in",
        before: "old",
        after: "old",
        opensPage: false,
        exitCode: 0,
    },
    {
        name: "signs in",
        before: "",
        after: "new",
        opensPage: true,
        exitCode: 0,
    },
    {
        name: "does not sign in",
        before: "",
        after: "",
        opensPage: true,
        exitCode: 2,
    },
    {
        name: "signs in again",
        before: "old",
        after: "new",
        again: true,
        opensPage: true,
        exitCode: 0,
    },
    {
        name: "does not sign in again",
        before: "old",
        after: "old",
        again: true,
        opensPage: true,
        exitCode: 2,
    },
])
    test(`sign-in opens the page only when needed, and waits (${name})`, async (t) => {
        const kEmail = "a@b.c";
        let pagesOpened = 0;
        await startBloom(t, (request) => {
            if (request.url.includes("account/login")) {
                assert.equal(request.method, "POST");
                pagesOpened++;
                return "OK";
            }
            const loginId = pagesOpened ? after : before;
            return {
                email: loginId && kEmail,
                loginId,
                destination: "production",
            };
        });
        const done = await signIn([], { again }, 100, 10);
        assert.equal(pagesOpened, opensPage ? 1 : 0);
        assert.equal(done.exitCode, exitCode);
        assert.equal(done.result.email, exitCode ? "" : kEmail);
        assert.equal(done.result.destination, "production");
        // With --again, it would take the new login for the old one.
        if (exitCode) assert.match(done.lines[0], /without --again/);
    });

test("sign-in asks for a newer Bloom when this one does not say which site it uses", async (t) => {
    await startBloom(t, () => ({ email: "a@b.c", loginId: "old" }));
    await assert.rejects(signIn([], {}, 100, 10), /too old/);
});

/** A collection with one book, in a scratch folder. Returns the folder of the book. */
function makeBook(t) {
    const collection = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-book-"));
    const book = path.join(collection, "Dog");
    fs.mkdirSync(book);
    fs.writeFileSync(path.join(collection, "Pets.bloomCollection"), "");
    fs.writeFileSync(path.join(book, "Dog.htm"), "<html></html>");
    fs.writeFileSync(path.join(book, "meta.json"), "{}");
    t.after(() => fs.rmSync(collection, { recursive: true, force: true }));
    return book;
}

for (const code of [0, 1])
    test(`check-upload has Bloom save its login, and only starts a dry run (exit code ${code})`, async (t) => {
        const asked = [];
        await startBloom(t, (request) => {
            asked.push(`${request.method} ${request.url.split("/api/")[1]}`);
            return { email: "a@b.c", loginId: "x", destination: "production" };
        });
        const book = makeBook(t);
        const { exitCode, lines } = await checkUpload(
            [book],
            {},
            async (bloom, args) => {
                // The settings must have the login before the program starts.
                assert.deepEqual(asked, [
                    "GET account/status",
                    "POST account/saveLogin",
                ]);
                assert.equal(bloom.exe, process.execPath);
                assert.deepEqual(args, [
                    "upload",
                    book,
                    "-u",
                    "a@b.c",
                    "-d",
                    "production",
                    "--update",
                    "--accept-agreements",
                    "--dry-run",
                ]);
                return { code, stdout: "\r\nWould upload it.\r\n", stderr: "" };
            },
        );
        assert.equal(exitCode, code);
        assert.deepEqual(lines, ["Would upload it."]);
    });

test("check-upload starts nothing when nobody is signed in, or for anything but one book", async (t) => {
    await startBloom(t, () => ({ email: "", destination: "production" }));
    const book = makeBook(t);
    const check = (...folders) =>
        checkUpload(folders, {}, () => assert.fail("started a program"));
    await assert.rejects(
        check(book),
        (e) => e instanceof PersonMustAct && /run "sign-in"/.test(e.message),
    );
    await assert.rejects(check(book, "--force"), /one book at a time/);
    await assert.rejects(check("--force"), /no such folder/);
    await assert.rejects(check(path.dirname(book)), /one book at a time/);
});

/** Start a pretended Bloom, for which we then work. `answerAccount` answers what is asked of its account API. */
async function startBloom(t, answerAccount) {
    const bloom = http.createServer((request, response) =>
        response.end(
            JSON.stringify(
                request.url.includes("/account/")
                    ? answerAccount(request)
                    : {
                          editableCollectionFolder: "C:/books/Cats",
                          executablePath: process.execPath,
                      },
            ),
        ),
    );
    await new Promise((resolve) => bloom.listen(0, "localhost", resolve));
    process.env.BLOOM_ASSISTANT_HOST = `http://localhost:${bloom.address().port}`;
    t.after(() => {
        delete process.env.BLOOM_ASSISTANT_HOST;
        bloom.close();
    });
}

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

test("the Assistant's own Bloom does the work, and not an installed release", (t) => {
    installBlooms(t, [
        { product: "Bloom", folder: "current", version: "6.4.5" },
        { product: "BloomAlpha", folder: "current", version: "6.6.1" },
    ]);
    assert.equal(chooseBloom().version, "6.4.5");
    process.env.BLOOM_ASSISTANT_HOST_EXE = path.join(
        process.env.LOCALAPPDATA,
        "BloomAlpha/current/BloomAlpha.exe",
    );
    t.after(() => delete process.env.BLOOM_ASSISTANT_HOST_EXE);
    assert.equal(chooseBloom().version, "6.6.1");
});

test("while a Bloom that is too old can have the collection open, the person has to close it", () => {
    const old = { version: "6.6.1", isNewEnough: false };
    const ours = { version: "6.6.9", isNewEnough: true };
    const cats = { collectionFolder: "C:/books/Cats" };
    const dogs = { collectionFolder: "C:/books/Dogs" };
    const find = (...running) =>
        newBloomWithCollection(running, "C:\\books\\cats");

    assert.throws(
        () => find({ ...old, ...cats }),
        /has "cats" open.* close it.* needs updating/,
    );
    assert.throws(() => find(old), /does not say which collection/);

    const openIn = { ...ours, ...cats };
    assert.equal(find({ ...old, ...dogs }, openIn), openIn);
    assert.equal(
        find(old, openIn),
        openIn,
        "only one Bloom opens a collection",
    );
    assert.equal(find({ ...old, ...dogs }, ours), undefined);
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
    assert.match(
        report({ reason: "not-connected", message: "No." }),
        /<!--connect:OpenRouter-->/,
    );
    // A reason that a later editor adds still says what it is.
    assert.match(report({ reason: "new", message: "Because." }), /Because\./);
});

test("a refusal about pictures says how to go on", () => {
    assert.equal(
        refusalMessage({ error: "It changed.", reason: "changed" }),
        "It changed. If the person wants the new one, run this again with --replace-changed.",
    );
    assert.ok(
        refusalMessage({ error: "x", reason: "needs-lock" }).endsWith(
            'Run "lock" for it, then run this again.',
        ),
    );
    assert.match(
        refusalMessage({ error: "Not connected.", reason: "not-connected" }),
        /^Not connected\. .*<!--connect:OpenRouter-->/,
    );
    assert.equal(refusalMessage({ error: "No such book." }), "No such book.");
});

test("a run that broke off names the pictures that were finished", () => {
    assert.match(
        refusalMessage({
            error: "It stopped.",
            resultFiles: { abc: "D:/x/abc.png" },
        }),
        /^It stopped\.\n.*finished before that.*\n  abc  D:\/x\/abc\.png$/,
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

test("the report on a book says where the reasons for leaving out a page are, only when one is left out", () => {
    const report = (dropped) =>
        checkLines("C:/Cat", {
            bloomVersion: "6.6.1",
            pages: [],
            dropped,
            languagesInBook: [],
            languagesPublished: [],
        }).join("\n");
    assert.doesNotMatch(report([]), /check-before-publishing/);
    const text = report([{ page: "3", id: "x", languagesWithText: ["fr"] }]);
    assert.match(text, /DROPPED: page 3\. It has text in: fr\./);
    assert.match(
        text,
        /"Why Bloom leaves a page out" in skills\/check-before-publishing/,
    );
});
