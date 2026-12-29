// Run with: node --test assistant-skills/tools/compare/compare-books.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { openSnapshots, take } from "../snapshot/snapshot.mjs";
import { brokenExpectations, compare, writeReport } from "./compare-books.mjs";
import { whatIsReal, whatPersonChanged } from "./persons-changes.mjs";

const script = fileURLToPath(new URL("./compare-books.mjs", import.meta.url));
let temp;

// ---- a small book, whose parts each test can change ----

const textBox = (
    text,
    { lang = "en", id, style = "normal-style", key = "", visible = true } = {},
) =>
    `<div class="bloom-translationGroup"><div class="bloom-editable ${style} ${id ? "audio-sentence" : ""} ${visible ? "bloom-visibility-code-on" : ""}" ${id ? `id="${id}"` : ""} ${key ? `data-book="${key}"` : ""} lang="${lang}">${text.startsWith("<") ? text : `<p>${text}</p>`}</div></div>`;
const picture = (
    name,
    {
        style = "",
        credit = 'data-copyright="© Ana" data-license="cc-by" data-creator="Ana"',
    } = {},
) =>
    `<div class="bloom-canvas"><div class="bloom-canvas-element bloom-backgroundImage" style="${style}"><div class="bloom-imageContainer"><img src="${name}" ${credit}></img></div></div></div>`;
const pane = (place, size, content) =>
    `<div class="split-pane-component position-${place}" style="${{ top: "bottom", bottom: "height", left: "right", right: "width" }[place]}: ${size}%"><div class="split-pane-component-inner">${content}</div></div>`;
const split = (topShare, top, bottom) =>
    `<div class="split-pane horizontal-percent">${pane("top", 100 - topShare, top)}<div class="split-pane-divider"></div>${pane("bottom", 100 - topShare, bottom)}</div>`;
const page = (
    id,
    content,
    { classes = "numberedPage customPage A5Portrait", attributes = "" } = {},
) =>
    `<div class="bloom-page ${classes}" id="${id}" ${attributes}><div class="pageLabel" lang="en">Label</div><div class="marginBox">${content}</div></div>`;
const html = ({ data = "", pages, styles = "", head = "" }) =>
    `<!DOCTYPE html>\n<html><head><meta charset="UTF-8"><style type="text/css" title="userModifiedStyles">${styles}</style>${head}</head><body><div id="bloomDataDiv"><div data-book="bookTitle" lang="en"><p>My Cat</p></div><div data-book="coverImage" lang="*">cover.png</div>${data}</div>${pages.join("")}</body></html>`;

const kPages = {
    one: page(
        "p1",
        split(60, picture("cat.png"), textBox("The cat sat.", { id: "a1" })),
    ),
    two: page(
        "p2",
        split(
            60,
            picture("dog.png"),
            textBox("A dog ran.") + textBox("Un chien.", { lang: "fr" }),
        ),
    ),
    three: page("p3", textBox("The end.")),
};
const kFiles = {
    "cat.png": "cat",
    "dog.png": "dog",
    "cover.png": "cover",
    "audio/a1.mp3": "miaow",
};

function makeBook(
    folder,
    {
        pages = Object.values(kPages),
        data,
        styles,
        head,
        files = kFiles,
        id = "id-1",
        meta = {},
    } = {},
) {
    const root = path.join(temp, folder);
    fs.rmSync(root, { recursive: true, force: true });
    const write = (rel, content) => {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        fs.writeFileSync(path.join(root, rel), content);
    };
    write(`${path.basename(folder)}.htm`, html({ pages, data, styles, head }));
    write(
        "meta.json",
        JSON.stringify({ bookInstanceId: id, title: "My Cat", ...meta }),
    );
    for (const [name, content] of Object.entries(files))
        if (content !== null) write(name, content);
    return root;
}

/** Compares the standard book with one that has the given changes, and returns what was found. */
function changeBook(changes, original = {}) {
    const outcome = compare(
        makeBook("before/Cat", original),
        makeBook("after/Cat", { ...original, ...changes }),
    );
    return { ...(outcome.books[0] ?? {}), summary: outcome.summary, outcome };
}
const { one, two, three } = kPages;
const changesOf = (list) => list.map((d) => d.change);

beforeEach(() => {
    temp = fs.realpathSync.native(
        fs.mkdtempSync(path.join(os.tmpdir(), "compare-test-")),
    );
    process.env.BLOOM_ASSISTANT_SNAPSHOTS = path.join(temp, "stores");
});
afterEach(() => {
    delete process.env.BLOOM_ASSISTANT_SNAPSHOTS;
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});

// ---- text ----

test("identical books are the same", () => {
    assert.equal(changeBook({}).summary.booksChanged, 0);
});

test("changed, removed and added wording is reported by page and language", () => {
    const found = changeBook({
        pages: [
            one,
            page(
                "p2",
                split(
                    60,
                    picture("dog.png"),
                    textBox("A dog walked.") +
                        textBox("Ein Hund.", { lang: "de" }),
                ),
            ),
            three,
        ],
    });
    assert.deepEqual(
        found.text.wording.map((d) => [d.change, d.page, d.lang]).sort(),
        [
            ["added", "page 2", "de"],
            ["changed", "page 2", "en"],
            ["removed", "page 2", "fr"],
        ],
    );
    const changed = found.text.wording.find((d) => d.change === "changed");
    assert.deepEqual(
        [changed.before, changed.after],
        ["A dog ran.", "A dog walked."],
    );
    assert.equal(found.pictures.changed.length, 0);
});

