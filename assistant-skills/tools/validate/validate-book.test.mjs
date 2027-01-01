// Run with: node --test assistant-skills/tools/validate/validate-book.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { booksInCollection, checkBook, fileOfSrc } from "./lib/check-book.mjs";
import { attributesInPlay, builtInGameThemes } from "./lib/advanced-games.mjs";
import { checkHtml, textChecksums } from "./lib/check-html.mjs";
import { parseHtml, parseStyle } from "./lib/parse-html.mjs";
import { RULES } from "./lib/rules.mjs";
import { ruleDocs } from "./write-rule-docs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-validate-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const SPLIT = `<div class="split-pane horizontal-percent">
          <div class="split-pane-component position-top" style="bottom: 40%">
            <div class="split-pane-component-inner">
              <div class="bloom-canvas bloom-has-canvas-element">
                <div class="bloom-canvas-element bloom-backgroundImage" style="width:100%; height:100%;">
                  <div class="bloom-imageContainer"><img src="a%20dog.png"/></div>
                </div>
              </div>
            </div>
          </div>
          <div class="split-pane-divider horizontal-divider" style="bottom: 40%"></div>
          <div class="split-pane-component position-bottom" style="height: 40%">
            <div class="split-pane-component-inner">
              <div class="bloom-translationGroup normal-style" data-default-languages="auto">
                <div class="bloom-editable normal-style" lang="en"><p><span id="s1" class="audio-sentence" recordingmd5="${textChecksums("Hello.")[0]}">Hello.</span></p></div>
                <div class="bloom-editable normal-style" lang="z"><p></p></div>
              </div>
            </div>
          </div>
          <div class="split-pane-resize-shim"></div>
        </div>`;

/** A small valid book: a cover and one page with a picture above text. */
const GOOD = `<!DOCTYPE html>
<html>
  <head>
    <meta name="BloomFormatVersion" content="2.1"/>
    <meta name="maintenanceLevel" content="14"/>
    <style title="userModifiedStyles">/*<![CDATA[*/
.normal-style { font-size: 12pt !important; }
.normal-style[lang="en"] { font-family: Andika !important; }
.normal-style > p { text-indent: 2em !important; }
/*]]>*/</style>
  </head>
  <body>
    <div id="bloomDataDiv">
      <div data-book="bookTitle" lang="en">Title</div>
      <div data-book="contentLanguage1" lang="*">en</div>
    </div>
    <div class="A5Portrait bloom-page cover coverColor bloom-frontMatter frontCover side-right" data-page="required singleton" id="cover-1">
      <div class="marginBox">
        <div class="bloom-translationGroup" data-default-languages="V,N1">
          <div class="bloom-editable Title-On-Cover-style" lang="en" data-book="bookTitle"><p>Title</p></div>
        </div>
      </div>
    </div>
    <div class="A5Portrait bloom-page numberedPage customPage side-left" data-page="" data-page-number="1" id="page-1">
      <div class="pageLabel" lang="en">Basic Text &amp; Image</div>
      <div class="pageDescription" lang="en"></div>
      <div class="marginBox">
        ${SPLIT}
      </div>
    </div>
  </body>
</html>`;

/** The background picture on GOOD's canvas. What a test adds to that canvas goes after it. */
const BACKGROUND =
    /<div class="bloom-canvas-element [\s\S]*?<\/div>\s*<\/div>/.exec(GOOD)[0];
assert.match(BACKGROUND, /bloom-backgroundImage/);

let bookCount = 0;
/** Write a book folder and return its path. `files` adds, changes or (with undefined) removes files. */
const makeBook = (
    html,
    files = {},
    name = `Book ${++bookCount}`,
    parent = scratch,
) => {
    const folder = path.join(parent, name);
    fs.mkdirSync(folder, { recursive: true });
    const all = {
        [`${name}.htm`]: html,
        "a dog.png": "",
        "audio/s1.mp3": "",
        "meta.json": JSON.stringify({ bookInstanceId: `id of ${name}` }),
        "appearance.json": '{"cssThemeName":"default"}',
        ...files,
    };
    for (const [file, content] of Object.entries(all)) {
        if (content === undefined) continue;
        const target = path.join(folder, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
    }
    return folder;
};

/** Replace text that must be there, so a test cannot pass because its change did nothing. */
const change = (text, ...replacements) => {
    for (const [from, to] of replacements) {
        assert.ok(text.includes(from), `the sample book has no "${from}"`);
        text = text.replace(from, () => to);
    }
    return text;
};
const ruleIds = (findings) => [...new Set(findings.map((f) => f.rule))].sort();
const rulesFor = (html, files) =>
    ruleIds(checkBook(makeBook(html, files)).findings);

/** A second content page, made from the first by adding a suffix to each id. */
const secondPage = (() => {
    const start = GOOD.indexOf(
        '<div class="A5Portrait bloom-page numberedPage',
    );
    return GOOD.slice(start, GOOD.indexOf("</body>"));
})();
const withSecondPage = (page) =>
    change(GOOD, ["  </body>", `${page}  </body>`]);

const covered = new Set();
/** Assert that the changed book breaks exactly these rules. */
const breaks = (name, expected, html, files) =>
    test(`${expected.join(" + ")}: ${name}`, () => {
        expected.forEach((rule) => covered.add(rule));
        assert.deepEqual(rulesFor(html, files), [...expected].sort());
    });
/** Assert that the changed book breaks no rule. */
const allows = (name, html, files) =>
    test(`allows ${name}`, () => assert.deepEqual(rulesFor(html, files), []));

describe("a valid book", () => {
    allows("the sample book", GOOD);
    allows(
        "a nested split, directly in the pane",
        change(GOOD, [
            /<div class="split-pane-component position-bottom"[\s\S]*?resize-shim"><\/div>/.exec(
                GOOD,
            )[0],
            `<div class="split-pane-component position-bottom" style="height: 40%">${SPLIT}</div>`,
        ]),
    );
    allows(
        "a nested split inside an inner, as a template of Bloom's has",
        change(GOOD, [
            /<div class="split-pane-component position-bottom"[\s\S]*?resize-shim"><\/div>/.exec(
                GOOD,
            )[0],
            `<div class="split-pane-component position-bottom" style="height: 40%"><div class="split-pane-component-inner">${SPLIT}</div></div>`,
        ]),
    );
    allows(
        "a split whose parts have no sizes",
        change(
            GOOD,
            [' style="bottom: 40%"', ""],
            [' style="bottom: 40%"', ""],
            [' style="height: 40%"', ""],
        ),
    );
    allows(
        "the class split-pane-component on a margin box",
        change(GOOD, [
            `<div class="marginBox">\n        <div class="split-pane `,
            `<div class="split-pane-component marginBox">\n        <div class="split-pane `,
        ]),
    );
    allows(
        "a picture directly in a canvas, as older books have",
        change(GOOD, [
            /<div class="bloom-canvas [\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(
                GOOD,
            )[0],
            '<div class="bloom-canvas"><img src="a%20dog.png"/></div>',
        ]),
    );
    allows(
        "language-neutral boxes in a row of an arithmetic page",
        change(GOOD, [
            SPLIT,
            '<div class="numberRow"><div class="bloom-editable Equation-style" lang="*"><p>1</p></div></div>',
        ]),
    );
    allows(
        "a custom cover that the data div stores",
        change(GOOD, [
            '<div data-book="contentLanguage1"',
            `<div data-book="customOutsideFrontCover" lang="*"><div class="bloom-canvas bloom-has-canvas-element">
            <div class="bloom-canvas-element bloom-backgroundImage"><div class="bloom-imageContainer"><img src="cover.png" alt=""></div></div>
            <div class="bloom-canvas-element"><div class="tg-inactive bookTitle" data-default-languages="V"></div></div>
            <div class="bloom-canvas-element"><div class="coverBottomLangName" data-derived-inactive="languagesOfBook"></div></div>
            <div class="bloom-canvas-element"><div class="bloom-force-publish" data-book-inactive="outside-back-cover-branding-bottom-html"></div></div>
            </div></div><div data-book="contentLanguage1"`,
        ]),
    );
    allows(
        "the language name and a sponsor's logo as elements of a cover that is laid out freely",
        change(
            GOOD,
            [
                "frontCover side-right",
                "frontCover bloom-customLayout side-right",
            ],
            [
                '<div class="bloom-translationGroup" data-default-languages="V,N1">',
                `<div class="bloom-canvas bloom-has-canvas-element">
                <div class="bloom-canvas-element"><div class="coverBottomLangName" data-derived="languagesOfBook">Tok Pisin</div></div>
                <div class="bloom-canvas-element"><div data-book="cover-branding-bottom-html">SIL</div></div>
                </div><div class="bloom-translationGroup" data-default-languages="V,N1">`,
            ],
        ),
    );
    allows(
        "a rectangle as a canvas element",
        change(GOOD, [
            BACKGROUND,
            BACKGROUND +
                '<div class="bloom-canvas-element drag-item-correct"><div tabindex="0" class="bloom-rectangle bloom-theme-background"></div></div>',
        ]),
    );
    allows(
        "ids that repeat on elements other than p, img and textarea",
        change(GOOD, [
            '<div class="bloom-canvas bloom-has-canvas-element">',
            '<div class="bloom-canvas bloom-has-canvas-element"><svg class="comical-generated"><path id="outlineShape"/><path id="outlineShape"/></svg>',
        ]),
    );
    allows(
        "a font size on a translation group, which Bloom writes",
        change(GOOD, [
            'normal-style" data-default-languages="auto"',
            'normal-style" style="font-size: 16px;" data-default-languages="auto"',
        ]),
    );
    allows(
        "CSS variables in a style attribute",
        change(GOOD, [
            '<div class="split-pane-component position-top" style="',
            '<div class="split-pane-component position-top" style="--page-background-color: #eee; ',
        ]),
    );
    allows(
        "inline styling on an activity page",
        change(
            GOOD,
            [
                "numberedPage customPage",
                "numberedPage customPage bloom-interactive-page",
            ],
            [
                'class="bloom-editable normal-style" lang="en"',
                'class="bloom-editable normal-style" lang="en" style="font-size: 32px"',
            ],
        ),
    );
    allows("a book whose sentences are marked but not recorded", GOOD, {
        "audio/s1.mp3": undefined,
    });
    allows("a recording that is only a .wav", GOOD, {
        "audio/s1.mp3": undefined,
        "audio/s1.wav": "",
    });
});

