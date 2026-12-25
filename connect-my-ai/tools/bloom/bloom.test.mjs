import assert from "node:assert/strict";
import test from "node:test";
import {
    estimateLines,
    madeLines,
    picturesRequest,
    refusalMessage,
} from "./bloom.mjs";

const pictures = [
    { id: "p1:0", file: "cat.png", where: ["Front Cover", "Page 1"] },
    { id: "p2:0", file: "dog.png", where: ["Page 2"] },
];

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
