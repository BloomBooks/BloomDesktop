// Translating the front and back matter of a shell, in each front/back matter pack. Automates the
// manual test "Translate All Xmatter Fields" (Test Case ID 132), whose card asks the tester to look
// for corners in different kinds of front/back matter, and whether each field that should be
// translatable can be translated.
//
// For each pack the Settings dialog offers, the test makes a book from "The Moon and the Cap" in the
// Sample Shells that Bloom installs, whose title and credits are in English, French, Spanish and
// Tibetan, in a collection of Tok Pisin and German, which the shell has none of. Then it goes
// through every front and back matter page the way a translator does, and types a translation into
// every box that a field there shows: the title and the cover credits in Tok Pisin (with German for
// the title), and the credits fields in German, the collection's Language 2. A field that appears
// on more than one page (the title) is typed once, and must show the translation wherever it
// appears afterwards.
//
// Where a field shows a box in the book's language and the shell has text in it, the test checks
// that the box's source bubble offers the shell's text to translate from. Fields that show only the
// Language 2 box have no source bubble, by design; there the shell's English is already in the box
// (Bloom copies it there, "bloom-copyFromOtherLanguageIfNecessary"), and the translator types over
// it.
//
// Then it reads the saved book: each field holds what was typed, and the shell's own text in its
// other languages, which the translation left as it was. Last, it restarts Bloom, which rebuilds the
// front and back matter from the book's data, and checks that every page still shows the
// translations.
//
// The ISBN box, whose language is "*", holds no language's text and so is not translated; the test
// leaves it alone.

import { expect, test } from "../fixtures/bloomTest";
import type { IBloomApp } from "../fixtures/bloomTest";
import { readSavedTextBoxTexts } from "../helpers/bookHtml";
import {
    editablePageFrame,
    editBook,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromSourceBook,
    typeInGroup,
} from "../helpers/bookMaking";
import { restartWithCollectionSettings } from "../helpers/collectionSettings";
import {
    getShownBoxes,
    getSourceBubble,
    getSourceBubbleText,
} from "../helpers/sourceBubbles";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

// Language 1 and Language 2 of the collection. The shell has no text in either.
const L1 = "tpi";
const L2 = "de";
const LANGUAGES = [L1, L2];

test.use({
    collectionSpec: { name: "translate-xmatter-fields", languages: LANGUAGES },
});

test.describe.configure({ mode: "serial" });

const kShell = "The Moon and the Cap";

/** A pack the Settings dialog offers: the name it shows, and the pack's key. */
interface IPack {
    option: string;
    key: string;
}

// The packs of the Front & Back Matter page of the Settings dialog (xmatter-packs.spec.ts checks
// which pages each one gives a book).
const PACKS: IPack[] = [
    { option: "Traditional", key: "Traditional" },
    { option: "Paper Saver", key: "Factory" },
    { option: "Super Paper Saver", key: "SuperPaperSaver" },
    { option: "Device", key: "Device" },
    { option: "SIL-PNG", key: "SIL-PNG" },
];

/** One field of one front or back matter page, as the Edit tab shows it. */
interface IShownField {
    /** The data-book key the field's boxes share, e.g. "bookTitle". */
    key: string;
    /** The languages whose box the field shows, which are the ones a translator types in. */
    shown: string[];
    /** The text of each of the field's hidden boxes that has any, by language. */
    hiddenTexts: Record<string, string>;
}

/** Where a field was seen: the page it is on, and the field. */
interface IFieldOnPage {
    pageId: string;
    caption: string;
    field: IShownField;
}

/** The translation group of the field with this data-book key, on the page being edited. */
function fieldSelector(key: string): string {
    return `.bloom-translationGroup:has(> .bloom-editable[data-book="${key}"])`;
}

/** `text` with all its white space taken out. */
function withoutSpaces(text: string): string {
    return text.replace(/\s+/g, "");
}