describe("the HTML file", () => {
    test("structure/html-file: no HTML file", () => {
        covered.add("structure/html-file");
        const folder = makeBook(GOOD);
        fs.rmSync(path.join(folder, `${path.basename(folder)}.htm`));
        assert.deepEqual(ruleIds(checkBook(folder).findings), [
            "structure/html-file",
        ]);
    });
    test("structure/html-file: two HTML files, neither with the folder's name", () => {
        const folder = makeBook(GOOD, { "one.htm": GOOD, "two.htm": GOOD });
        fs.rmSync(path.join(folder, `${path.basename(folder)}.htm`));
        assert.deepEqual(ruleIds(checkBook(folder).findings), [
            "structure/html-file",
        ]);
        fs.rmSync(path.join(folder, "two.htm"));
        assert.deepEqual(
            ruleIds(checkBook(folder).findings),
            [],
            "one file is enough",
        );
    });
    breaks(
        "no html element",
        [
            "structure/html-and-body",
            "structure/has-pages",
            "structure/one-data-div",
        ],
        "this is not a book",
    );
    breaks(
        "a missing </div> swallows the next page",
        ["structure/tags-balanced", "structure/pages-at-body-level"],
        change(GOOD, [
            /(<div class="bloom-editable Title-On-Cover[\s\S]*?<\/div>\s*<\/div>\s*<\/div>)\s*<\/div>/.exec(
                GOOD,
            )[0],
            /(<div class="bloom-editable Title-On-Cover[\s\S]*?<\/div>\s*<\/div>\s*<\/div>)\s*<\/div>/.exec(
                GOOD,
            )[1],
        ]),
    );
    breaks(
        "two quotes inside data-bubble that are no backticks",
        ["structure/attributes"],
        change(GOOD, [
            '<div class="bloom-canvas-element bloom-backgroundImage" style="width:100%; height:100%;">',
            '<div class="bloom-canvas-element bloom-backgroundImage" style="width:100%; height:100%;" data-bubble="{`style`:`none`,`tails":[{`tipX`:9}],`level":1}">',
        ]),
    );
    for (const [what, attributes] of [
        ["quotes around a word", 'title="the "big" dog"'],
        ["quotes at the end", 'title="say "yes""'],
        ["quotes at the start", 'title=""big" dog"'],
        ["one quote", 'title="5" wide"'],
        ["an apostrophe between apostrophes", "title='it's big'"],
        ["a quoted word after a >", 'title="big > "small" ones"'],
    ])
        breaks(
            `${what} inside a value, which leaves names without a fault`,
            ["structure/attributes"],
            change(GOOD, [
                '<img src="a%20dog.png"/>',
                `<img ${attributes} src="a%20dog.png"/>`,
            ]),
        );
    allows(
        "one quote too many after a value, which Bloom leaves out",
        change(GOOD, [
            '<img src="a%20dog.png"/>',
            '<img title="a dog"" src="a%20dog.png"/>',
        ]),
    );
    allows(
        "the other kind of quote inside a value, and a >",
        change(GOOD, [
            '<img src="a%20dog.png"/>',
            `<img title="it's 'big' > small" alt='the "big" dog' src="a%20dog.png"/>`,
        ]),
    );
    test("structure/tags-balanced: says where the unclosed element starts and what ended it", () => {
        const html = change(GOOD, ["<p>Title</p>", "<p>Title"]);
        const [finding] = checkBook(makeBook(html)).findings;
        assert.equal(finding.rule, "structure/tags-balanced");
        assert.equal(
            html.split("\n")[finding.line - 1].includes("<p>Title"),
            true,
        );
        assert.match(finding.message, /<p> is never closed.*<\/div>/);
        assert.equal(finding.page.id, "cover-1");
    });
    breaks(
        "an extra </div>",
        ["structure/tags-balanced"],
        change(GOOD, ["  </body>", "  </div></body>"]),
    );
    breaks(
        "content that an early end tag left outside the page",
        [
            "structure/tags-balanced",
            "structure/stray-body-content",
            "page/has-margin-box",
            "page/blank",
            "canvas/in-page",
        ],
        change(GOOD, [
            '<div class="pageDescription" lang="en"></div>',
            '<div class="pageDescription" lang="en"></div></div>',
        ]),
    );
    breaks(
        "a self-closed div",
        ["structure/self-closed"],
        change(GOOD, [
            '<div class="pageDescription" lang="en"></div>',
            '<div class="pageDescription" lang="en"/>',
        ]),
    );
    breaks(
        "a div in a paragraph",
        ["structure/block-in-paragraph"],
        change(GOOD, ["<p>Title</p>", "<p><div>Title</div></p>"]),
    );
    breaks(
        "a lost letter",
        ["structure/encoding"],
        change(GOOD, ["<p>Title</p>", "<p>T\ufffdtle</p>"]),
    );
    breaks(
        "no pages",
        ["structure/has-pages"],
        GOOD.slice(0, GOOD.indexOf('<div class="A5Portrait')) +
            "</body></html>",
    );
    breaks(
        "a page inside a wrapper",
        ["structure/pages-at-body-level", "structure/stray-body-content"],
        change(
            GOOD,
            [
                '<div class="A5Portrait bloom-page cover',
                '<div class="wrapper"><div class="A5Portrait bloom-page cover',
            ],
            ["  </body>", "</div></body>"],
        ),
    );
    for (const [what, from, to] of [
        ["two paragraphs", /<p>/g, '<p id="dup">'],
        ["two empty ids", /<p>/g, '<p id="">'],
    ])
        breaks(what, ["structure/unique-ids"], GOOD.replace(from, to));
    breaks(
        "no data div",
        ["structure/one-data-div", "structure/stray-body-content"],
        change(GOOD, ['id="bloomDataDiv"', 'id="other"']),
    );
    breaks(
        "two data divs",
        ["structure/one-data-div"],
        change(GOOD, ["  </body>", '<div id="bloomDataDiv"></div></body>']),
    );
    breaks(
        "no format version",
        ["structure/format-version"],
        change(GOOD, ['<meta name="BloomFormatVersion" content="2.1"/>', ""]),
    );
});

describe("pages", () => {
    breaks("no id", ["page/has-id"], change(GOOD, [' id="page-1"', ""]));
    breaks(
        "a space in the id",
        ["page/valid-id"],
        change(GOOD, ['id="page-1"', 'id="page 1"']),
    );
    breaks(
        "two with one id",
        ["page/unique-id"],
        change(GOOD, ['id="page-1"', 'id="cover-1"']),
    );
    breaks(
        "a copied page that kept all its ids",
        ["page/unique-id", "audio/unique-id"],
        withSecondPage(secondPage),
    );
    breaks(
        "no size",
        ["page/has-size-class"],
        change(GOOD, [
            "A5Portrait bloom-page numberedPage",
            "bloom-page numberedPage",
        ]),
    );
    breaks(
        "an unknown size",
        ["page/has-size-class"],
        change(GOOD, [
            "A5Portrait bloom-page numberedPage",
            "A5Vertical B5Landscape bloom-page numberedPage",
        ]),
    );
    breaks(
        "two sizes on one page",
        ["page/has-size-class"],
        change(GOOD, [
            "A5Portrait bloom-page numberedPage",
            "A5Portrait A4Portrait bloom-page numberedPage",
        ]),
    );
    breaks(
        "pages of different sizes",
        ["page/same-size"],
        change(GOOD, [
            "A5Portrait bloom-page numberedPage",
            "A4Portrait bloom-page numberedPage",
        ]),
    );
    breaks(
        "no margin box",
        ["page/has-margin-box", "page/expected-children"],
        change(GOOD, [
            `<div class="marginBox">\n        <div class="split-pane `,
            `<div>\n        <div class="split-pane `,
        ]),
    );
    breaks(
        "everything removed",
        ["page/margin-box-not-empty", "page/blank"],
        change(GOOD, [SPLIT, ""]),
    );
    breaks(
        "only the empty inner left, for a blank page",
        ["page/blank"],
        change(GOOD, [SPLIT, '<div class="split-pane-component-inner"></div>']),
    );
    breaks(
        "the label moved into the margin box",
        ["page/margin-box-not-empty"],
        change(GOOD, [SPLIT, `<div class="pageLabel"></div>${SPLIT}`]),
    );
    breaks(
        "content beside the margin box",
        ["page/expected-children"],
        change(GOOD, [
            '<div class="pageDescription" lang="en"></div>',
            "<div>note</div>",
        ]),
    );
    breaks(
        "a new page with no numberedPage",
        ["page/content-numbered"],
        change(GOOD, [
            "bloom-page numberedPage customPage side-left",
            "bloom-page customPage",
        ]),
    );
});

