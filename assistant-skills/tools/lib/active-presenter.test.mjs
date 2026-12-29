import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { readPresentation, withAllSlides } from "./active-presenter.mjs";

const kFile = String.raw`(function(AP) { var $; var d = {v:"9.3.0",n:-.5,t:'It\'s "here" \x41 \u00e9',deep:{"a b":[1,,2].length,x:null}}, f = [function() { return "}"; }]; AP.d = d; })(AP);`;

test("it reads the data as JavaScript would, without running the file", () => {
    const source = kFile.replace("[1,,2].length", "undefined");
    assert.deepEqual(readPresentation(source), {
        v: "9.3.0",
        n: -0.5,
        t: 'It\'s "here" A é',
        deep: { "a b": null, x: null },
    });
});

test("it refuses data with a program in it", () => {
    assert.throws(() => readPresentation(kFile), /rlprez\.js/);
    assert.throws(
        () => readPresentation("var d = {a:alert(1)};"),
        /rlprez\.js/,
    );
});

test("a file that the player gets has the drawn slides at the end of the others", () => {
    const AP = {};
    vm.runInNewContext(
        withAllSlides(
            'var d = {slides:[{i:1},{i:2,lp:7}],pools:{"7":[{i:3},{i:4}]}}, f = []; AP.d = d;',
        ),
        { AP },
    );
    assert.deepEqual(
        Array.from(AP.d.slides, (s) => s.i),
        [1, 2, 3, 4],
    );
});
