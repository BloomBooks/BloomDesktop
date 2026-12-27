// Run with: node --test assistant-skills/skills/black-and-white/to-gray.test.mjs
// The tests that convert a picture need an installed Bloom, for its gm.exe, and are skipped without one.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";
import { findGm } from "../../tools/lib/installed-bloom.mjs";
import { readCredit, withCreditOf } from "../../tools/lib/pictures.mjs";
import {
    checkUsage,
    fakePng,
    kCredit,
    makeCollection,
    page,
    picture,
    runCli,
} from "../../tools/lib/testing.mjs";
import { renamePictures } from "./to-gray.mjs";

const toGray = (...args) => runCli(import.meta.url, "./to-gray.mjs", args);
const skip = findGm() ? false : "no Bloom is installed here";

test("usage", () => checkUsage(import.meta.url, "./to-gray.mjs"));

test("every place that names a picture gets the new name, and nothing else changes", () => {
    const names = new Map([["my dog.png", "my dog-bw.png"]]);
    const html = (name, encoded) =>
        `\uFEFF<html><head></head><body><div id="bloomDataDiv"><div data-book="coverImage" lang="*" src="${encoded}" alt="This picture, ${name}, is missing">${name}</div></div>` +
        `<div class="bloom-page"><img src="${encoded}" data-creator="Ana"></img><div style="background-image: url('${encoded}')"></div><img src="cat.png"></img><p>my dog.png</p></div></body></html>`;
    assert.equal(
        renamePictures(html("my dog.png", "my%20dog.png"), names).replaceAll(
            "&quot;",
            '"',
        ),
        html("my dog-bw.png", "my%20dog-bw.png").replace(
            "<p>my dog-bw.png</p>",
            "<p>my dog.png</p>",
        ),
    );
});

/** A book whose picture is red with a black corner, in a folder name that gm.exe cannot open. */
function makeRedBook(t) {
    const { root, folder, makeBook } = makeCollection(t);
    const red = path.join(root, "red.png");
    spawnSync(findGm(), [
        "convert",
        "-size",
        "20x20",
        "xc:#ff0000",
        "-fill",
        "black",
        "-draw",
        "rectangle 0,0 9,9",
        red,
    ]);
    const colored = withCreditOf(fakePng(1, 1, kCredit), fs.readFileSync(red));
    const book = makeBook("Ŋŋ Жук", {
        pages: [page(1, picture("red dog.png"))],
        files: { "red dog.png": colored },
    });
    return { root, folder, book };
}
/** How light one place in a picture is, from 0 to 255. Bloom's gm.exe writes only PNG and JPEG, so this reads a PNG. */
function lightness(file, x, y) {
    const one = `${file}.one.png`;
    spawnSync(findGm(), [
        "convert",
        file,
        "-crop",
        `1x1+${x}+${y}`,
        "+page",
        "-type",
        "Grayscale",
        one,
    ]);
    const png = fs.readFileSync(one);
    assert.deepEqual(
        [png.readUInt32BE(16), png.readUInt32BE(20), png[25]],
        [1, 1, 0],
        "one gray dot",
    );
    const bits = png[24];
    const at = png.indexOf("IDAT");
    const [, first] = zlib.inflateSync(
        png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)),
    );
    return bits < 8
        ? Math.round(((first >> (8 - bits)) * 255) / (2 ** bits - 1))
        : first;
}

test(
    "strong colors go white, black stays black, and the credit goes along",
    { skip },
    (t) => {
        const { root, book } = makeRedBook(t);
        const out = path.join(root, "gray");
        const result = toGray(book, "--out", out);
        assert.equal(result.code, 0, result.err);
        const gray = path.join(out, "red dog-bw.png");
        assert.equal(lightness(gray, 15, 15), 255);
        assert.equal(lightness(gray, 2, 2), 0);
        assert.equal(readCredit(fs.readFileSync(gray)).artist, "Ana & Bo");
        assert.ok(fs.existsSync(path.join(out, "compare.html")));

        toGray(book, "--out", out, "--mix", "100");
        const plain = lightness(gray, 15, 15);
        assert.ok(
            plain < 200,
            `an ordinary gray of red is dark, and was ${plain}`,
        );
    },
);

test("a picture with a clear background keeps it", { skip }, (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    // Clear, with a red square in a corner. The gray of its clear dots must not matter.
    const clear = path.join(root, "clear.png");
    spawnSync(findGm(), [
        ..."convert -size 20x20 xc:transparent -fill red -draw".split(" "),
        "rectangle 0,0 9,9",
        clear,
    ]);
    makeBook("Dog", {
        pages: [page(1, picture("dog.png"))],
        files: { "dog.png": fs.readFileSync(clear) },
    });
    const out = path.join(root, "gray");
    for (const mix of ["0", "35"]) {
        const args = [path.join(folder, "Dog"), "--out", out, "--mix", mix];
        assert.equal(toGray(...args).code, 0);
        const onGround = (color) => {
            const flat = path.join(root, `${color}.png`);
            const gray = path.join(out, "dog-bw.png");
            spawnSync(findGm(), [
                ...["convert", gray, "-background", color, "-flatten"],
                flat,
            ]);
            return flat;
        };
        assert.equal(lightness(onGround("black"), 15, 15), 0);
        assert.equal(lightness(onGround("white"), 15, 15), 255);
        assert.ok(lightness(onGround("black"), 2, 2) > 100);
    }
});

test(
    "--write puts the gray pictures into the book, and a second run does nothing",
    { skip },
    (t) => {
        const { book } = makeRedBook(t);
        assert.equal(toGray(book, "--write").code, 0);
        const html = () =>
            fs.readFileSync(path.join(book, "Ŋŋ Жук.htm"), "utf8");
        assert.match(html(), /src="red%20dog-bw\.png" data-creator="Ana"/);
        assert.ok(fs.existsSync(path.join(book, "red dog-bw.png")));
        const once = html();
        assert.match(toGray(book, "--write").out, /0 gray pictures/);
        assert.equal(html(), once);
    },
);