describe("the data div", () => {
    breaks(
        "a value with no key",
        ["data-div/keyed"],
        change(GOOD, [
            '<div data-book="contentLanguage1" lang="*">',
            '<div lang="*">',
        ]),
    );
    breaks(
        "a value with no lang",
        ["data-div/lang"],
        change(GOOD, [
            'data-book="contentLanguage1" lang="*"',
            'data-book="contentLanguage1"',
        ]),
    );
});

describe("text", () => {
    for (const [what, lang] of [
        ["no lang", ""],
        ["an empty lang", 'lang=""'],
    ])
        breaks(
            what,
            ["text/editable-has-lang"],
            change(GOOD, [
                'class="bloom-editable normal-style" lang="en"',
                `class="bloom-editable normal-style" ${lang}`,
            ]),
        );
    breaks(
        "a box with a language in a numberRow",
        ["text/editable-in-group"],
        change(GOOD, [
            SPLIT,
            '<div class="numberRow"><div class="bloom-editable" lang="en"><p>one</p></div></div>',
        ]),
    );
    breaks(
        "a span as the box",
        ["text/editable-is-div"],
        change(GOOD, [
            '<div class="bloom-editable normal-style" lang="z"><p></p></div>',
            '<span class="bloom-editable normal-style" lang="z"></span>',
        ]),
    );
    breaks(
        "a group in a group",
        ["text/group-not-nested"],
        change(GOOD, [
            '<div class="bloom-editable normal-style" lang="z"><p></p></div>',
            '<div class="bloom-translationGroup"><div class="bloom-editable" lang="z"></div></div>',
        ]),
    );
    breaks(
        "a group with no box",
        ["text/group-has-editable"],
        change(GOOD, [
            SPLIT,
            `${SPLIT}<div class="bloom-translationGroup"></div>`,
        ]),
    );
    breaks(
        "two boxes for one language",
        ["text/one-editable-per-language"],
        change(GOOD, ['lang="z"', 'lang="en"']),
    );
});

describe("styles", () => {
    for (const style of ["font-size: 20pt; color: red", "text-align: center"])
        breaks(
            `${style} on a text box`,
            ["style/no-inline-div-styling"],
            change(GOOD, [
                'class="bloom-editable normal-style" lang="en"',
                `class="bloom-editable normal-style" lang="en" style="${style}"`,
            ]),
        );
    breaks(
        "a color on some words",
        ["style/no-inline-text-formatting"],
        change(GOOD, [
            "<p>Title</p>",
            '<p><span style="color: red">Title</span></p>',
        ]),
    );
    breaks(
        "a style with no definition",
        ["style/named-style-defined"],
        change(GOOD, [
            "bloom-editable normal-style",
            "bloom-editable Shout-style",
        ]),
    );
    allows(
        "a style that customBookStyles.css defines",
        change(GOOD, [
            "bloom-editable normal-style",
            "bloom-editable Shout-style",
        ]),
        { "customBookStyles.css": ".Shout-style { color: red }" },
    );
    breaks(
        "the same selector twice",
        ["style/unique-user-modified-selectors"],
        change(GOOD, [
            ".normal-style > p {",
            ".normal-style { line-height: 1.2 !important; }\n.normal-style > p {",
        ]),
    );
});

const TOP_PANE =
    /<div class="split-pane-component position-top"[\s\S]*?(?=<div class="split-pane-divider)/.exec(
        GOOD,
    )[0];
const DIVIDER =
    '<div class="split-pane-divider horizontal-divider" style="bottom: 40%"></div>';

describe("origami", () => {
    breaks(
        "no direction",
        ["layout/split-pane-direction"],
        change(GOOD, ["split-pane horizontal-percent", "split-pane"]),
    );
    breaks(
        "two directions",
        ["layout/split-pane-direction"],
        change(GOOD, [
            "split-pane horizontal-percent",
            "split-pane horizontal-percent vertical-percent",
        ]),
    );
    breaks(
        "one pane removed",
        ["layout/two-panes"],
        change(GOOD, [TOP_PANE, ""]),
    );
    breaks(
        "one pane and the divider removed",
        ["layout/two-panes", "layout/one-divider"],
        change(GOOD, [TOP_PANE, ""], [DIVIDER, ""]),
    );
    allows(
        "a pane removed as Bloom does it: the content of the other takes the place of the split",
        change(GOOD, [
            SPLIT,
            /<div class="split-pane-component position-bottom"[^>]*>([\s\S]*?)<\/div>\s*<div class="split-pane-resize-shim">/.exec(
                SPLIT,
            )[1],
        ]),
    );
    breaks(
        "the divider removed",
        ["layout/one-divider"],
        change(GOOD, [DIVIDER, ""]),
    );
    breaks(
        "panes of the other direction",
        ["layout/pane-positions"],
        change(GOOD, ["position-top", "position-left"]),
    );
    breaks(
        "the divider of the other direction",
        ["layout/pane-positions"],
        change(GOOD, ["horizontal-divider", "vertical-divider"]),
    );
    breaks(
        "one size changed",
        ["layout/pane-sizes-pair"],
        change(GOOD, ["height: 40%", "height: 60%"]),
    );
    breaks(
        "one size removed",
        ["layout/pane-sizes-pair"],
        change(GOOD, [' style="height: 40%"', ""]),
    );
    breaks(
        "a pane with nothing in it",
        ["layout/pane-content"],
        change(GOOD, [
            TOP_PANE,
            '<div class="split-pane-component position-top" style="bottom: 40%"></div>',
        ]),
    );
    breaks(
        "content directly in a pane",
        ["layout/pane-content"],
        change(GOOD, [
            TOP_PANE,
            TOP_PANE.replace(' class="split-pane-component-inner"', ""),
        ]),
    );
    breaks(
        "a pane outside a split",
        ["layout/pane-in-split"],
        change(GOOD, [
            SPLIT,
            '<div class="split-pane-component position-bottom"><div class="split-pane-component-inner"><img src="a%20dog.png"/></div></div>',
        ]),
    );
    breaks(
        "an inner on its own",
        ["layout/pane-in-split"],
        change(GOOD, [
            SPLIT,
            '<div><div class="split-pane-component-inner"><img src="a%20dog.png"/></div></div>',
        ]),
    );
    breaks(
        "something else in a split",
        ["layout/split-children"],
        change(GOOD, [DIVIDER, `${DIVIDER}<div class="note"></div>`]),
    );
    breaks(
        "the class and size of a removed pane on the margin box",
        ["layout/margin-box-position"],
        change(GOOD, [
            `<div class="marginBox">\n        <div class="split-pane `,
            `<div class="marginBox position-top" style="bottom: 40%">\n        <div class="split-pane `,
        ]),
    );

    for (const [content, says] of [
        ["", /top pane holds nothing, and takes 60% of its split/],
        [
            '<div class="bloom-translationGroup"><div class="bloom-editable" lang="en"><p>&nbsp;</p></div></div>',
            /only an empty text box/,
        ],
        [
            '<div class="bloom-canvas"><img src="placeHolder.png"/></div>',
            /only the placeholder picture/,
        ],
    ])
        test(`layout/empty-pane: says "${says.source}"`, () => {
            covered.add("layout/empty-pane");
            const html = change(GOOD, [
                TOP_PANE,
                `<div class="split-pane-component position-top" style="bottom: 40%"><div class="split-pane-component-inner">${content}</div></div>`,
            ]);
            const { findings } = checkBook(makeBook(html));
            assert.deepEqual(ruleIds(findings), ["layout/empty-pane"]);
            assert.match(findings[0].message, says);
            assert.equal(findings[0].severity, "info");
            assert.deepEqual(findings[0].page, {
                position: 2,
                number: "1",
                id: "page-1",
            });
        });
});