test("spacing, invisible characters and formatting are not wording", () => {
    const with2 = (box) => ({ pages: [one, two, page("p3", box)] });
    for (const text of [
        "The&nbsp;end.",
        "The \u200Bend.",
        "<p>The</p><p>end.</p>",
    ]) {
        const found = changeBook(with2(textBox(text)));
        assert.equal(found.text.wording.length, 0, text);
        assert.equal(found.text.spacing.length, 1, text);
    }
    const bold = changeBook(with2(textBox("<p>The <strong>end</strong>.</p>")));
    assert.equal(bold.text.wording.length, 0);
    assert.equal(bold.text.formatting.length, 1);
    const joined = changeBook(with2(textBox("Theend.")));
    assert.equal(
        joined.text.wording.length,
        1,
        "losing the space between two words changes the words",
    );
});

test("markup that only recordings use is no difference", () => {
    const found = changeBook({
        pages: [
            one,
            two,
            page(
                "p3",
                textBox(
                    '<p><span id="x" class="audio-sentence">The end.</span></p>',
                ),
            ),
        ],
    });
    assert.equal(found.summary.booksChanged, 0);
});

test("book-wide text is compared, and a cover changed without it is a problem", () => {
    const cover = (title) =>
        page("c", textBox(title, { key: "bookTitle" }), {
            classes: "bloom-frontMatter A5Portrait",
            attributes: 'data-xmatter-page="frontCover"',
        });
    const data = '<div data-book="copyright" lang="*">Copyright © Ana</div>';
    const lost = changeBook({ data: "" }, { data });
    assert.deepEqual(
        lost.text.wording.map((d) => [d.page, d.change]),
        [["book data: copyright", "removed"]],
    );

    const pages = (title) => [cover(title), one, two, three];
    const coverOnly = changeBook(
        { pages: pages("My Dog") },
        { pages: pages("My Cat") },
    );
    assert.equal(coverOnly.text.wording.length, 0);
    assert.match(coverOnly.problems[0], /not in #bloomDataDiv/);
});

test("text moved to another page is moved, not lost", () => {
    const found = changeBook({
        pages: [
            one,
            page("p2", picture("dog.png") + textBox("A dog ran.")),
            page(
                "p3",
                textBox("The end.") + textBox("Un chien.", { lang: "fr" }),
            ),
        ],
    });
    assert.equal(found.text.wording.length, 0);
    assert.deepEqual(
        found.text.moved.map((d) => [d.page, d.to]),
        [["page 2", "page 3"]],
    );
});

test("text boxes in another order, and text that no longer shows, are reported", () => {
    const boxes = [textBox("First."), textBox("Second.")];
    const found = changeBook(
        { pages: [page("p1", boxes[1] + boxes[0])] },
        { pages: [page("p1", boxes.join(""))] },
    );
    assert.equal(found.text.moved.length, 1);
    const hidden = changeBook({
        pages: [one, two, page("p3", textBox("The end.", { visible: false }))],
    });
    assert.equal(hidden.text.visibility[0].detail, "was showing, now hidden");
});

test("text put on a page outside any text box is noticed", () => {
    const found = changeBook({
        pages: [
            one,
            two,
            page("p3", `${textBox("The end.")}<div>Questions</div>`),
        ],
    });
    assert.equal(found.text.wording[0].after, "Questions");
});

// ---- pictures ----

test("a picture replaced, repainted, renamed or left without its file", () => {
    const onPage2 = (name) => [
        one,
        page(
            "p2",
            split(
                60,
                picture(name),
                textBox("A dog ran.") + textBox("Un chien.", { lang: "fr" }),
            ),
        ),
        three,
    ];
    const replaced = changeBook({
        pages: onPage2("wolf%20one.png"),
        files: { ...kFiles, "wolf one.png": "wolf" },
    });
    assert.deepEqual(
        replaced.pictures.changed.map((d) => [d.change, d.picture, d.detail]),
        [["replaced", "dog.png", "now wolf one.png"]],
    );
    const repainted = changeBook({
        files: { ...kFiles, "dog.png": "dog, repainted" },
    });
    assert.deepEqual(
        repainted.pictures.changed.map((d) => [d.change, d.page]),
        [["file changed", "page 2"]],
    );
    const renamed = changeBook({
        pages: onPage2("hound.png"),
        files: { ...kFiles, "dog.png": null, "hound.png": "dog" },
    });
    assert.equal(renamed.pictures.changed.length, 0);
    assert.equal(renamed.pictures.placed[0].change, "file renamed");
    const missing = changeBook({ files: { ...kFiles, "dog.png": null } });
    assert.deepEqual(changesOf(missing.pictures.changed), ["file missing"]);
    const cover = changeBook({
        files: { ...kFiles, "cover.png": "new cover" },
    });
    assert.equal(cover.pictures.changed[0].page, "the cover");
});

test("a picture that is turned or flipped, and a tilted thing on it, are reported", () => {
    const canvas = (tilt, turn) =>
        `<div class="bloom-canvas"><div class="bloom-canvas-element" style="left: 5px; top: 5px; width: 50px; height: 50px; ${tilt}"><div class="bloom-imageContainer"><img src="dog.png" style="${turn}"></img></div></div></div>`;
    const changed = (tilt, turn) =>
        changesOf(
            changeBook(
                { pages: [page("p1", canvas(tilt, turn))] },
                {
                    pages: [
                        page("p1", canvas("", "transform: rotate(90deg);")),
                    ],
                },
            ).layout?.onPictures ?? [],
        );
    assert.deepEqual(changed("", "transform: rotate(90deg);"), []);
    assert.deepEqual(changed("", "transform: rotate(90deg) scale(-1, 1);"), [
        "turned or flipped",
    ]);
    assert.deepEqual(
        changed("transform: rotate(12deg);", "transform: rotate(90deg);"),
        ["turned or flipped"],
    );
});

test("lost credits are a change to a picture; a new size is not", () => {
    const withPicture = (options) => ({
        pages: [
            page(
                "p1",
                split(
                    60,
                    picture("cat.png", options),
                    textBox("The cat sat.", { id: "a1" }),
                ),
            ),
            two,
            three,
        ],
    });
    const lost = changeBook(withPicture({ credit: 'data-license="cc-by"' }));
    assert.deepEqual(changesOf(lost.pictures.changed), [
        "copyright lost",
        "creator lost",
    ]);
    const resized = changeBook(
        withPicture({ style: "width: 50px; height: 40px" }),
    );
    assert.equal(resized.pictures.changed.length, 0);
    assert.equal(resized.pictures.placed.length, 1);
});

// ---- recordings ----

test("a recording is lost, stale, silently replaced, or has lost its file", () => {
    const withText = (text, id) => ({
        pages: [
            page("p1", split(60, picture("cat.png"), textBox(text, { id }))),
            two,
            three,
        ],
    });
    const stale = changeBook(withText("The cat slept.", "a1"));
    assert.match(stale.audio.changed[0].change, /no longer match/);
    const lost = changeBook(withText("The cat sat.", undefined));
    assert.deepEqual(changesOf(lost.audio.changed), ["lost"]);
    assert.equal(lost.text.wording.length, 0);
    const replaced = changeBook({
        files: { ...kFiles, "audio/a1.mp3": "MIAOW!" },
    });
    assert.deepEqual(changesOf(replaced.audio.changed), ["recording changed"]);
    const noFile = changeBook({ files: { ...kFiles, "audio/a1.mp3": null } });
    assert.deepEqual(changesOf(noFile.audio.changed), ["file missing"]);
});

test("text marked for recording but never recorded is only a note", () => {
    const files = { ...kFiles, "audio/a1.mp3": null };
    const found = changeBook(
        {
            pages: [
                page(
                    "p1",
                    split(60, picture("cat.png"), textBox("The cat sat.")),
                ),
                two,
                three,
            ],
        },
        { files },
    );
    assert.equal(found.audio.changed.length, 0);
    assert.equal(found.audio.notes.length, 1);
});

test("a recording id copied to a second page is a problem", () => {
    const found = changeBook({
        pages: [
            one,
            two,
            three,
            page("p4", textBox("The cat sat.", { id: "a1" })),
        ],
    });
    assert.match(found.problems[0], /used in 2 places/);
});

test("game sounds, music, videos and activities", () => {
    const media = (sound, video, activity) =>
        page(
            "p1",
            `<div data-sound="${sound}"></div><div class="bloom-videoContainer"><video><source src="video/${video}"></video></div><div class="bloom-widgetContainer"><iframe src="activities/${activity}/index.htm"></iframe></div>`,
            { attributes: 'data-backgroundaudio="tune.mp3"' },
        );
    const files = {
        "audio/a.mp3": "a",
        "audio/b.mp3": "b",
        "audio/tune.mp3": "t",
        "video/a.mp4": "a",
        "video/b.mp4": "b",
    };
    const found = changeBook(
        {
            pages: [media("b.mp3", "a.mp4#t=1,2", "two")],
            files: { ...files, "audio/tune.mp3": "T" },
        },
        { pages: [media("a.mp3", "a.mp4", "one")], files },
    );
    assert.deepEqual(changesOf(found.audio.changed).sort(), [
        "activity added",
        "activity removed",
        "sound added",
        "sound file changed",
        "sound removed",
        "video trimmed differently",
    ]);
});

test("another volume, and music or a game's sound turned off, are changes to the sound", () => {
    const withSound = (attributes) => ({
        pages: [
            one,
            page("p2", textBox("A dog ran."), {
                attributes,
            }),
        ],
    });
    const changes = (before, after) =>
        changeBook(withSound(after), withSound(before)).audio.changed.map(
            (d) => [d.sound, d.change, d.detail],
        );
    const music = 'data-backgroundaudio="tune.mp3"';
    assert.deepEqual(
        changes(
            `${music} data-backgroundaudiovolume="0.5"`,
            `${music} data-backgroundaudiovolume="0.1"`,
        ),
        [["tune.mp3", "sound volume changed", "0.5 to 0.1"]],
    );
    // Without the attribute, the music of the page before goes on. Older Blooms wrote nothing where Bloom now writes "none".
    for (const off of ["none", ""])
        assert.deepEqual(changes("", `data-backgroundaudio="${off}"`), [
            ["none", "sound added", undefined],
        ]);
    // Without the attribute, a game plays Bloom's own sound.
    assert.deepEqual(changes("", 'data-correct-sound="none"'), [
        ["none", "sound added", undefined],
    ]);
    const { outcome } = changeBook(
        withSound('data-backgroundaudio="none"'),
        withSound(""),
    );
    assert.equal(brokenExpectations(outcome, ["audio"]).length, 1);
});

// ---- pages and layout ----

test("the look and language of a box, motion, links and right answers are settings of the page", () => {
    const of = (box, canvas, choice) =>
        page(
            "p1",
            `<div class="bloom-canvas" ${canvas}></div><div class="bloom-translationGroup ${box}</div><div class="checkbox-and-textbox-choice ${choice}">Yes</div>`,
        );
    const plain = of('" data-default-languages="auto" tabindex="0">', "", "");
    const found = changeBook(
        {
            pages: [
                of(
                    'bloom-borderstyle-black" data-default-languages="V" tabindex="2">',
                    'data-initialrect="0 0 1 1" data-href="#p1"',
                    "correct-answer",
                ),
            ],
        },
        { pages: [plain] },
    );
    assert.deepEqual(changesOf(found.pages.content), ["settings on the page"]);
    assert.equal(
        found.pages.content[0].detail,
        "gained bloom-borderstyle-black, correct-answer, data-href=#p1, data-initialrect=0 0 1 1, languages=V, reading order 2",
    );
});

test("another choice marked as the right one is reported, though the page has the same marks", () => {
    const quiz = (right) =>
        page(
            "p1",
            [1, 2, 3]
                .map(
                    (n) =>
                        `<div class="checkbox-and-textbox-choice ${n === right ? "correct-answer" : ""}">${textBox(`Answer ${n}`)}</div>`,
                )
                .join(""),
        );
    const found = changeBook({ pages: [quiz(3)] }, { pages: [quiz(1)] });
    assert.deepEqual(
        found.pages.content.map((d) => [d.change, d.detail]),
        [
            [
                "settings on the page",
                "lost correct-answer (choice 1), gained correct-answer (choice 3)",
            ],
        ],
    );
    assert.equal(changeBook({}, { pages: [quiz(1)] }).pages, undefined);
});

test("removing an empty pane changes the layout and nothing else", () => {
    const spaced = page(
        "p2",
        split(
            60,
            split(90, picture("dog.png"), ""),
            textBox("A dog ran.") + textBox("Un chien.", { lang: "fr" }),
        ),
    );
    const book = changeBook(
        { pages: [one, two, three] },
        { pages: [one, spaced, three] },
    );
    assert.equal(book.layout.panesRemoved, 1);
    assert.equal(book.layout.emptyPanesRemoved, 1);
    assert.equal(
        book.layout.pages[0].before,
        "top 60% (top 90% [picture] + bottom 10% [nothing]) + bottom 40% [text]",
    );
    assert.equal(
        book.layout.pages[0].after,
        "top 60% [picture] + bottom 40% [text]",
    );
    assert.equal(book.pictures.placed.length, 1);
    const { textChanged, picturesChanged, audioChanged } = book.summary;
    assert.deepEqual(
        [textChanged.books, picturesChanged.books, audioChanged.books],
        [0, 0, 0],
    );
});

test("pages added, removed, moved, resized and given new ids", () => {
    const moved = changeBook({ pages: [three, one, two] });
    assert.deepEqual(
        moved.pages.content.map((d) => [d.change, d.page, d.detail]),
        [["moved", "page 3", "now page 1"]],
    );
    assert.equal(moved.text.wording.length + moved.text.moved.length, 0);
    const removed = changeBook({ pages: [one, three] });
    assert.deepEqual(
        removed.pages.content.map((d) => [d.change, d.page]),
        [["removed", "page 2"]],
    );
    assert.equal(removed.text.wording.length, 2);
    assert.deepEqual(changesOf(removed.pictures.changed), ["removed"]);
    const added = changeBook({
        pages: [
            one,
            two,
            page("p9", textBox("Qui court ?", { lang: "fr" })),
            three,
        ],
    });
    assert.deepEqual(
        added.pages.content.map((d) => [d.change, d.page]),
        [["added", "page 3"]],
    );
    const bigger = changeBook({
        pages: [one, two, three].map((p) =>
            p.replace("A5Portrait", "A3Portrait"),
        ),
    });
    assert.equal(bigger.pages.content.length, 3);
    assert.equal(bigger.pages.content[0].detail, "A5Portrait to A3Portrait");
    const newId = changeBook({
        pages: [one, two.replace('id="p2"', 'id="q2"'), three],
    });
    assert.deepEqual(changesOf(newId.pages.content), ["id changed"]);
    assert.equal(newId.text.wording.length, 0);
});

test("two pages with one id are a problem only when the change caused it", () => {
    const twice = [one, two, two];
    assert.match(
        changeBook({ pages: twice }).problems[0],
        /Two pages have the id p2/,
    );
    assert.equal(
        changeBook({ pages: [...twice, three] }, { pages: twice }).problems
            .length,
        0,
    );
});

test("logos that Bloom puts on the back cover are not the book's pictures", () => {
    const back = (logo) =>
        page("b", `<img src="${logo}">`, {
            classes: "bloom-backMatter A5Portrait",
            attributes: 'data-xmatter-page="outsideBackCover"',
        });
    assert.equal(
        changeBook(
            { pages: [one, back("new.svg")] },
            { pages: [one, back("old.svg")] },
        ).summary.booksChanged,
        0,
    );
});

test("a line break stored differently in a copyright is no change", () => {
    const withCredit = (c) => ({
        pages: [
            one,
            page("p2", picture("dog.png", { credit: `data-copyright="${c}"` })),
        ],
    });
    assert.equal(
        changeBook(
            withCredit("© 2007,&#13;\nAna"),
            withCredit("© 2007,\nAna"),
        ).summary.booksChanged,
        0,
    );
});

test("Bloom giving the cover a new id is not a change", () => {
    const cover = (id) =>
        page(id, "", {
            classes: "bloom-frontMatter A5Portrait",
            attributes: 'data-xmatter-page="frontCover"',
        });
    const found = changeBook(
        { pages: [cover("c2"), one] },
        { pages: [cover("c1"), one] },
    );
    assert.equal(found.outcome.books.length, 0);
});

test("styles, settings and files", () => {
    const found = changeBook(
        {
            styles: ".normal-style { font-size: 24pt }",
            meta: { title: "Dog" },
            files: { ...kFiles, "customBookStyles.css": "x" },
        },
        { styles: ".normal-style { font-size: 12pt }" },
    );
    assert.deepEqual(found.styles, [
        {
            selector: ".normal-style",
            before: "font-size: 12pt",
            after: "font-size: 24pt",
        },
    ]);
    assert.equal(found.settings[0].field, "title");
    assert.deepEqual(found.files.added, ["customBookStyles.css"]);
});

test("the settings in the first settings files of a book are compared with what Bloom assumes without them", () => {
    const { styles, settings } = changeBook(
        {
            files: {
                ...kFiles,
                "appearance.json": JSON.stringify({
                    cssThemeName: "default",
                    fullBleed: false,
                    "pageNumber-position": "hidden",
                    "cover-topic-show": true,
                    "cover-background-color": "#EE3644",
                }),
                "publish-settings.json": JSON.stringify({
                    epub: { mode: "flowable", removeFontSizes: false },
                }),
            },
        },
        {
            head: "<style>DIV.bloom-page.coverColor { background-color: #EE3644 !important; }</style>",
        },
    );
    assert.deepEqual(styles, []);
    assert.deepEqual(
        settings.map((d) => [d.field, d.before, d.after]),
        [
            ["cssThemeName", '"legacy-5-6"', '"default"'],
            ["pageNumber-position", '"automatic"', '"hidden"'],
            ["epub.mode", '"fixed"', '"flowable"'],
        ],
    );
});

// What an older Bloom kept in meta.json, and what Bloom makes of it in the first publish-settings.json.
const kOldMeta = {
    features: ["motion"],
    epub_HowToPublishImageDescriptions: 2,
    epub_RemoveFontStyles: true,
    textLangsToPublish: {
        bloomPUB: { en: "Include" },
        bloomLibrary: { en: "Include", fr: "Exclude", es: "IncludeByDefault" },
    },
    audioLangsToPublish: { bloomLibrary: { en: "Exclude" } },
    signLangsToPublish: null,
};
const kFromOldMeta = {
    audioVideo: { motion: true, pauseAfterNarration: 0 },
    epub: { howToPublishImageDescriptions: 1, removeFontSizes: true },
    bloomPUB: { motion: true, textLangs: { en: "Include" } },
    bloomLibrary: {
        // Bloom works out again what nobody chose.
        textLangs: { en: "Include", fr: "Exclude", es: "ExcludeByDefault" },
        audioLangs: { en: "Exclude" },
    },
};
for (const [what, meta, before, after, isReal] of [
    [
        "what Bloom takes from an old meta.json",
        kOldMeta,
        undefined,
        kFromOldMeta,
        false,
    ],
    [
        "a language that the person turned on, unlike in the old meta.json",
        kOldMeta,
        undefined,
        { ...kFromOldMeta, bloomLibrary: { textLangs: { fr: "Include" } } },
        true,
    ],
    [
        "a pause after the narration, in the first file",
        {},
        undefined,
        { audioVideo: { pauseAfterNarration: 2000 } },
        true,
    ],
    [
        "a pause after the narration, in a file from before Bloom had it",
        {},
        { audioVideo: { pageTurnDelay: 3000 } },
        { audioVideo: { pageTurnDelay: 3000, pauseAfterNarration: 2000 } },
        true,
    ],
    [
        "the defaults that a newer Bloom adds to a file",
        {},
        { audioVideo: { pageTurnDelay: 3000 } },
        {
            audioVideo: { pageTurnDelay: 3000, pauseAfterNarration: 0 },
            epub: { mode: "fixed" },
        },
        false,
    ],
])
    test(`publishing settings: ${what} ${isReal ? "is" : "is not"} the person's choice`, () => {
        const withSettings = (settings) => ({
            meta,
            files: {
                ...kFiles,
                "publish-settings.json": settings
                    ? JSON.stringify(settings)
                    : null,
            },
        });
        const { outcome } = changeBook(
            withSettings(after),
            withSettings(before),
        );
        assert.deepEqual(
            whatIsReal(outcome.books[0]),
            isReal ? ["settings"] : [],
        );
    });

test("the summary that the person writes on the Publish tab is their work", () => {
    const { outcome } = changeBook(
        { meta: { summary: "A cat finds a hat." } },
        { meta: {} },
    );
    assert.deepEqual(whatIsReal(outcome.books[0]), ["settings"]);
});

test("a setting that a newer Bloom adds to appearance.json with its default is no choice, and another value is", () => {
    const old = {
        cssThemeName: "default",
        "cover-background-color": "#FFFFFF",
    };
    const withAppearance = (values) => ({
        files: { ...kFiles, "appearance.json": JSON.stringify(values) },
    });
    const real = (more) =>
        whatIsReal(
            changeBook(withAppearance({ ...old, ...more }), withAppearance(old))
                .outcome.books[0],
        );
    assert.deepEqual(
        real({
            "cover-creditsRow-show": true,
            "pageNumber-position": "automatic",
            "pageNumber-show": true,
        }),
        [],
    );
    assert.deepEqual(real({ "cover-creditsRow-show": false }), ["settings"]);
    assert.deepEqual(real({ "pageNumber-color": "red" }), ["settings"]);
});

test("page numbers that 6.2 hid: Bloom's new way to say so is no choice, and showing them again is", () => {
    const withNumbers = (values) => ({
        files: { ...kFiles, "appearance.json": JSON.stringify(values) },
    });
    const hidden = withNumbers({ "pageNumber-show": false });
    const real = (values) =>
        whatIsReal(changeBook(withNumbers(values), hidden).outcome.books[0]);
    assert.deepEqual(
        real({ "pageNumber-show": false, "pageNumber-position": "hidden" }),
        [],
    );
    assert.deepEqual(
        real({ "pageNumber-show": true, "pageNumber-position": "automatic" }),
        ["settings"],
    );
});

for (const [what, lang, heading, id, isReal] of [
    [
        "Bloom's own translation",
        "es",
        "Compruebe su comprensión",
        undefined,
        false,
    ],
    [
        "a translation that the person edited",
        "es",
        "¿Qué comprendió?",
        undefined,
        true,
    ],
    [
        "another language's words",
        "fr",
        "Compruebe su comprensión",
        undefined,
        true,
    ],
    ["a language that Bloom does not have", "xyz", "Kama", undefined, true],
    [
        "words for a line that Bloom does not know",
        "es",
        "Compruebe su comprensión",
        "No.Such.Id",
        true,
    ],
])
    test(`the heading of a quiz, with ${what}, ${isReal ? "is" : "is not"} the person's work`, () => {
        const quiz = (attributes, more = "") =>
            page(
                "p1",
                `<div class="bloom-translationGroup"><div class="bloom-editable" lang="en" ${attributes}>Check Your Understanding</div>${more}</div>`,
            );
        const { outcome } = changeBook(
            {
                pages: [
                    quiz(
                        "",
                        `<div class="bloom-editable" lang="${lang}">${heading}</div>`,
                    ),
                ],
            },
            {
                pages: [
                    quiz(
                        `data-generate-translations="true" data-i18n="${id ?? "Quiz.CheckYourUnderstanding"}"`,
                    ),
                ],
            },
        );
        assert.deepEqual(changesOf(outcome.books[0].text.wording), ["added"]);
        assert.deepEqual(whatIsReal(outcome.books[0]), isReal ? ["text"] : []);
    });

test("Bloom's translation of a quiz's heading, in another group of the page, is the person's work", () => {
    const box = (lang, text, attributes = "") =>
        `<div class="bloom-editable" lang="${lang}" ${attributes}>${text}</div>`;
    const quiz = (heading, other) =>
        page(
            "p1",
            [heading, other]
                .map(
                    (boxes) =>
                        `<div class="bloom-translationGroup">${boxes}</div>`,
                )
                .join(""),
        );
    const english = (attributes) =>
        box("en", "Check Your Understanding", attributes);
    const spanish = box("es", "Compruebe su comprensión");
    const waiting = quiz(
        english(
            'data-generate-translations="true" data-i18n="Quiz.CheckYourUnderstanding"',
        ),
        box("en", "Who?"),
    );
    const real = (now) =>
        whatIsReal(
            changeBook({ pages: [now] }, { pages: [waiting] }).outcome.books[0],
        );
    assert.deepEqual(real(quiz(english() + spanish, box("en", "Who?"))), []);
    assert.deepEqual(real(quiz(english(), box("en", "Who?") + spanish)), [
        "text",
    ]);
});

test("a translation of a quiz's heading that is not approved is the person's work", (t) => {
    // Another Bloom, whose French translation nobody has approved.
    const bloom = path.join(temp, "Bloom");
    for (const [lang, id, approved] of [
        ["en", "Test.Approved", ""],
        ["fr", "Test.Approved", 'approved="yes"'],
        ["fr", "Test.NotApproved", ""],
    ]) {
        const file = path.join(bloom, "localization", lang, "Bloom.xlf");
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(
            file,
            `<trans-unit id="${id}" ${approved}><source>Check Your Understanding</source><target>Compris ?</target></trans-unit>`,
        );
    }
    const usual = process.env.BLOOM_FOLDER;
    process.env.BLOOM_FOLDER = bloom;
    t.after(() => {
        if (usual === undefined) delete process.env.BLOOM_FOLDER;
        else process.env.BLOOM_FOLDER = usual;
    });
    const quiz = (attributes, more = "") => ({
        pages: [
            page(
                "p1",
                `<div class="bloom-translationGroup"><div class="bloom-editable" lang="en" ${attributes}>Check Your Understanding</div>${more}</div>`,
            ),
        ],
    });
    const real = (id) =>
        whatIsReal(
            changeBook(
                quiz(
                    "",
                    '<div class="bloom-editable" lang="fr">Compris ?</div>',
                ),
                quiz(`data-generate-translations="true" data-i18n="${id}"`),
            ).outcome.books[0],
        );
    assert.deepEqual(real("Test.Approved"), []);
    assert.deepEqual(real("Test.NotApproved"), ["text"]);
});

test("the description of the cover's picture is text and not a picture", () => {
    const described = (words) => ({
        data: `<div data-book="coverImageDescription" lang="en"><p>${words}</p></div>`,
    });
    const found = changeBook(described("A black cat."), described("A cat."));
    assert.equal(found.text.wording.length, 1);
    assert.deepEqual(found.pictures.changed, []);
    assert.deepEqual(brokenExpectations(found.outcome, ["pictures"]), []);
});

// ---- awkward books ----

test("markup that is not strict XML is read as a browser reads it", () => {
    const sloppy =
        '<div class="bloom-page numberedPage" id=p1><div class=marginBox><div class=bloom-translationGroup><div class="bloom-editable" lang=en><p>One & two<br>three<p>four</div></div></div></div>';
    const found = changeBook(
        { pages: [sloppy.replace("four", "five")] },
        { pages: [sloppy] },
    );
    assert.deepEqual(
        [found.text.wording[0].before, found.text.wording[0].after],
        ["One & two three four", "One & two three five"],
    );
});

test("a book whose page file is gone is a problem", () => {
    const [before, after] = [makeBook("before/Cat"), makeBook("after/Cat")];
    fs.rmSync(path.join(after, "Cat.htm"));
    assert.match(compare(before, after).books[0].problems[0], /no page file/);
});

test("a book that has no page file before or after breaks an expectation only when a file in it changed", () => {
    const folders = [makeBook("before/Cat"), makeBook("after/Cat")];
    // Two HTML files, neither named like the folder: Bloom finds no book here.
    for (const folder of folders) {
        fs.renameSync(
            path.join(folder, "Cat.htm"),
            path.join(folder, "One.htm"),
        );
        fs.writeFileSync(path.join(folder, "Two.htm"), "<html/>");
    }
    const broken = () => brokenExpectations(compare(...folders), ["text"]);
    assert.deepEqual(broken(), []);
    fs.writeFileSync(path.join(folders[1], "Two.htm"), "<html>other</html>");
    assert.match(broken()[0], /could not be compared in 1 books: Cat/);
});

test("a copy that Bloom does not take for the book does not hide the page file", () => {
    const [before, after] = [
        makeBook("before/Cat 2"),
        makeBook("after/Cat 2", { pages: [one, two] }),
    ];
    for (const folder of [before, after]) {
        fs.renameSync(
            path.join(folder, "Cat 2.htm"),
            path.join(folder, "Cat.htm"),
        );
        fs.writeFileSync(path.join(folder, "Cat_conflict.htm"), "<html/>");
    }
    const [found] = compare(before, after).books;
    assert.deepEqual(found.problems, []);
    assert.deepEqual(changesOf(found.text.wording), ["removed"]);
});

// ---- collections and the command line ----

const makeCollection = (name, books) => {
    for (const [folder, options] of Object.entries(books))
        makeBook(`${name}/${folder}`, options);
    fs.writeFileSync(
        path.join(temp, name, "x.bloomCollection"),
        "<Collection/>",
    );
    return path.join(temp, name);
};

test("books of a collection are matched when renamed, and gone or new books are listed", () => {
    const before = makeCollection("before", {
        Cat: { id: "c" },
        Dog: { id: "d" },
        Emu: { id: "e" },
    });
    const after = makeCollection("after", {
        Kitten: { id: "c" },
        Dog: { id: "d" },
        Fox: { id: "f" },
    });
    const outcome = compare(before, after);
    assert.deepEqual(
        outcome.books.map((b) => [b.book, b.renamedFrom]),
        [["Kitten", "Cat"]],
    );
    assert.equal(outcome.books[0].text.wording.length, 0);
    assert.deepEqual(
        [outcome.booksRemoved, outcome.booksAdded],
        [["Emu"], ["Fox"]],
    );
});

test("a snapshot can be compared with the collection as it is now", () => {
    const collection = makeCollection("My Books", {
        Cat: { id: "c" },
        Dog: { id: "d" },
    });
    take(collection, "before");
    makeBook("My Books/Cat", { id: "c", pages: [one, two] });
    const outcome = compare(`${collection}@1`);
    assert.deepEqual(
        outcome.books.map((b) => b.book),
        ["Cat"],
    );
    assert.deepEqual(changesOf(outcome.books[0].text.wording), ["removed"]);
    assert.equal(
        compare(`${collection}@latest`, collection).summary.booksChanged,
        1,
    );
    assert.equal(
        compare(`${collection}@1`, undefined, { books: ["Dog"] }).summary
            .booksChanged,
        0,
    );
});

test("many changed books are read from the snapshots in a few runs of Git", () => {
    const names = Array.from({ length: 12 }, (_, i) => `Book ${i}`);
    // No two files are the same, because Git keeps those only once.
    const makeAll = (word) =>
        makeCollection(
            "My Books",
            Object.fromEntries(
                names.map((n) => [
                    n,
                    {
                        id: n,
                        pages: [page("p1", textBox(`${n} ${word}`))],
                        files: {
                            "appearance.json": JSON.stringify({ n, word }),
                        },
                    },
                ]),
            ),
        );
    const collection = makeAll("before");
    take(collection, "before");
    makeAll("after");
    take(collection, "after");

    const snapshots = openSnapshots(collection);
    const [from, to] = snapshots.all().map((s) => s.tree);
    const changes = snapshots.diff(from, to);
    let runs = 0;
    const git = snapshots.git;
    snapshots.git = (...args) => {
        runs++;
        return git.apply(snapshots, args);
    };
    const found = whatPersonChanged(snapshots, from, to, changes);
    assert.equal(found.size, names.length);
    assert.deepEqual(found.get("Book 3"), ["text", "settings"]);
    assert.ok(runs < names.length, `${runs} runs of Git`);
});
test("the command line: expectations set the exit code", () => {
    const before = makeCollection("before", {
        Cat: { id: "c" },
        Dog: { id: "d" },
    });
    const after = makeCollection("after", {
        Cat: { id: "c", files: { ...kFiles, "dog.png": "new" } },
        Dog: { id: "d" },
    });
    const run = (...args) =>
        spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(run(before, after).status, 0);
    assert.equal(
        run(
            before,
            after,
            "--expect-no-text-change",
            "--expect-no-audio-change",
        ).status,
        0,
    );
    const broken = run(before, after, "--expect-no-picture-change");
    assert.equal(broken.status, 3);
    assert.match(broken.stdout, /EXPECTATION BROKEN.*pictures.*Cat/);
    assert.match(broken.stdout, /Text changed in 0 books/);
    assert.equal(
        JSON.parse(run(before, after, "--json").stdout).summary.picturesChanged
            .books,
        1,
    );
    fs.rmSync(path.join(after, "Dog"), { recursive: true });
    assert.equal(
        run(before, after, "--expect-no-text-change").status,
        3,
        "a deleted book loses its text",
    );
    const nowhere = run(path.join(temp, "nowhere"), after);
    assert.equal(nowhere.status, 1);
    assert.doesNotMatch(nowhere.stderr, /at .*\.mjs/);
});

test("--help prints the usage, and --summary only the summary", () => {
    const before = makeCollection("before", { Cat: { id: "c" } });
    const run = (...args) =>
        spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    const help = run("--help");
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^Says what changed/);
    assert.match(run(before, before, "--summary").stdout, /^SUMMARY/);
});