/**
 * The fields of the front or back matter page being edited that a translator can type in: each
 * translation group that shows, with the languages of its boxes that show and can be edited. A
 * box whose language is "*" (the ISBN) is not a language's text and is left out, and so is a group
 * that shows no box at all (SIL-PNG hides its cover credits and funding).
 */
async function getShownFields(
    page: Page,
    pageId: string,
): Promise<IShownField[]> {
    return editablePageFrame(page)
        .locator(`.bloom-page[id="${pageId}"] .bloom-translationGroup`)
        .evaluateAll((groups) =>
            groups
                .filter(
                    (group) =>
                        (group as HTMLElement).getClientRects().length > 0,
                )
                .map((group) => {
                    const boxes = Array.from(
                        group.querySelectorAll(
                            ":scope > .bloom-editable[lang]",
                        ),
                    ) as HTMLElement[];
                    const isShown = (box: HTMLElement) =>
                        getComputedStyle(box).display !== "none";
                    const hiddenTexts: Record<string, string> = {};
                    for (const box of boxes) {
                        const lang = box.getAttribute("lang")!;
                        const text = box.innerText.trim();
                        if (!isShown(box) && lang !== "z" && text)
                            hiddenTexts[lang] = text;
                    }
                    return {
                        key: boxes[0]?.getAttribute("data-book") ?? "",
                        shown: boxes
                            .filter(
                                (box) =>
                                    isShown(box) &&
                                    box.getAttribute("contenteditable") ===
                                        "true",
                            )
                            .map((box) => box.getAttribute("lang")!)
                            .filter((lang) => lang !== "z" && lang !== "*"),
                        hiddenTexts,
                    };
                })
                .filter((field) => field.key !== "" && field.shown.length > 0),
        );
}

/** What the test types into the box of `language` of the field `key`, in the book of `pack`. */
function translation(pack: IPack, key: string, language: string): string {
    return `${pack.key} ${key} in ${language}`;
}

/** Restart Bloom on the collection with the pack `pack`, and return the new shell page. */
function restartWithPack(bloomApp: IBloomApp, pack: IPack): Promise<Page> {
    return restartWithCollectionSettings(bloomApp, {
        languages: LANGUAGES,
        xmatterPack: pack.key,
    });
}