describe("canvases", () => {
    const IMG = '<img src="a%20dog.png"/>';
    breaks(
        "a picture container with no picture",
        ["canvas/one-image-per-container", "layout/empty-pane"],
        change(GOOD, [IMG, ""]),
    );
    breaks(
        "an empty canvas",
        ["canvas/has-content", "layout/empty-pane"],
        change(GOOD, [
            /<div class="bloom-canvas [\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(
                GOOD,
            )[0],
            '<div class="bloom-canvas"></div>',
        ]),
    );
    breaks(
        "an empty element",
        ["canvas/element-content"],
        change(GOOD, [
            BACKGROUND,
            BACKGROUND + '<div class="bloom-canvas-element"></div>',
        ]),
    );
    breaks(
        "an element on an ordinary page that holds only what belongs on a cover",
        ["canvas/element-content"],
        change(GOOD, [
            BACKGROUND,
            BACKGROUND +
                '<div class="bloom-canvas-element"><div data-derived="languagesOfBook">Tok Pisin</div></div>',
        ]),
    );
    breaks(
        "an empty element in a stored cover",
        ["canvas/element-content"],
        change(GOOD, [
            '<div data-book="contentLanguage1"',
            '<div data-book="customOutsideFrontCover" lang="*"><div class="bloom-canvas"><div class="bloom-canvas-element"><div></div></div></div></div><div data-book="contentLanguage1"',
        ]),
    );
    const cropped = (frame, img) =>
        change(
            GOOD,
            [
                /(<div class="bloom-canvas-element [^>]*style=")[^"]*/.exec(
                    GOOD,
                )[0],
                `${/(<div class="bloom-canvas-element [^>]*style=")/.exec(GOOD)[0]}${frame}`,
            ],
            [IMG, IMG.replace("<img", `<img style="${img}"`)],
        );
    breaks(
        "a cropped picture that leaves a strip of its frame empty",
        ["canvas/crop-covers-frame"],
        cropped(
            "width: 200px; height: 100px",
            "width: 250px; left: -80px; top: 0px",
        ),
    );
    breaks(
        "a cropped picture that covers its frame",
        [],
        cropped(
            "width: 200px; height: 100px",
            "width: 250px; left: -50px; top: -10px",
        ),
    );
    const TEXT_BOX =
        '<div class="bloom-canvas-element"><div class="bloom-translationGroup"><div class="bloom-editable bloom-content1" lang="tpi"><p>Hi</p></div></div></div>';
    breaks(
        "a text box after the background picture",
        [],
        change(GOOD, [BACKGROUND, BACKGROUND + TEXT_BOX]),
    );
    breaks(
        "a background picture that covers a text box",
        ["canvas/background-first"],
        change(GOOD, [BACKGROUND, TEXT_BOX + BACKGROUND]),
    );
    breaks(
        "a link grid before the background picture, as in Bloom's Table of Contents page",
        [],
        change(GOOD, [
            BACKGROUND,
            `<div class="bloom-canvas-element"><div class="bloom-link-grid"></div></div>${BACKGROUND}`,
        ]),
    );
    const remembering = (left) =>
        change(GOOD, [
            BACKGROUND,
            `${BACKGROUND}<div class="bloom-canvas-element" style="left: 20px; top: 30px;"><div class="bloom-translationGroup"><div class="bloom-editable bloom-content1" lang="tpi" data-bubble-alternate="{\`lang\`:\`tpi\`,\`style\`:\`left: ${left}px; top: 30px;\`}"><p>Hi</p></div></div></div>`,
        ]);
    breaks("a bubble in its place", [], remembering(20));
    breaks(
        "a bubble that Bloom will move back",
        ["canvas/remembered-place"],
        remembering(90),
    );
    const moving = (start, end) =>
        change(GOOD, [
            '<div class="bloom-canvas bloom-has-canvas-element"',
            `<div class="bloom-canvas bloom-has-canvas-element" data-initialrect="${start}" data-finalrect="${end}"`,
        ]);
    breaks(
        "motion that Bloom can play",
        [],
        moving("0 0 0.75 0.75", "0.4 0.3 0.4 0.4"),
    );
    breaks(
        "motion that would stretch the picture",
        ["canvas/motion-rectangle"],
        moving("0 0 1 1", "0.4 0.3 0.2 0.6"),
    );
    breaks(
        "an element outside a canvas",
        ["canvas/element-in-canvas"],
        change(GOOD, [
            '<div class="bloom-canvas bloom-has-canvas-element">',
            "<div>",
        ]),
    );
    breaks(
        "a canvas outside every page",
        ["canvas/in-page", "structure/stray-body-content"],
        change(GOOD, [
            "  </body>",
            `<div class="bloom-canvas">${IMG}</div></body>`,
        ]),
    );
    breaks(
        "a bare picture in a canvas that says it has elements",
        ["canvas/has-content"],
        change(GOOD, [
            /<div class="bloom-canvas-element [\s\S]*?<\/div>\s*<\/div>/.exec(
                GOOD,
            )[0],
            IMG,
        ]),
    );
    // The sample book is in English. The pages that these add are in French.
    const kLanguages = "text/language-not-shown";
    const inFrench = (setting) => [
        'data-default-languages="auto">\n                <div class="bloom-editable normal-style" lang="en">',
        `${setting}><div class="bloom-editable normal-style" lang="fr">`,
    ];
    const kSettings =
        "<Collection><Language1Iso639Code>en</Language1Iso639Code><Language2Iso639Code>fr</Language2Iso639Code><Language3Iso639Code>pt</Language3Iso639Code></Collection>";
    const kGroup =
        '<div class="bloom-translationGroup normal-style" data-default-languages="auto">';
    const quizGroup = (setting) =>
        `<div class="bloom-translationGroup" ${setting}><div class="bloom-editable" lang="fr"><p>Oui</p></div></div>`;
    const asQuiz = (setting) => [
        [
            'side-left" data-page=""',
            'side-left" data-activity="x" data-page=""',
        ],
        [kGroup, quizGroup(setting) + kGroup],
    ];
    for (const [name, expected, ...changes] of [
        ["words in another language", [kLanguages], inFrench("")],
        [
            "words in the book's second language, in a group for its first",
            [kLanguages],
            inFrench('data-default-languages="V"'),
            [
                '<div data-book="contentLanguage1"',
                '<div data-book="contentLanguage2" lang="*">fr</div><div data-book="contentLanguage1"',
            ],
        ],
        [
            "words in the book's second language",
            [],
            inFrench('data-default-languages="auto"'),
            [
                '<div data-book="contentLanguage1"',
                '<div data-book="contentLanguage2" lang="*">fr</div><div data-book="contentLanguage1"',
            ],
        ],
        [
            "a group that shows the collection's second language",
            [],
            inFrench('data-default-languages="N1"'),
        ],
        [
            "a group that shows the collection's third language",
            [kLanguages],
            inFrench('data-default-languages="N2"'),
        ],
        [
            "a group that names the language",
            [],
            inFrench('data-default-languages="V, fr"'),
        ],
        [
            "a book whose first language is not in the collection any more",
            [],
            ['lang="*">en<', 'lang="*">xyz<'],
        ],
        [
            "one box of a page in another language",
            [],
            [kGroup, quizGroup("") + kGroup],
        ],
        [
            "one box of a game in another language",
            [kLanguages],
            ...asQuiz('data-default-languages="L1"'),
        ],
        [
            "the instruction at the top of a game, as Bloom's own pages have it",
            [],
            ...asQuiz('data-hint="GameHeader-style"').map(([from, to]) => [
                from,
                to.replace(
                    'bloom-translationGroup" data-hint="GameHeader-style"',
                    'bloom-translationGroup GameHeader-style"',
                ),
            ]),
        ],
        [
            "one box of a game that says which language it shows",
            [],
            ...asQuiz('data-default-languages="N1"'),
        ],
    ])
        test(`${expected.join()}: ${name}`, () => {
            if (expected.length) covered.add(kLanguages);
            const parent = fs.mkdtempSync(path.join(scratch, "languages-"));
            fs.writeFileSync(path.join(parent, "x.bloomCollection"), kSettings);
            const book = makeBook(change(GOOD, ...changes), {}, "Book", parent);
            assert.deepEqual(ruleIds(checkBook(book).findings), expected);
        });
    test("--html-only does not read the languages of the collection around the book", () => {
        const parent = fs.mkdtempSync(path.join(scratch, "languages-"));
        fs.writeFileSync(path.join(parent, "x.bloomCollection"), kSettings);
        const book = makeBook(
            change(GOOD, inFrench('data-default-languages="N2"')),
            {},
            "Book",
            parent,
        );
        assert.deepEqual(ruleIds(checkBook(book).findings), [kLanguages]);
        assert.deepEqual(
            ruleIds(checkBook(book, { htmlOnly: true }).findings),
            [],
        );
    });
    breaks(
        "a role of the collection, when the collection is not known",
        [],
        change(GOOD, inFrench('data-default-languages="N1"')),
    );
    const game = (activity, content, classes = "") =>
        change(
            GOOD,
            [
                'side-left" data-page=""',
                `side-left ${classes}" data-activity="${activity}" data-page=""`,
            ],
            [BACKGROUND, BACKGROUND + content],
        );
    const thing = (id) =>
        `<div class="bloom-canvas-element" data-draggable-id="${id}"><div class="bloom-imageContainer">${IMG}</div></div>`;
    const target = (id) => `<div data-target-of="${id}"></div>`;
    const drag = "drag-image-to-target";
    const configured = (attributes, content = "", activity = drag) =>
        game(activity, content).replace(
            `data-activity="${activity}"`,
            `data-activity="${activity}" ${attributes}`,
        );
    const script = 'data-game-script="play.js"';
    const moduleFiles = {
        "play.js":
            'throw Error("validator executed book code"); export function declareWhatGameNeeds() {} export function startGame() {}',
    };
    breaks(
        "scripted drag without a target",
        [],
        configured(script, thing("tool")),
        moduleFiles,
    );
    breaks("missing game module", ["game/script-file"], configured(script));
    breaks("invalid module syntax", ["game/script-file"], configured(script), {
        "play.js": "export function {",
    });
    breaks("missing module export", ["game/script-file"], configured(script), {
        "play.js": "export const startGame = () => ({});",
    });
    breaks(
        "task values and per-task tries",
        [],
        configured(
            script +
                ` data-game-tasks='[{"values":{"goal":2},"allowTries":1}]' data-game-settings='{"showCheckButton":false}'`,
        ),
        moduleFiles,
    );
    breaks(
        "bad settings JSON",
        ["game/configuration"],
        configured("data-game-settings='{'"),
    );
    breaks(
        "string instead of a boolean",
        ["game/configuration"],
        configured(`data-game-settings='{"shuffleOptions":"false"}'`),
    );
    breaks(
        "missing destination",
        ["game/configuration"],
        configured(`data-game-settings='{"goToPageWhenFinished":"missing"}'`),
    );
    breaks(
        "empty task list",
        ["game/configuration"],
        configured(script + " data-game-tasks='[]'"),
        moduleFiles,
    );
    breaks(
        "invalid task tries",
        ["game/configuration"],
        configured(script + ` data-game-tasks='[{"allowTries":0}]'`),
        moduleFiles,
    );
    breaks(
        "rounds, some skipped, that are drawn at random",
        [],
        configured(
            script +
                ` data-game-script-uses="rounds" data-game-tasks='[{"values":{"goal":2}},{"values":{"goal":3},"skip":true}]' data-game-settings='{"showCheckButton":false,"shuffleTasks":true,"stopAfterTasks":1}'`,
        ),
        moduleFiles,
    );
    breaks(
        "every round skipped",
        ["game/configuration"],
        configured(script + ` data-game-tasks='[{"skip":true}]'`),
        moduleFiles,
    );
    breaks(
        "no rounds to play",
        ["game/configuration"],
        configured(`data-game-settings='{"stopAfterTasks":0}'`),
    );
    breaks(
        "misspelled game setting",
        ["game/configuration"],
        configured(`data-game-settings='{"showCheckButon":false}'`),
    );
    breaks(
        "what the script uses",
        [],
        configured(script + ' data-game-script-uses="theme allowTriesPerTask"'),
        moduleFiles,
    );
    breaks(
        "misspelled name of what the script uses",
        ["game/configuration"],
        configured(script + ' data-game-script-uses="themes"'),
        moduleFiles,
    );
    // Pages whose game is in the book's record, as when Bloom has opened the book.
    const kGame = {
        id: "g1",
        name: "Game 1",
        settings: { allowTriesPerTask: 2 },
        script: "play.js",
        scriptUses: "theme rounds",
        levels: [
            {
                id: "l1",
                rounds: [{ values: { goal: 2, word: { en: "a <b> & c" } } }],
                shuffleRounds: true,
                stopAfterRounds: 1,
            },
            { id: "l2", rounds: [] },
        ],
    };
    const kPlayed =
        'data-game="g1" data-game-level="l2" data-played-by-script="true"';
    const inGame = (changes, marks = kPlayed, content = thing("tool")) =>
        withRecord(JSON.stringify([{ ...kGame, ...changes }]), marks, content);
    const withRecord = (json, marks = kPlayed, content = thing("tool")) =>
        change(configured(marks, content), [
            '<div data-book="contentLanguage1"',
            `<div data-book="games" lang="*">${json.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</div>
      <div data-book="contentLanguage1"`,
        ]);
    allows("a page that the script of its game plays", inGame(), moduleFiles);
    test("a page plays with the script, the settings and the rounds of its game", () => {
        const inPlay = (level, own) => {
            const attrs = attributesInPlay(
                inGame(
                    {},
                    `data-game="g1" data-played-by-script="true" ${level} data-game-settings='${JSON.stringify(own)}'`,
                ),
                "page-1",
            );
            return {
                script: attrs["data-game-script"],
                settings: JSON.parse(attrs["data-game-settings"]),
                rounds: JSON.parse(attrs["data-game-tasks"]),
            };
        };
        // Of the settings of a game, what the page itself says does not count.
        const own = { showCheckButton: false, scoring: "firstTry" };
        const settings = { showCheckButton: false, allowTriesPerTask: 2 };
        const first = {
            script: "play.js",
            settings: { ...settings, shuffleTasks: true, stopAfterTasks: 1 },
            rounds: kGame.levels[0].rounds,
        };
        assert.deepEqual(inPlay("", own), first);
        assert.deepEqual(inPlay('data-game-level="gone"', own), first);
        assert.deepEqual(inPlay('data-game-level="l2"', own), {
            script: "play.js",
            settings: { ...settings, shuffleTasks: false },
            rounds: [{}],
        });
    });
    breaks("a missing script of a game", ["game/script-file"], inGame());
    breaks(
        "a script of a game that lacks an export",
        ["game/script-file"],
        inGame(),
        { "play.js": "export const startGame = () => ({});" },
    );
    breaks(
        "a script of a game on a page that plays as its own kind",
        ["game/targets"],
        inGame({}, 'data-game="g1"'),
        moduleFiles,
    );
    for (const [name, changes] of [
        ["a wrong setting", { settings: { allowTriesPerTask: 0 } }],
        [
            "a setting of a page",
            { settings: { goToPageWhenFinished: "page-1" } },
        ],
        ["a wrong name of what the script uses", { scriptUses: "themes" }],
        ["a round", { levels: [{ id: "l2", rounds: [{ allowTries: 0 }] }] }],
        [
            "only skipped rounds",
            { levels: [{ id: "l2", rounds: [{ skip: true }] }] },
        ],
        [
            "a wrong number of rounds",
            { levels: [{ id: "l2", rounds: [{}], stopAfterRounds: 0 }] },
        ],
        ["no level that the page starts", { levels: kGame.levels.slice(0, 1) }],
    ])
        breaks(
            `a game with ${name}`,
            ["game/configuration"],
            inGame(changes),
            moduleFiles,
        );
    for (const [name, html] of [
        ["a record of games that is no JSON", withRecord("[{")],
        [
            "a record of games that is no list",
            withRecord(JSON.stringify({ g1: kGame })),
        ],
        ["a game without an id", withRecord('[{"name":"Game 1"}]', "")],
        [
            "a level without rounds",
            inGame({ levels: [{ id: "l1" }, kGame.levels[1]] }),
        ],
        ["two games of one id", withRecord(JSON.stringify([kGame, kGame]))],
        ["a page of a game that is not there", inGame({ id: "g2" })],
        [
            "a game without the script that is to play the page",
            inGame({ script: undefined }),
        ],
    ])
        breaks(
            name,
            ["game/record"],
            html.replace(thing("tool"), thing("tool") + target("tool")),
            moduleFiles,
        );
    test("game/configuration: a button that starts a level that is gone", () => {
        const button = (level) =>
            thing("tool") +
            `<div class="bloom-canvas-element" data-href="#page-1" data-game-level="${level}"><div class="bloom-imageContainer">${IMG}</div></div>`;
        const rules = (level) =>
            rulesFor(inGame({}, kPlayed, button(level)), moduleFiles);
        assert.deepEqual(rules("l1"), []);
        assert.deepEqual(rules("gone"), ["game/configuration"]);
    });
    describe("Game Media", () => {
        const row = (id, others = "") =>
            `<div class="bloom-cell" data-content-type="image"${id && ` data-game-media-id="${id}"`}><img src="a.png" alt=""/></div>` +
            `<div class="bloom-cell" data-content-type="text"${others}></div><div class="bloom-cell" data-content-type="video"></div>`;
        // The problems with the game when its first level has these, and the Game Media page these rows.
        const problems = (
            level,
            rows = row("cow") + row("dog"),
            hide = "bloom-hide-in-player",
        ) =>
            rulesFor(
                inGame({
                    levels: [{ ...kGame.levels[0], ...level }, kGame.levels[1]],
                }).replace(
                    "</body>",
                    `<div class="bloom-page ${hide} bloom-game-media-page" id="media" data-tool-id="game" data-game="g1"><div class="marginBox"><div class="bloom-table game-media-table">${rows}</div></div></div></body>`,
                ),
                moduleFiles,
            ).filter((rule) => rule === "game/configuration");
        const round = (media) => ({
            values: { goal: 2, word: { en: "a" } },
            media,
        });
        const uses = { mediaPage: "media", rounds: [round("cow"), round()] };
        test("allows a level that uses a Game Media page", () =>
            assert.deepEqual(problems(uses), []));
        test("game/configuration: a Game Media page that readers would see", () =>
            assert.deepEqual(problems(uses, undefined, ""), [
                "game/configuration",
            ]));
        for (const [name, level, rows] of [
            ["a row without its page", { rounds: [round("cow")] }],
            [
                "a page that is no Game Media page",
                { ...uses, mediaPage: "page-1" },
            ],
            ["a row that is gone", { ...uses, rounds: [round("cat")] }],
            ["two rows of one id", uses, row("cow") + row("cow")],
            ["an image without an id", uses, row("cow") + row("")],
            [
                "an id on another cell",
                uses,
                row("cow", ' data-game-media-id="x"'),
            ],
            [
                "a row without a video cell",
                uses,
                row("cow").replace(/<div[^>]*"video"><\/div>/, ""),
            ],
        ])
            test(`game/configuration: ${name}`, () =>
                assert.deepEqual(problems(level, rows), [
                    "game/configuration",
                ]));
    });
    // A page with a theme of its own, and where its rule is.
    const themed = game(drag, thing("tool"), "game-theme-night-sky").replace(
        "data-activity",
        `${script} data-activity`,
    );
    const themeRule = (name) =>
        `.bloom-page.game-theme-${name} { --game-primary-color: white; }`;
    const withRuleIn = (file, css = themeRule("night-sky")) => ({
        ...moduleFiles,
        [file]: css,
    });
    breaks(
        "a theme of Bloom's own",
        [],
        change(themed, ["night-sky", "coral-reef"]),
        moduleFiles,
    );
    breaks(
        "a theme with a rule in the book",
        [],
        themed,
        withRuleIn("customBookStyles2.css"),
    );
    breaks("a theme without a rule", ["game/theme"], themed, moduleFiles);
    breaks(
        "a theme whose rule has a longer name, or is in a comment",
        ["game/theme"],
        themed,
        withRuleIn(
            "customBookStyles2.css",
            `/* ${themeRule("night-sky")} */ ${themeRule("night-sky-2")}`,
        ),
    );
    breaks(
        "a theme that Bloom has replaced because it had no rule",
        ["game/theme"],
        change(themed, [
            'game-theme-night-sky"',
            'game-theme-blue-on-white" data-missing-game-theme="night-sky"',
        ]),
        moduleFiles,
    );
    breaks(
        "a theme in a stylesheet that the old look does not use",
        ["game/theme"],
        themed,
        {
            ...withRuleIn("customBookStyles2.css"),
            "appearance.json": '{"cssThemeName":"legacy-5-6"}',
        },
    );
    test("game/theme: the collection's stylesheet counts, and not the book's old copy of it", () => {
        const parent = fs.mkdtempSync(path.join(scratch, "themes-"));
        fs.writeFileSync(path.join(parent, "x.bloomCollection"), kSettings);
        const book = makeBook(
            themed,
            withRuleIn("customCollectionStyles.css"),
            "Book",
            parent,
        );
        const themeFindings = () =>
            checkBook(book).findings.filter((f) => f.rule === "game/theme");
        assert.equal(themeFindings().length, 1);
        fs.writeFileSync(
            path.join(parent, "customCollectionStyles.css"),
            themeRule("night-sky"),
        );
        assert.equal(themeFindings().length, 0);
    });
    test("Bloom's own game themes are those that the validator knows", () => {
        const less = fs.readFileSync(
            path.join(
                here,
                "../../../src/content/templates/template books/Games/gamesThemes.less",
            ),
            "utf8",
        );
        assert.deepEqual(
            [...less.matchAll(/^\.bloom-page\.game-theme-([\w-]+)/gm)]
                .map((match) => match[1])
                .sort(),
            builtInGameThemes,
        );
    });
    const bucket = (holds, count) =>
        `<div data-target-of="a" data-target-holds="${holds}" data-target-count="${count}"></div>`;
    breaks(
        "counting pieces into a bucket",
        [],
        game(drag, thing("a").repeat(2) + bucket("any", "2")),
    );
    breaks(
        "count above capacity",
        ["game/targets"],
        game(drag, thing("a") + bucket("1", "2")),
    );
    breaks(
        "too few pieces across counted targets",
        ["game/targets"],
        game(drag, thing("a").repeat(3) + bucket("any", "2").repeat(2)),
    );
    const drawer = (id = "row", more = "", inside = "") =>
        `<div class="bloom-canvas-element game-drawer" data-drawer-id="${id}" style="left: 9px; top: 9px; width: 300px; height: 100px" ${more}><div tabindex="0" class="game-drawer-tray"></div>${inside}</div>`;
    const stored = (marks = 'data-in-drawer="row"', height = 80, names = "") =>
        thing("a").replace(
            'canvas-element"',
            `canvas-element ${names}" ${marks} style="left: 2000px; top: 9px; width: 90px; height: ${height}px"`,
        );
    const inTarget = (content) => game(drag, content + target("a"));
    allows(
        "a drawer with a piece that stands past its end",
        inTarget(drawer() + stored()),
    );
    allows(
        "a drawer with options, and a picture that fits without a card",
        inTarget(
            drawer(
                "row",
                'data-drawer-swipe="false" data-drawer-controls="buttons" data-drawer-ends="leave" data-drawer-cards="false" data-drawer-background="none"',
            ) + stored(undefined, 95),
        ),
    );
    allows(
        "a drawer that only its stacks scroll",
        inTarget(drawer("row", 'data-drawer-swipe="false"') + stored()),
    );
    for (const [name, content] of [
        ["a thing that names no drawer", stored()],
        ["a drawer with nothing in it", drawer() + thing("a")],
        ["two drawers with one id", drawer() + drawer() + stored()],
        ["a thing higher than its drawer", drawer() + stored(undefined, 120)],
        ["a drawer that comes after its thing", stored() + drawer()],
        [
            "a part of the Correct screen in a drawer",
            drawer() + stored(undefined, 80, "drag-item-correct"),
        ],
        [
            "a saved arrow",
            drawer("row", "", '<button class="game-drawer-control"></button>') +
                stored(),
        ],
        [
            "an option that Bloom does not have",
            drawer("row", 'data-drawer-controls="arrows"') + stored(),
        ],
        [
            "a background that Bloom does not have",
            drawer("row", 'data-drawer-background="red"') + stored(),
        ],
        [
            "no way to scroll",
            drawer(
                "row",
                'data-drawer-swipe="false" data-drawer-ends="leave"',
            ) + stored(),
        ],
        [
            "a kind of end that Bloom does not have",
            drawer("row", 'data-drawer-ends="pile"') + stored(),
        ],
        [
            "a picture that fits only without its card",
            drawer() + stored(undefined, 95),
        ],
    ])
        breaks(name, ["game/drawer"], inTarget(content));
    const stackOfAnswers = (marks, options = "") =>
        game(
            "multiple-choice",
            drawer("row", options) +
                stored(
                    undefined,
                    80,
                    "game-choice game-choice-correct",
                ).replace('data-draggable-id="a"', ""),
        ).replace(
            'data-activity="multiple-choice"',
            (all) => `${all} ${marks}`,
        );
    breaks(
        "a stack that covers the circles beside the answers",
        ["game/drawer"],
        stackOfAnswers("", 'data-drawer-ends="stack"'),
    );
    allows(
        "a stack of answers without circles",
        stackOfAnswers(
            'data-show-choice-markers="false"',
            'data-drawer-ends="stack"',
        ),
    );
    allows(
        "answers with circles in a drawer that does not say what its ends do",
        stackOfAnswers(""),
    );
    const tile = (id, text, lang = "en") =>
        `<div class="bloom-canvas-element" data-draggable-id="${id}"><div class="bloom-translationGroup"><div class="bloom-editable a-style" lang="${lang}"><p>${text}</p></div></div></div>${target(id)}`;
    const asking = (mark = 'data-get-attention="gentle-pulse"') =>
        thing("a").replace(' data-draggable-id="a"', ` ${mark}`);
    const kHand = 'data-get-attention="dragging-hand"';
    const handOn = (piece) =>
        piece.replace("data-draggable-id", `${kHand} data-draggable-id`);
    allows("a play button that pulses", game(drag, asking()));
    allows("a hand on a piece", inTarget(handOn(thing("a"))));
    allows(
        "a hand on a thing in a drawer",
        inTarget(drawer() + handOn(stored())),
    );
    for (const [name, html] of [
        [
            "a way to get attention that is none",
            game(drag, asking('data-get-attention="true"')),
        ],
        ["a dragging hand on a thing to tap", game(drag, asking(kHand))],
        [
            "a dragging hand in a drawer that only takes taps",
            game(
                drag,
                drawer("row", 'data-drawer-use="tap"') +
                    stored(`data-in-drawer="row" ${kHand}`).replace(
                        ' data-draggable-id="a"',
                        "",
                    ),
            ),
        ],
        [
            "attention inside the canvas element",
            game(
                drag,
                asking("").replace(
                    'class="bloom-imageContainer"',
                    '$& data-get-attention="wiggle"',
                ),
            ),
        ],
        [
            "attention for a target",
            game(
                drag,
                thing("a") +
                    target("a").replace(
                        "<div",
                        '<div data-get-attention="wiggle"',
                    ),
            ),
        ],
        [
            "attention on a page that is no game",
            change(GOOD, [BACKGROUND, BACKGROUND + asking()]),
        ],
        ["three things that ask at once", game(drag, asking().repeat(3))],
        [
            "the hand that play adds",
            game(drag, '<div class="game-hand"></div>'),
        ],
    ])
        breaks(name, ["game/attention"], html);
    const sides = (left, right, top, bottom) =>
        `left: ${left} !important; right: ${right} !important; top: ${top} !important; bottom: ${bottom} !important`;
    const buttons = (check, tryAgain, showAnswer) =>
        [
            ["check", check],
            ["try-again", tryAgain],
            ["show-correct", showAnswer],
        ]
            .map(
                ([name, style]) =>
                    `<button class="${name}-button page-content game-button" style="${style}"></button>`,
            )
            .join("");
    const atRight = buttons(
        sides("auto", "2%", "3%", "auto"),
        sides("auto", "calc(2% + 60px)", "3%", "auto"),
        sides("auto", "2%", "3%", "auto"),
    );
    const kMoved = 'data-game-buttons="right 2% top 3%"';
    const row = (marks, content) => configured(marks, content);
    allows("buttons at the upper right", row(kMoved, atRight));
    allows(
        "buttons in the middle, and elsewhere after a wrong answer",
        row(
            'data-game-buttons="center 50% bottom 0%" data-game-buttons-wrong="left 1.5% bottom 2%"',
            buttons(
                sides("calc(50% - 25px)", "auto", "auto", "0%"),
                sides("1.5%", "auto", "auto", "2%"),
                sides("calc(1.5% + 60px)", "auto", "auto", "2%"),
            ),
        ),
    );
    allows(
        "Try Again alone where Check was",
        row(
            `${kMoved} data-game-settings='{"offerShowAnswer":false}'`,
            atRight.replace("calc(2% + 60px)", "2%"),
        ),
    );
    const boxAt = (left, top) =>
        thing("a").replace(
            'data-draggable-id="a"',
            `data-draggable-id="a" style="left: ${left}px; top: ${top}px; width: 90px; height: 40px"`,
        ) + target("a");
    allows("a piece beside the buttons", row(kMoved, atRight + boxAt(20, 20)));
    for (const [name, html] of [
        [
            "buttons at a place that is none",
            row('data-game-buttons="right 120% top 3%"', atRight),
        ],
        [
            "a place in pixels",
            row('data-game-buttons="right 2px top 3px"', atRight),
        ],
        ["a place without buttons", row(kMoved, "")],
        [
            "Try Again elsewhere than the page says",
            row(kMoved, atRight.replace("calc(2% + 60px)", "130px")),
        ],
        [
            "Check on a piece",
            row(
                'data-game-buttons="left 2% top 3%"',
                atRight
                    .replaceAll(
                        "auto !important; right",
                        "2% !important; right",
                    )
                    .replace(
                        "left: 2% !important; right: calc(2% + 60px)",
                        "left: 2% !important; right: auto",
                    )
                    .replaceAll("right: 2%", "right: auto")
                    .replace(
                        /(show-correct[^>]*left: )2%/,
                        "$1calc(2% + 60px)",
                    ) + boxAt(20, 20),
            ),
        ],
        [
            "the row that Bloom shows",
            game(drag, '<div class="game-finished-buttons"></div>'),
        ],
    ])
        breaks(name, ["game/buttons"], html);
    const pulsing = (settings, way = "gentle-pulse") =>
        row(
            `data-next-button-animation="${way}" data-game-settings='${JSON.stringify(settings)}'`,
            atRight,
        );
    allows("Next that pulses", pulsing({ allowTriesPerTask: 2 }));
    for (const [name, html] of [
        ["a hand on Next", pulsing({ allowTriesPerTask: 2 }, "tapping-hand")],
        ["a page that never shows Next", pulsing({ showCheckButton: false })],
        [
            "a page that shuffles, without Check, and never shows Next",
            pulsing({ showCheckButton: false, shuffleOptions: true }),
        ],
    ])
        breaks(name, ["game/buttons"], html);
    const inGameWithNext = (settings) =>
        inGame(
            { settings },
            'data-game="g1" data-next-button-animation="gentle-pulse"',
            atRight + thing("tool") + target("tool"),
        );
    allows(
        "Next that pulses because of a setting of the game",
        inGameWithNext({ allowTriesPerTask: 2 }),
    );
    breaks(
        "a page of a game whose settings bring no Next",
        ["game/buttons"],
        inGameWithNext({}),
    );
    const spell = (letters, lang) =>
        game(drag, letters.map((l, i) => tile(`p${i}`, l, lang)).join(""));
    const forTranslators = (html) =>
        rulesFor(html).filter((r) => r === "game/one-language-only");
    test("game/one-language-only: letter tiles in a language that others translate from", () => {
        covered.add("game/one-language-only");
        assert.equal(forTranslators(spell(["d", "o", "g"], "en")).length, 1);
        assert.equal(forTranslators(spell(["1", "2", "3"], "en")).length, 0);
        assert.equal(forTranslators(spell(["dog", "o", "g"], "en")).length, 0);
        assert.equal(forTranslators(spell(["d", "o", "g"], "kqq")).length, 0);
    });
    breaks("game module supplied by a re-export", [], configured(script), {
        "play.js":
            'export { startGame, declareWhatGameNeeds } from "./game.js";',
    });
    breaks(
        "task value with mixed types",
        ["game/configuration"],
        configured(
            script + ` data-game-tasks='[{"values":{"pieces":[1,"word"]}}]'`,
        ),
        moduleFiles,
    );
    const choice =
        '<div class="bloom-canvas-element game-choice game-choice-correct"><div class="bloom-imageContainer">' +
        IMG +
        "</div></div>";
    breaks(
        "two correct selections",
        [],
        configured(
            'data-choice-mode="multiple"',
            choice.repeat(2),
            "multiple-choice",
        ),
    );
    breaks(
        "two correct radio answers",
        ["game/right-answer"],
        configured(
            'data-choice-mode="single"',
            choice.repeat(2),
            "multiple-choice",
        ),
    );
    breaks(
        "a game of dragging",
        [],
        game(drag, thing("a") + thing("b") + target("a")),
    );
    breaks(
        "a target of nothing",
        ["game/targets"],
        game(drag, thing("a") + target("")),
    );
    breaks(
        "things to drag without a target",
        ["game/targets"],
        game(drag, thing("a")),
    );
    breaks(
        "a game that Bloom will shuffle",
        ["game/targets"],
        game(drag, thing("a") + target("a"), "draggables-need-shuffling"),
    );
    breaks(
        "two interchangeable targets and a spare piece",
        [],
        game(drag, thing("a").repeat(3) + target("a").repeat(2)),
    );
    breaks(
        "too few matching pieces to fill both targets",
        ["game/targets"],
        game(drag, thing("a") + thing("b") + target("a").repeat(2)),
    );
    const choices = (...roles) =>
        `<div class="bloom-canvas-element"><div class="bloom-rectangle">${roles.map((r) => `<div class="player-button" data-activityRole="${r}-answer">x</div>`).join("")}</div></div>`;
    breaks(
        "one right choice",
        [],
        game("simple-dom-choice", choices("correct", "wrong")),
    );
    breaks(
        "two right choices",
        ["game/right-answer"],
        game("simple-dom-choice", choices("correct", "correct")),
    );
    const quiz = (words) =>
        `<div class="bloom-canvas-element"><div class="bloom-rectangle"><div class="checkbox-and-textbox-choice correct-answer">${words}</div></div></div>`;
    breaks("a quiz", [], game("simple-checkbox-quiz", quiz("Yes")));
    breaks(
        "a quiz whose right answer is empty",
        ["game/right-answer"],
        game("simple-checkbox-quiz", quiz("")),
    );
    breaks(
        "words to put in order",
        ["game/right-answer"],
        game("drag-sort-sentence", ""),
    );
    const widget = (inside, classes = "") =>
        `<div class="bloom-canvas-element"><div class="bloom-widgetContainer ${classes}">${inside}</div></div>`;
    breaks(
        "a place for a widget",
        [],
        game("", widget("", "bloom-noWidgetSelected")),
    );
    breaks(
        "a widget whose file is not there",
        ["game/widget"],
        game(
            "iframe",
            widget('<iframe src="activities/a/index.html"></iframe>'),
        ),
    );
    breaks(
        "a sound that is not there",
        ["game/sound-missing"],
        change(GOOD, [
            'id="page-1"',
            'id="page-1" data-correct-sound="yay.webm" data-wrong-sound="none"',
        ]),
    );
    const oldContainer = change(GOOD, [
        /<div class="bloom-canvas [\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(
            GOOD,
        )[0],
        `<div class="bloom-imageContainer">${IMG}</div>`,
    ]);
    breaks(
        "the old structure in a book of a new Bloom",
        ["canvas/container-in-element"],
        oldContainer,
    );
    allows(
        "the old structure in a book that a new Bloom has not saved",
        change(oldContainer, [
            '"maintenanceLevel" content="14"',
            '"maintenanceLevel" content="4"',
        ]),
    );
});