test("a new page size is one line and is not called a changed page", () => {
    const { outcome } = changeBook({
        pages: [one, two, three].map((p) =>
            p.replace("A5Portrait", "A3Portrait"),
        ),
    });
    const report = writeReport(outcome);
    assert.match(report, /3 pages page size: A5Portrait to A3Portrait/);
    assert.match(report, /Page size changed in 1 books/);
    assert.match(report, /changed in kind in 0 books/);
});

test("--expect-only-added-pages allows a new page and nothing else", () => {
    const extra = page("p9", textBox("Qui court ?", { lang: "fr" }));
    const kOnlyAdded = ["pages that were there before"];
    const added = changeBook({ pages: [one, two, three, extra] }).outcome;
    assert.equal(added.books[0].pages.content.length, 1);
    assert.deepEqual(brokenExpectations(added, kOnlyAdded), []);
    const alsoLost = changeBook({ pages: [one, three, extra] }).outcome;
    assert.equal(brokenExpectations(alsoLost, kOnlyAdded).length, 1);
});

test("--expect-only-added-pages notices what was added to a page whose number a new page has now", () => {
    const kOnlyAdded = ["pages that were there before"];
    const inserted = page("p9", textBox("Qui court ?", { lang: "fr" }), {
        attributes: 'data-backgroundaudio="tune.mp3"',
    });
    const twoWith = (attributes) =>
        two.replace('id="p2"', `id="p2" ${attributes}`);
    const broken = (second) =>
        brokenExpectations(
            changeBook({ pages: [one, inserted, second, three] }).outcome,
            kOnlyAdded,
        );
    assert.deepEqual(broken(two), []);
    // The new page is page 2 now, as this one was before.
    assert.equal(broken(twoWith('data-backgroundaudio="tune.mp3"')).length, 1);
});

