import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkUsage, linkToPackage, runCli } from "../lib/testing.mjs";
import { allEntries, searchEntries } from "./feature-index.mjs";
import { findFeatures } from "./find-feature.mjs";
import {
    chooseLanguage,
    findLabel,
    labelText,
    readXlf,
    shownLabels,
} from "./translations.mjs";

const run = (...args) => runCli(import.meta.url, "./find-feature.mjs", args);
const entry = (id, name, says, more = {}) => ({
    id,
    name,
    says,
    where: "",
    agent: "person",
    ...more,
});

const unit = (id, source, target, approved = true, note = "") =>
    `<trans-unit id="${id}"${approved ? ' approved="yes"' : ""}><source xml:lang="en">${source}</source>${target ? `<target>${target}</target>` : ""}<note>${note || `ID: ${id}`}</note></trans-unit>`;

/** A localization folder with these languages: { fr: [units], ... }. */
function makeLocalization(t, languages) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-l10n-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    for (const [lang, units] of Object.entries(languages)) {
        fs.mkdirSync(path.join(folder, lang));
        fs.writeFileSync(
            path.join(folder, lang, "Bloom.xlf"),
            `<xliff>${units.join("")}</xliff>`,
        );
    }
    return folder;
}

test("the tools answer --help and refuse what they do not know", () => {
    checkUsage(import.meta.url, "./find-feature.mjs");
    assert.equal(run().code, 1);
    assert.match(run("--area", "nothing").err, /no area "nothing"/);
    assert.match(run("--id", "nothing").err, /no entry "nothing"/);
    assert.match(run("page", "--limit", "none").err, /--limit needs a number/);
    assert.match(run("page", "--ui-lang", "xx").err, /no language "xx"/);
});

test("questions that people ask find their entry among the first three, and nearly always first", async (t) => {
    const entries = allEntries();
    const folder = path.resolve(
        import.meta.dirname,
        "../../../DistFiles/localization",
    );
    const questions = JSON.parse(
        fs.readFileSync(
            path.join(import.meta.dirname, "questions.json"),
            "utf8",
        ),
    );
    assert.ok(questions.length >= 20);
    const notFirst = [];
    for (const { person, words, label, uiLang, wants, or = [] } of questions)
        await t.test(person, () => {
            const found = findFeatures({
                words,
                label,
                uiLang,
                entries,
                folder,
                limit: 3,
            });
            const ids = found.entries.map(({ id }) => id);
            if (![wants, ...or].includes(ids[0])) notFirst.push(person);
            assert.ok(
                [wants, ...or].some((id) => ids.includes(id)),
                `wanted ${wants}, got ${ids.join(", ")}`,
            );
        });
    assert.ok(
        notFirst.length <= questions.length / 10,
        `${notFirst.length} questions did not find their entry first: ${notFirst.join(" / ")}`,
    );
});

test("when nothing fits, the tool says that this does not mean Bloom cannot do it", () => {
    const { code, out } = run("zzyzx qwertz");
    assert.equal(code, 0);
    assert.match(out, /Nothing in the index fits/);
    assert.match(out, /does NOT mean that Bloom cannot do it/);
    assert.equal(run("zzyzx qwertz", "--json").json().fits, false);
});

test("an entry that says what Bloom cannot do says so", () => {
    assert.match(
        run("--id", "no-spell-check").out,
        /Bloom itself does not do this/,
    );
});

test("an entry says what to tell the person when the AI or Bloom cannot do it", () => {
    const advice = (id) => {
        const { advice } = run("--id", id, "--json").json().entries[0];
        const { out } = run("--id", id);
        if (advice) assert.ok(out.includes(advice), out);
        else assert.doesNotMatch(out, /What to tell them/);
        return advice;
    };
    assert.match(advice("android-app"), /cannot do this for them yet/);
    assert.match(advice("android-app"), /no substitute/);
    assert.match(advice("no-live-coediting"), /Bloom does not do this/);
    assert.match(advice("no-live-coediting"), /no substitute/);
    assert.match(advice("no-spell-check"), /offer what you can do/);
    assert.match(
        run("--id", "no-spell-check").out,
        /In any other language, say that you cannot do this reliably yet/,
    );
    assert.equal(advice("text-size"), undefined);
});

test("--areas works when the tool is started through a link to its folder", (t) => {
    const { code, err } = runCli(
        linkToPackage(t),
        "./tools/features/find-feature.mjs",
        ["--areas"],
    );
    assert.equal(code, 0, err);
});