describe("the files of the book", () => {
    breaks("a picture", ["image/file-missing"], GOOD, {
        "a dog.png": undefined,
    });
    breaks(
        "a picture in a style",
        ["image/file-missing"],
        change(GOOD, [
            '<img src="a%20dog.png"/>',
            '<img src="a%20dog.png"/><div style="background-image: url(\'other (2).png\')"></div>',
        ]),
    );
    breaks(
        "a video",
        ["video/file-missing"],
        change(GOOD, [
            SPLIT,
            `${SPLIT}<div class="bloom-videoContainer"><video><source src="video/x.mp4#t=1,2"/></video></div>`,
        ]),
    );
    const twoSentences = [
        "Hello.</span>",
        'Hello.</span> <span id="s2" class="audio-sentence">Bye.</span>',
    ];
    breaks(
        "one recording of two",
        ["audio/file-missing"],
        change(GOOD, twoSentences, [
            'class="bloom-editable normal-style" lang="en"',
            'class="bloom-editable normal-style bloom-visibility-code-on" lang="en"',
        ]),
    );
    breaks(
        "the same in a language that does not show",
        ["audio/unseen-file-missing"],
        change(GOOD, twoSentences),
    );
    breaks(
        "a sentence with no id",
        ["audio/has-id"],
        change(GOOD, [
            "Hello.</span>",
            'Hello.</span> <span class="audio-sentence">Bye.</span>',
        ]),
    );
    breaks(
        "text changed after it was recorded",
        ["audio/text-changed"],
        change(GOOD, ["Hello.</span>", "Hullo.</span>"]),
    );
    breaks(
        "two times and one segment",
        ["audio/timings-match"],
        change(GOOD, [
            'class="bloom-editable normal-style" lang="en"><p><span id="s1" class="audio-sentence"',
            'id="s1" class="bloom-editable normal-style audio-sentence bloom-postAudioSplit" data-audiorecordingendtimes="1.0 2.0" lang="en"><p><span class="bloom-highlightSegment"',
        ]),
    );
    breaks(
        "background music",
        ["audio/music-missing"],
        change(GOOD, [
            'id="page-1"',
            'id="page-1" data-backgroundaudio="tune.mp3"',
        ]),
    );
    breaks("no meta.json", ["meta/present"], GOOD, { "meta.json": undefined });
    breaks("a broken meta.json", ["meta/present"], GOOD, { "meta.json": "{" });
    breaks("no bookInstanceId", ["meta/instance-id"], GOOD, {
        "meta.json": "{}",
    });
    breaks(
        "a different id in the HTML",
        ["meta/id-matches-html"],
        change(GOOD, [
            "<head>",
            '<head><meta name="bloomBookId" content="other"/>',
        ]),
    );
    breaks("a broken appearance.json", ["appearance/parses"], GOOD, {
        "appearance.json": "{ not json",
    });

    test("reads src attributes as a browser does", () => {
        assert.equal(fileOfSrc("a%20dog.png?123"), "a dog.png");
        assert.equal(fileOfSrc("100%.png"), "100%.png");
        for (const src of [
            "data:image/png;base64,x",
            "https://x.org/a.png",
            "/bloom/api/branding/image?id=logo.png",
        ])
            assert.equal(fileOfSrc(src), undefined);
    });
});

