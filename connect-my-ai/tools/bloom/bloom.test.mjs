import assert from "node:assert/strict";
import test from "node:test";
import { estimateLines, madeLines, picturesRequest } from "./bloom.mjs";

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
            maxCost: "2.5",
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
        () => picturesRequest("run", "x", { tool: "t", maxCost: "$2" }),
        /not a number/,
    );
});

test("an estimate says to ask the person only when Bloom says so", () => {
    const editor = {
        costsMoney: true,
        totalUsd: 1.5,
        model: { name: "M" },
        isConnected: true,
        creditLeftUsd: 4,
    };
    const dear = estimateLines({ editor, pictures, needsApproval: true });
    assert.match(dear.join("\n"), /2 pictures with M: about \$1\.50 in all/);
    assert.match(dear.join("\n"), /wait for their yes/);
    const cheap = estimateLines({
        editor: { ...editor, totalUsd: 0.03 },
        pictures,
        needsApproval: false,
    });
    assert.doesNotMatch(cheap.join("\n"), /yes/);
});

test("an estimate says when the person must connect the editor first", () => {
    const lines = estimateLines({
        editor: {
            costsMoney: true,
            totalUsd: 0.03,
            model: { name: "M" },
            isConnected: false,
            creditLeftUsd: null,
        },
        pictures,
    });
    assert.match(lines.join("\n"), /has not connected/);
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
