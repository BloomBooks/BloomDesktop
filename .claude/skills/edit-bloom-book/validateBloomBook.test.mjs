/* eslint-env node */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateBook } from "./validateBloomBook.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..", "..");

const makeBook = (bodyContent, dataDivContent = "") => `<!DOCTYPE html>
<html>
<head><meta name="BloomFormatVersion" content="3.0"></head>
<body>
<div id="bloomDataDiv">${dataDivContent}</div>
${bodyContent}
</body>
</html>`;

const validateTemporaryBook = (testContext, bodyContent, dataDivContent) => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-validator-"));
    testContext.after(() =>
        fs.rmSync(tempDir, { recursive: true, force: true }),
    );
    const bookPath = path.join(tempDir, "Bloom.html");
    fs.writeFileSync(bookPath, makeBook(bodyContent, dataDivContent), "utf8");
    return validateBook(bookPath);
};

test("validator accepts known-good sample shell books", () => {
    const books = [
        path.join(
            repoRoot,
            "src",
            "content",
            "templates",
            "Sample Shells",
            "A Family Learns about Immunisations",
            "A Family Learns about Immunisations.htm",
        ),
        path.join(
            repoRoot,
            "src",
            "content",
            "templates",
            "Sample Shells",
            "The Moon and the Cap",
            "The Moon and the Cap.htm",
        ),
    ];

    for (const book of books) {
        const result = validateBook(book);
        assert.deepEqual(result.errors, [], book);
    }
});

test("validator accepts Arithmetic-template editables inside a numberRow", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1">
            <div class="marginBox">
                <div class="numberRow bloom-ignoreOverflow">
                    <div class="bloom-editable Equation-style" lang="*"><p>1</p></div>
                </div>
            </div>
        </div>`,
    );

    assert.deepEqual(result.errors, []);
});

test("validator rejects a localized editable inside a numberRow", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1">
            <div class="marginBox">
                <div class="numberRow bloom-ignoreOverflow">
                    <div class="bloom-editable" lang="en"><p>one</p></div>
                </div>
            </div>
        </div>`,
    );

    assert.equal(result.errors.length, 1, JSON.stringify(result.errors));
    assert.match(result.errors[0], /bloom-translationGroup/);
});

test("validator rejects malformed translation groups", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1">
            <div class="marginBox">
                <div class="bloom-translationGroup">
                    <span class="bloom-editable" lang="en"></span>
                </div>
            </div>
        </div>`,
    );

    assert.match(
        result.errors.join("\n"),
        /must contain at least one direct \.bloom-editable or textarea child/,
    );
});

test("validator rejects malformed split panes", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1">
            <div class="marginBox">
                <div class="split-pane horizontal-percent">
                    <div class="split-pane-component position-top"></div>
                    <div class="split-pane-divider horizontal-divider"></div>
                    <div class="split-pane-component position-bottom">
                        <div class="split-pane-component-inner"></div>
                    </div>
                </div>
            </div>
        </div>`,
    );

    assert.match(
        result.errors.join("\n"),
        /must have exactly one direct \.split-pane-component-inner child/,
    );
});

test("validator accepts nested origami split panes", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1">
            <div class="split-pane-component marginBox">
                <div class="split-pane horizontal-percent">
                    <div class="split-pane-component position-top">
                        <div class="split-pane vertical-percent">
                            <div class="split-pane-component position-left">
                                <div class="split-pane-component-inner"></div>
                            </div>
                            <div class="split-pane-divider vertical-divider"></div>
                            <div class="split-pane-component position-right">
                                <div class="split-pane-component-inner"></div>
                            </div>
                        </div>
                    </div>
                    <div class="split-pane-divider horizontal-divider"></div>
                    <div class="split-pane-component position-bottom">
                        <div class="split-pane-component-inner"></div>
                    </div>
                </div>
            </div>
        </div>`,
    );

    assert.deepEqual(result.errors, []);
});

test("validator rejects malformed canvas image containers", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1">
            <div class="marginBox">
                <div class="bloom-canvas bloom-has-canvas-element">
                    <div class="bloom-canvas-element bloom-backgroundImage">
                        <div class="bloom-imageContainer"></div>
                    </div>
                </div>
            </div>
        </div>`,
    );

    assert.match(
        result.errors.join("\n"),
        /must have exactly one direct img child/,
    );
});

test("validator accepts a custom cover's canvas in the data div", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1"><div class="marginBox"></div></div>`,
        `<div data-book="customOutsideFrontCover" lang="*">
            <div class="bloom-canvas bloom-has-canvas-element">
                <div class="bloom-canvas-element bloom-backgroundImage">
                    <div class="bloom-imageContainer"><img src="cover.png" alt=""></div>
                </div>
                <div class="bloom-canvas-element">
                    <div class="tg-inactive bookTitle" data-default-languages="V"></div>
                </div>
            </div>
        </div>`,
    );

    assert.deepEqual(result.errors, []);
});

test("validator rejects a canvas outside both a page and the data div", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-canvas">
            <div class="bloom-canvas-element bloom-backgroundImage">
                <div class="bloom-imageContainer"><img src="stray.png" alt=""></div>
            </div>
        </div>`,
    );

    assert.match(
        result.errors.join("\n"),
        /must be inside a \.bloom-page or the data div/,
    );
});

test("validator accepts a rectangle canvas element and rejects an empty one", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1">
            <div class="marginBox">
                <div class="bloom-canvas bloom-has-canvas-element">
                    <div class="bloom-canvas-element drag-item-correct">
                        <div tabindex="0" class="bloom-rectangle bloom-theme-background"></div>
                    </div>
                    <div class="bloom-canvas-element empty-one"></div>
                </div>
            </div>
        </div>`,
    );

    assert.equal(result.errors.length, 1, JSON.stringify(result.errors));
    assert.match(result.errors[0], /empty-one.*must directly contain/);
});

test("validator rejects an empty element in a custom cover's stored canvas", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1"><div class="marginBox"></div></div>`,
        `<div data-book="customOutsideFrontCover" lang="*">
            <div class="bloom-canvas bloom-has-canvas-element">
                <div class="bloom-canvas-element bloom-backgroundImage">
                    <div class="bloom-imageContainer"><img src="cover.png" alt=""></div>
                </div>
                <div class="bloom-canvas-element empty-stored"></div>
            </div>
        </div>`,
    );

    assert.equal(result.errors.length, 1, JSON.stringify(result.errors));
    assert.match(result.errors[0], /empty-stored.*must directly contain/);
});

test("validator accepts a custom cover's stored cover fields and rejects an unknown wrapper", (testContext) => {
    const result = validateTemporaryBook(
        testContext,
        `<div class="bloom-page" id="page1"><div class="marginBox"></div></div>`,
        `<div data-book="customOutsideFrontCover" lang="*">
            <div class="bloom-canvas bloom-has-canvas-element">
                <div class="bloom-canvas-element">
                    <div class="coverBottomLangName" data-derived-inactive="languagesOfBook"></div>
                </div>
                <div class="bloom-canvas-element">
                    <div class="bloom-force-publish" data-book-inactive="outside-back-cover-branding-bottom-html"></div>
                </div>
                <div class="bloom-canvas-element unknown-wrapper"><div></div></div>
            </div>
        </div>`,
    );

    assert.equal(result.errors.length, 1, JSON.stringify(result.errors));
    assert.match(result.errors[0], /unknown-wrapper.*must directly contain/);
});