describe("the parser", () => {
    test("keeps > inside quotes, decodes entities and counts lines", () => {
        const { root, problems } = parseHtml(
            '<!-- <div> -->\r\n<div\r\n title="a > b &amp; c" data-x=1>T&#39;s&nbsp;<br><img src="x"></div>',
        );
        const [div] = root.children;
        assert.deepEqual(problems, []);
        assert.deepEqual(div.attrs, { title: "a > b & c", "data-x": "1" });
        assert.equal(div.line, 2);
        assert.equal(div.text(), "T's\u00a0");
        assert.deepEqual(
            div.children.map((c) => c.tag),
            ["br", "img"],
        );
    });
    test("does not read tags in scripts and styles", () => {
        const { root, problems } = parseHtml(
            "<style>a > b { content: '<div>' }</style><p>x</p>",
        );
        assert.deepEqual(problems, []);
        assert.deepEqual(
            root.children.map((c) => c.tag),
            ["style", "p"],
        );
    });
    test("does not split a style at a ; inside url()", () => {
        assert.deepEqual(
            parseStyle("background-image: url('a;(2).png'); Left : 3px;"),
            { "background-image": "url('a;(2).png')", left: "3px" },
        );
    });
});

const run = (...args) => {
    const result = spawnSync(
        process.execPath,
        [path.join(here, "validate-book.mjs"), ...args],
        { encoding: "utf8" },
    );
    return { code: result.status, out: result.stdout, err: result.stderr };
};