test("the areas and the entries of one area are listed", () => {
    const { areas } = run("--areas", "--json").json();
    assert.ok(areas.length > 5);
    const listed = run("--area", areas[0].id);
    assert.equal(listed.code, 0);
    assert.equal(listed.out.match(/^ {2}\S+: /gm).length, areas[0].count);
});

test("labels are printed as the person's Bloom shows them", () => {
    const { labels } = run(
        "--id",
        "duplicate-book",
        "--ui-lang",
        "es",
        "--json",
    ).json().entries[0];
    const label = labels.find(
        ({ id }) => id === "CollectionTab.BookMenu.DuplicateBook",
    );
    assert.equal(label.english, "Duplicate Book");
    assert.ok(label.isTranslated);
    assert.notEqual(label.shown, label.english);
    assert.ok(
        run("--id", "duplicate-book", "--ui-lang", "es").out.includes(
            `"${label.shown}" [`,
        ),
    );
});

test("a phrase of the person counts for more than scattered words, and rare words for more than common ones", () => {
    const entries = [
        entry("a", "Colors of a page", ["page with a color"]),
        entry("b", "Order of pages", ["move a page"]),
        entry("c", "Crop", ["cut off the edge of a page"]),
    ];
    const best = (words) => searchEntries(entries, words)[0]?.entry.id;
    assert.equal(best("cut the edge off my page"), "c");
    assert.equal(best("moving pages"), "b");
    assert.equal(best("colours"), "a");
    assert.equal(best("the and of"), undefined);
});

test("Bloom shows approved translations only, unless the person chose to see the others", (t) => {
    const folder = makeLocalization(t, {
        en: [unit("A", "Edit"), unit("B", "Print"), unit("C", "Save")],
        fr: [
            unit("A", "Edit", "Modifier"),
            unit("B", "Print", "Imprimer", false),
        ],
        es: [unit("A", "Edit", "Editar"), unit("C", "Save", "Guardar")],
        mam: [unit("A", "Edit", "Tx'ex")],
    });
    const texts = (...args) =>
        [..."ABC"].map((id) => shownLabels(folder, ...args).get(id).text);
    assert.deepEqual(texts("fr"), ["Modifier", "Print", "Save"]);
    assert.deepEqual(texts("fr", { unapproved: true }), [
        "Modifier",
        "Imprimer",
        "Save",
    ]);
    assert.deepEqual(
        texts("mam"),
        ["Tx'ex", "Print", "Guardar"],
        "Spanish comes before English",
    );
    assert.equal(chooseLanguage(folder, "FR-ca"), "fr");
});

test("a label is found without its accents and dots, in the person's language first", (t) => {
    const folder = makeLocalization(t, {
        en: [unit("A", "Update"), unit("B", "Copy")],
        fr: [
            unit("A", "Update", "Mettre à jour..."),
            unit("B", "Copy", "Copiar"),
        ],
        es: [unit("A", "Update", "Copiar")],
    });
    assert.deepEqual(
        findLabel(folder, "mettre a jour").map(({ id, lang }) => [id, lang]),
        [["A", "fr"]],
    );
    assert.deepEqual(
        findLabel(folder, "Copiar", ["es"]).map(({ id }) => id),
        ["A"],
    );
    assert.deepEqual(findLabel(folder, "Rien"), []);
});

test("a label leads to the entry that is about it, before those that only pass through it", (t) => {
    const folder = makeLocalization(t, {
        en: [unit("Tab.Edit", "Edit"), unit("Tab.Tool", "Music Tool")],
        fr: [unit("Tab.Tool", "Music Tool", "Outil Musique")],
    });
    const entries = [
        entry("x", "Something else", [], {
            where: "[Edit](Tab.Edit) > [Music Tool](Tab.Tool) > [Edit](Tab.Edit)",
        }),
        entry("music", "Background song", [], {
            where: "[Edit](Tab.Edit) > [Music Tool](Tab.Tool)",
        }),
    ];
    const found = findFeatures({
        words: "what is « Outil Musique » for",
        entries,
        folder,
    });
    assert.equal(found.strings[0].id, "Tab.Tool");
    assert.equal(found.entries[0].id, "music");
});

test("a label is read as the person sees it", () => {
    assert.equal(labelText("&amp;Print..."), "Print...");
    assert.equal(labelText("PDF &amp; Print"), "PDF & Print");
    assert.equal(labelText("What&apos;s <g id='1'>Next</g>?"), "What's Next?");
});
