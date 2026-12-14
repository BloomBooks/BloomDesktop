import assert from "node:assert/strict";
import test from "node:test";
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    utimesSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
    ensurePageSizesLookup,
    generatorInputs,
    isPageSizesLookupCurrent,
    lookupPath,
} from "./ensurePageSizesLookup.mjs";

const realRepoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
);

// A repository root holding only what the generator reads, so that the test never writes into
// the real output/browser.
const makeRepoWithGeneratorInputs = () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "bloom-page-sizes-"));
    for (const relativePath of generatorInputs) {
        mkdirSync(path.dirname(path.join(root, relativePath)), {
            recursive: true,
        });
        copyFileSync(
            path.join(realRepoRoot, relativePath),
            path.join(root, relativePath),
        );
    }
    mkdirSync(path.join(root, "src/content/bookLayout"), { recursive: true });
    return root;
};

const lookupOf = (root) => path.join(root, lookupPath);
const quiet = () => {};

test("ensurePageSizesLookup writes the lookup when output/browser lacks it", () => {
    const root = makeRepoWithGeneratorInputs();
    try {
        assert.equal(isPageSizesLookupCurrent(root), false);
        assert.equal(ensurePageSizesLookup(root, quiet), true);
        const lookup = JSON.parse(readFileSync(lookupOf(root), "utf8"));
        assert.ok(lookup.sizesInMillimeters.A5Portrait);
        // The generator writes a file of its own and renames it, leaving nothing else behind.
        assert.deepEqual(readdirSync(path.dirname(lookupOf(root))), [
            "pageSizesLookup.json",
        ]);
        assert.ok(
            existsSync(
                path.join(root, "src/content/bookLayout/page-size-mixin.less"),
            ),
        );
        assert.equal(isPageSizesLookupCurrent(root), true);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test("ensurePageSizesLookup leaves a current lookup alone", () => {
    const root = makeRepoWithGeneratorInputs();
    try {
        ensurePageSizesLookup(root, quiet);
        assert.equal(ensurePageSizesLookup(root, quiet), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test("ensurePageSizesLookup regenerates a lookup older than pageSizes.json", () => {
    const root = makeRepoWithGeneratorInputs();
    try {
        ensurePageSizesLookup(root, quiet);
        const anHourAgo = new Date(Date.now() - 60 * 60 * 1000);
        utimesSync(lookupOf(root), anHourAgo, anHourAgo);
        const now = new Date();
        utimesSync(path.join(root, "DistFiles/pageSizes.json"), now, now);
        assert.equal(isPageSizesLookupCurrent(root), false);
        assert.equal(ensurePageSizesLookup(root, quiet), true);
        assert.equal(isPageSizesLookupCurrent(root), true);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