describe("the command", () => {
    const good = makeBook(GOOD);
    const warned = makeBook(GOOD, { "meta.json": undefined });
    const broken = makeBook(change(GOOD, [TOP_PANE, ""]));

    test("exits 1 only for an error, and 2 for a path it cannot read", () => {
        assert.equal(run(good).code, 0);
        assert.equal(run(warned).code, 0);
        assert.equal(run(broken).code, 1);
        assert.equal(run(path.join(scratch, "no such book")).code, 2);
        assert.equal(run().code, 2);
        assert.equal(run("--nonsense", good).code, 2);
    });
    test("names the page, the element and the line", () => {
        assert.match(
            run(broken).out,
            /layout\/two-panes[\s\S]*page 1 id=page-1, div\.split-pane\.horizontal-percent, line \d+/,
        );
    });
    test("accepts the .htm file itself", () => {
        const { code, out } = run(
            path.join(broken, `${path.basename(broken)}.htm`),
        );
        assert.equal(code, 1);
        assert.match(out, /layout\/two-panes/);
    });
    test("prints JSON", () => {
        const { books, totals } = JSON.parse(run(good, broken, "--json").out);
        assert.equal(books.length, 2);
        assert.deepEqual(totals, {
            books: 2,
            booksWithErrors: 1,
            error: 1,
            warning: 0,
            info: 0,
        });
        assert.equal(books[1].findings[0].rule, "layout/two-panes");
        assert.equal(books[1].findings[0].severity, "error");
    });
    test("--only keeps just the named rules, and refuses a name that is no rule", () => {
        assert.equal(run(broken, "--only", "image/file-missing").code, 0);
        assert.equal(run(broken, "--only", "layout/two-panse").code, 2);
    });
    test("checks each book of a collection and skips what is not one", () => {
        covered.add("collection/unique-instance-ids");
        const collection = path.join(scratch, "My Books");
        const same = { "meta.json": '{"bookInstanceId":"one id"}' };
        makeBook(GOOD, same, "First", collection);
        makeBook(GOOD, same, "Copy of First", collection);
        makeBook(change(GOOD, [TOP_PANE, ""]), {}, "Broken", collection);
        makeBook("", {}, ".hidden", collection);
        makeBook("", { "BloomIgnore.txt": "" }, "Ignored", collection);
        fs.mkdirSync(path.join(collection, "Sample Texts"));
        fs.writeFileSync(
            path.join(collection, "My Books.bloomCollection"),
            "<Collection/>",
        );
        const { code, out } = run(collection);
        assert.equal(code, 1);
        assert.equal(
            out.split("\n").filter((l) => /^(ok|warn|ERROR) /.test(l)).length,
            3,
        );
        assert.match(out, /3 books: 1 with errors/);
        assert.equal(out.match(/collection\/unique-instance-ids/g).length, 1);
    });
    test("reports a book of a collection that has lost its page file", () => {
        const collection = path.join(scratch, "Lost Pages");
        makeBook(GOOD, {}, "Whole", collection);
        makeBook(GOOD, {}, "Lost", collection);
        fs.rmSync(path.join(collection, "Lost", "Lost.htm"));
        fs.writeFileSync(
            path.join(collection, "Lost Pages.bloomCollection"),
            "<Collection/>",
        );
        const { code, out } = run(collection);
        assert.equal(code, 1);
        assert.match(out, /ERROR Lost: 1 error.*structure\/html-file/);
        assert.match(out, /2 books: 1 with errors/);
        // The other tools go through the books that Bloom shows.
        assert.deepEqual(booksInCollection(collection), [
            path.join(collection, "Whole"),
        ]);
    });
});