for (const pack of PACKS) {
    test(`each front and back matter field of a shell can be translated, with the ${pack.option} pack [Test Case ID 132]`, async ({
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(400000));
        let page = await restartWithPack(bloomApp, pack);
        await switchTab(page, "collection");

        await step(`Make a book from the shell "${kShell}"`, () =>
            makeBookFromSourceBook(page, "Sample Shells", kShell),
        );
        const xmatterPages = (await getPages(page)).filter(
            (p) => !p.isContentPage,
        );
        const firstContentPage = (await getContentPages(page))[0];

        // What was typed in each field, by key and language, and every place each field was seen.
        const typed: Record<string, Record<string, string>> = {};
        // The shell's own text in each field's hidden boxes, by key and language, as first seen.
        const shellTexts: Record<string, Record<string, string>> = {};
        const seen: IFieldOnPage[] = [];

        for (const xmatterPage of xmatterPages) {
            await step(
                `Translate every field of the ${xmatterPage.caption} page`,
                async () => {
                    await goToPage(page, xmatterPage.id);
                    for (const field of await getShownFields(
                        page,
                        xmatterPage.id,
                    )) {
                        seen.push({
                            pageId: xmatterPage.id,
                            caption: xmatterPage.caption,
                            field,
                        });
                        const selector = fieldSelector(field.key);
                        if (typed[field.key]) {
                            // A field already translated on an earlier page (the title) shows
                            // that translation here.
                            const expected = field.shown.map((lang) => ({
                                lang,
                                text: typed[field.key][lang],
                            }));
                            expect(
                                await getShownBoxes(page, selector),
                                `The ${field.key} field on the ${xmatterPage.caption} page should show the translation typed into it on an earlier page.`,
                            ).toEqual(expected);
                            continue;
                        }

                        shellTexts[field.key] = field.hiddenTexts;
                        const shellLanguages = Object.keys(
                            field.hiddenTexts,
                        ).sort();
                        if (
                            field.shown.includes(L1) &&
                            shellLanguages.length > 0
                        ) {
                            const bubble = await getSourceBubble(
                                page,
                                selector,
                                L1,
                            );
                            expect(
                                bubble.shown,
                                `The ${field.key} field on the ${xmatterPage.caption} page should show a source bubble to translate from.`,
                            ).toBe(true);
                            expect(
                                bubble.texts.map((text) => text.lang).sort(),
                                `The source bubble of the ${field.key} field should offer each language the shell has it in.`,
                            ).toEqual(shellLanguages);
                            // The bubble runs a box's paragraphs together, so the words are
                            // compared without their spacing.
                            for (const lang of shellLanguages)
                                expect(
                                    withoutSpaces(
                                        await getSourceBubbleText(
                                            page,
                                            selector,
                                            lang,
                                        ),
                                    ),
                                    `The source bubble's ${lang} for the ${field.key} field should be the shell's ${lang} text.`,
                                ).toBe(withoutSpaces(field.hiddenTexts[lang]));
                        }

                        typed[field.key] = {};
                        for (const lang of field.shown) {
                            const text = translation(pack, field.key, lang);
                            await typeInGroup(page, selector, lang, text);
                            typed[field.key][lang] = text;
                        }
                    }
                },
            );
        }

        // The shell has text in each of these fields, so every pack must have offered each of them
        // to translate; a pack that offered none of its fields would otherwise pass.
        for (const key of [
            "bookTitle",
            "originalContributions",
            "originalAcknowledgments",
        ])
            expect(
                typed[key],
                `The ${pack.option} pack should offer the ${key} field to translate. Fields offered: ${Object.keys(typed).join(", ")}.`,
            ).toBeTruthy();
        expect(
            Object.keys(typed[`bookTitle`]).sort(),
            "The title should be translated in both of the book's languages.",
        ).toEqual([...LANGUAGES].sort());

        await step("Leave the front and back matter, which saves it", () =>
            goToPage(page, firstContentPage.id),
        );
        // Bloom renames the book's folder to its new title when it saves it.
        const bookFolder = await findBookFolder(page, typed.bookTitle[L1]);

        await step(
            "Each field saved its translations beside the shell's own text",
            async () => {
                for (const { pageId, caption, field } of seen) {
                    const saved = await readSavedTextBoxTexts(
                        page,
                        bookFolder,
                        pageId,
                        fieldSelector(field.key),
                    );
                    for (const lang of Object.keys(typed[field.key]))
                        expect(
                            saved[lang],
                            `The saved ${field.key} field on the ${caption} page should hold the ${lang} translation.`,
                        ).toBe(typed[field.key][lang]);
                    for (const lang of Object.keys(shellTexts[field.key]))
                        expect(
                            withoutSpaces(saved[lang] ?? ""),
                            `The saved ${field.key} field on the ${caption} page should still hold the shell's ${lang} text.`,
                        ).toBe(withoutSpaces(shellTexts[field.key][lang]));
                }
            },
        );

        await step(
            "Restart Bloom, which rebuilds the front and back matter",
            async () => {
                page = await restartWithPack(bloomApp, pack);
                await editBook(page, bookFolder);
            },
        );

        await step(
            "Every front and back matter page still shows its translations",
            async () => {
                for (const { pageId, caption, field } of seen) {
                    await goToPage(page, pageId);
                    expect(
                        await getShownBoxes(page, fieldSelector(field.key)),
                        `After the restart, the ${field.key} field on the ${caption} page should show its translations.`,
                    ).toEqual(
                        field.shown.map((lang) => ({
                            lang,
                            text: typed[field.key][lang],
                        })),
                    );
                }
            },
        );
    });
}