test("no expectation holds for a book whose pages could not be compared", () => {
    const before = makeCollection("before", { Cat: { id: "c" } });
    const after = makeCollection("after", { Cat: { id: "c" } });
    fs.rmSync(path.join(after, "Cat", "Cat.htm"));
    for (const option of [
        "--expect-no-text-change",
        "--expect-no-picture-change",
        "--expect-no-audio-change",
        "--expect-only-added-pages",
    ]) {
        const { status, stdout } = spawnSync(
            process.execPath,
            [script, before, after, option],
            { encoding: "utf8" },
        );
        assert.equal(status, 3, option);
        assert.match(
            stdout,
            /EXPECTATION BROKEN: The pages could not be compared in 1 books: Cat/,
        );
        assert.doesNotMatch(stdout, /As expected/);
    }
});

test("the color of the cover in the head is compared", () => {
    const withColor = (color) => ({
        head: `<style type="text/css">DIV.bloom-page.coverColor { background-color: ${color} !important; }</style>`,
    });
    const { styles } = changeBook(withColor("#FFFFFF"), withColor("#EE3644"));
    assert.equal(styles.length, 1);
    assert.match(styles[0].after, /#FFFFFF/);
});

test("the report shows the details of a book that lost something", () => {
    const outcome = changeBook({ pages: [one, three] }).outcome;
    assert.match(
        writeReport(outcome),
        /== Cat[\s\S]*Text \(2\):[\s\S]*page 2 \(en\) removed: "A dog ran\."/,
    );
});