describe("the rules", () => {
    test("format/validation.md is up to date with rules.mjs", () => {
        const onDisk = fs.readFileSync(
            path.join(here, "../../format/validation.md"),
            "utf8",
        );
        assert.equal(
            onDisk.replace(/\r/g, ""),
            ruleDocs(),
            "run write-rule-docs.mjs",
        );
    });
    test("every rule names a page that exists", () => {
        for (const { id, page } of RULES)
            assert.ok(
                fs.existsSync(path.join(here, "../../format", page)),
                `${id}: ${page}`,
            );
    });
    test("every rule has a test that breaks it", () => {
        assert.deepEqual(
            RULES.map((r) => r.id).filter((id) => !covered.has(id)),
            [],
        );
    });
    test(
        "Bloom's sample books have no errors",
        {
            skip: !fs.existsSync(
                path.join(here, "../../../src/content/templates/Sample Shells"),
            ),
        },
        () => {
            const samples = path.join(
                here,
                "../../../src/content/templates/Sample Shells",
            );
            for (const name of [
                "A Family Learns about Immunisations",
                "The Moon and the Cap",
            ]) {
                const { findings } = checkHtml(
                    fs.readFileSync(
                        path.join(samples, name, `${name}.htm`),
                        "utf8",
                    ),
                );
                assert.deepEqual(
                    findings.list.filter((f) => f.severity === "error"),
                    [],
                    name,
                );
            }
        },
    );
});
