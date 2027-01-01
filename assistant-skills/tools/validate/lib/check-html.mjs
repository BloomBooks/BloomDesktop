// The checks that need only the book's HTML. See rules.mjs for what each rule means and why.
import { createHash } from "node:crypto";
import { parseHtml, parseStyle } from "./parse-html.mjs";
import {
    languagesOfBook,
    languagesOfGroup,
} from "../../lib/shown-languages.mjs";
import { RULES_BY_ID } from "./rules.mjs";
import {
    checkButtons,
    checkDrawers,
    checkForTranslators,
    checkAttention,
    checkGameConfiguration,
    checkGameMedia,
    checkGameMediaPage,
    checkNamesOfGames,
    checkTargetMarks,
    readGames,
    writeGameOnPage,
} from "./advanced-games.mjs";

// The sizes a user can choose in Bloom (SizeAndOrientation.GetSizeAndOrientationChoices).
export const PAGE_SIZES = [
    "A5Portrait",
    "A5Landscape",
    "A6Portrait",
    "A6Landscape",
    "A4Portrait",
    "A4Landscape",
    "A3Portrait",
    "A3Landscape",
    "B5Portrait",
    "LetterPortrait",
    "LetterLandscape",
    "LegalPortrait",
    "LegalLandscape",
    "HalfLetterPortrait",
    "HalfLetterLandscape",
    "HalfFolioPortrait",
    "QuarterLetterPortrait",
    "QuarterLetterLandscape",
    "Device16x9Portrait",
    "Device16x9Landscape",
    "Ebook2x3Portrait",
    "Ebook7x5Landscape",
    "Cm13Landscape",
    "USComicPortrait",
    "Size6x9Portrait",
    "Size6x9Landscape",
];

const DATA_DIV_KEYS = [
    "data-book",
    "data-derived",
    "data-collection",
    "data-library",
    "data-xmatter-page",
];

const TEXT_FORMATTING_PROPERTIES = new Set([
    "font-size",
    "font-family",
    "font",
    "color",
    "font-weight",
    "font-style",
    "text-decoration",
    "line-height",
    "letter-spacing",
    "word-spacing",
    "text-indent",
]);

// What Bloom itself puts in the style attribute of a div: position and size, not looks.
const ALLOWED_DIV_PROPERTIES =
    /^(--.*|position|top|right|bottom|left|(min-|max-)?(width|height)|z-index|transform|(margin|padding)(-(top|right|bottom|left))?|overflow(-[xy])?|opacity|touch-action|direction|unicode-bidi)$/;

// Styles that Bloom's own stylesheets define, so the book need not.
const BUILTIN_STYLES = new Set([
    "normal",
    "Title-On-Cover",
    "Title-On-Title-Page",
    "Cover-Default",
    "Credits-Page",
    "Content-On-Title-Page",
    "Inside-Front-Cover",
    "Inside-Back-Cover",
    "Outside-Back-Cover",
    "ImageDescriptionEdit",
    "Bubble",
    "Heading1",
    "Heading2",
    "Heading3",
    "BigWords",
    "Equation",
    "QuizHeader",
    "QuizAnswer",
    "QuizQuestion",
    "GameHeader",
]);

// What XML allows as the name of an attribute, with letters of any alphabet.
const IS_XML_NAME = /^[\p{L}_:][\p{L}\p{N}_:.-]*$/u;
const BLOCKS_THAT_END_A_PARAGRAPH = new Set([
    "div",
    "p",
    "ul",
    "ol",
    "table",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
]);

/** Pictures that Bloom supplies when a book lacks them. */
export const isPlaceholder = (src) =>
    /(^|\/)placeHolder[^/]*\.(png|svg)$/i.test(src);

/** Whether a string has anything a reader would see. */
export const hasVisibleText = (text) =>
    /[^\s\u00a0\u200b\u200c\u200d\ufeff]/.test(text);

/** An element as a reader of the file would look for it: tag, id or classes. */
export const describe = (el) => {
    const classes = [...el.classes].slice(0, 4).join(".");
    return `${el.tag}${el.attrs.id ? `#${el.attrs.id}` : ""}${classes ? `.${classes}` : ""}`;
};

const isDataDiv = (el) => el.attrs.id === "bloomDataDiv";
const isMatter = (page) =>
    page.has("bloom-frontMatter") || page.has("bloom-backMatter");

/** Collects findings. `page` is one of the entries that `checkHtml` makes for the pages. */
export class Findings {
    constructor() {
        this.list = [];
    }

    add(ruleId, message, { page, el, line } = {}) {
        const rule = RULES_BY_ID.get(ruleId);
        if (!rule) throw new Error(`No rule has the id ${ruleId}.`);
        const finding = { rule: ruleId, severity: rule.severity, message };
        if (page)
            finding.page = {
                position: page.position,
                number: page.number,
                id: page.id,
            };
        if (el) finding.element = describe(el);
        const where = line ?? el?.line;
        if (where) finding.line = where;
        this.list.push(finding);
    }
}

/**
 * Check a book's HTML.
 * @param {string} html
 * @param {{customCss?: string[], collectionLanguages?: string[], findings?: Findings}} options `customCss` holds the text of the
 *   book's own stylesheets, where a named style may be defined. `collectionLanguages` holds the tags of the
 *   collection's first, second and third language, if known.
 * @returns {{findings: Findings, everything: El[], inDataDiv: Set<El>, pageOf: Function, metas: Map}} the findings, and
 *   what checking the files around the book needs: every element (each page has the script and settings of its game
 *   in its attributes), those in the data div, a function that gives the page of an element ({el, position, number, id, isMatter}), and the content of the <meta> elements by name.
 */
export const checkHtml = (
    html,
    { customCss = [], collectionLanguages, findings } = {},
) => {
    findings ??= new Findings();
    const { root, problems } = parseHtml(html.replace(/^\ufeff/, ""));
    const everything = [...root.descendants()];
    const htmlEl = root.children.find((el) => el.tag === "html");
    const body = htmlEl?.children.find((el) => el.tag === "body");
    const metas = new Map(
        everything
            .filter((el) => el.tag === "meta" && el.attrs.name)
            .map((el) => [el.attrs.name, el.attrs.content ?? ""]),
    );
    const maintenanceLevel = parseInt(metas.get("maintenanceLevel"), 10) || 0;

    // contains(@class,'bloom-page') is how Bloom finds pages, but no other class it writes has
    // that in its name, so the exact class will do.
    const pageEls = everything.filter(
        (el) => el.tag === "div" && el.has("bloom-page"),
    );
    const pages = pageEls.map((el, i) => ({
        el,
        position: i + 1,
        number: el.attrs["data-page-number"] || undefined,
        id: el.attrs.id || undefined,
        isMatter: isMatter(el),
    }));
    const pageByEl = new Map(pages.map((page) => [page.el, page]));
    const pageOf = (el) => pageByEl.get(el?.closest((e) => pageByEl.has(e)));
    const at = (el) => ({ el, page: pageOf(el) });
    const add = (rule, message, el) =>
        findings.add(rule, message, el ? at(el) : {});
    const dataDivs = everything.filter(isDataDiv);
    const inDataDiv = new Set(
        dataDivs.flatMap((div) => [div, ...div.descendants()]),
    );
    const withClass = (className) =>
        everything.filter((el) => el.has(className));

    checkStructure({
        html,
        problems,
        htmlEl,
        body,
        everything,
        pages,
        pageByEl,
        pageOf,
        dataDivs,
        metas,
        add,
        findings,
    });
    checkPages({ pages, pageOf, add });
    checkDataDiv({ dataDivs, add });
    checkText({ everything, inDataDiv, pageOf, add });
    checkLanguagesShown({ pages, dataDivs, collectionLanguages, add });
    checkStyles({ everything, inDataDiv, customCss, add, findings });
    checkOrigami({ withClass, inDataDiv, pageOf, add });
    checkCanvases({ withClass, inDataDiv, pageOf, add, maintenanceLevel });
    const pageIds = new Set(pages.map((page) => page.id).filter(Boolean));
    const pagesById = new Map(pageEls.map((el) => [el.attrs.id, el]));
    const games = readGames(dataDivs[0], add);
    if (games) checkGameMedia(pagesById, games, add);
    for (const page of pageEls) {
        checkGameMediaPage(page, add);
        checkGameConfiguration(page, pageIds, add);
        if (games) {
            checkNamesOfGames(page, pagesById, games, add);
            writeGameOnPage(page, games);
        }
        checkGame(page, add);
        checkAttention(page, add);
        checkButtons(page, add);
    }
    checkAudioMarkup({ everything, inDataDiv, pageOf, add });

    for (const page of pages)
        if (!page.isMatter && isBlank(page.el))
            add(
                "page/blank",
                "This page has no text, picture, video or activity.",
                page.el,
            );

    return { findings, everything, inDataDiv, pageOf, metas };
};

/** The tags, the parts of the file and the ids. */
const checkStructure = ({
    html,
    problems,
    htmlEl,
    body,
    everything,
    pages,
    pageByEl,
    pageOf,
    dataDivs,
    metas,
    add,
    findings,
}) => {
    if (!htmlEl || !body)
        findings.add(
            "structure/html-and-body",
            `The file has no ${htmlEl ? "<body>" : "<html>"} element at its top level.`,
        );
    for (const problem of problems) {
        const where = {
            line: problem.line,
            el: problem.el,
            page: pageOf(problem.el),
        };
        if (problem.kind === "unclosed")
            findings.add(
                "structure/tags-balanced",
                `<${problem.tag}> is never closed. ${problem.closedBy ? `It was still open at ${problem.closedBy}. ` : ""}Add the missing </${problem.tag}>.`,
                where,
            );
        else if (problem.kind === "stray-end-tag")
            findings.add(
                "structure/tags-balanced",
                `</${problem.tag}> closes nothing. Either it is extra, or its start tag was removed, or an earlier extra end tag closed too much.`,
                where,
            );
        else
            findings.add(
                "structure/self-closed",
                `<${problem.tag} .../> has content in HTML. Write <${problem.tag} ...></${problem.tag}>.`,
                where,
            );
    }
    for (const el of everything) {
        // Bloom leaves out a quote that stands alone, as in title="a dog"".
        const wrongName = Object.keys(el.attrs).find(
            (name) => !IS_XML_NAME.test(name) && !/^["']$/.test(name),
        );
        if (wrongName !== undefined)
            add(
                "structure/attributes",
                `${describe(el)} has an attribute named ${wrongName.slice(0, 40)}. A quote inside the value of the attribute before it probably ended that value too early. In data-bubble, every quote is a backtick.`,
                el,
            );
        if (el.tag !== "p") continue;
        const block = el.children.find((c) =>
            BLOCKS_THAT_END_A_PARAGRAPH.has(c.tag),
        );
        if (block)
            add(
                "structure/block-in-paragraph",
                `A <p> contains a <${block.tag}>. Close the paragraph before it.`,
                block,
            );
    }
    const replacement = html.indexOf("\ufffd");
    if (replacement !== -1)
        findings.add(
            "structure/encoding",
            `The file has ${html.split("\ufffd").length - 1} replacement character(s) (U+FFFD) where letters were lost. Read and write the file as UTF-8, starting again from a good copy.`,
            { line: html.slice(0, replacement).split("\n").length },
        );
    if (pages.length === 0)
        findings.add("structure/has-pages", "The book has no .bloom-page.");
    for (const { el } of pages)
        if (el.parent !== body)
            add(
                "structure/pages-at-body-level",
                `This page is inside ${describe(el.parent)} (line ${el.parent.line}) and must be a direct child of <body>.`,
                el,
            );
    for (const el of body?.children ?? []) {
        if (
            pageByEl.has(el) ||
            isDataDiv(el) ||
            /^(script|style|link)$/.test(el.tag)
        )
            continue;
        if (el.children.length === 0 && !hasVisibleText(el.text())) continue;
        const before = pages.filter((p) => p.el.line < el.line).at(-1);
        findings.add(
            "structure/stray-body-content",
            `${describe(el)} is a direct child of <body> but is neither a page nor the data div.${before ? ` It follows page ${before.position}; if it belongs there, that page was closed too early.` : ""}`,
            { el },
        );
    }

    const elementById = new Map();
    for (const tag of ["textarea", "p", "img"]) {
        for (const el of everything) {
            if (el.tag !== tag || el.attrs.id === undefined) continue;
            const id = el.attrs.id;
            const first = elementById.get(id);
            if (first)
                add(
                    "structure/unique-ids",
                    `The id "${id}" of this <${tag}> is already on the <${first.tag}> on line ${first.line}. ${id ? "Give this one a new GUID" : "Remove the empty id attribute"}.`,
                    el,
                );
            else elementById.set(id, el);
        }
    }

    if (dataDivs.length !== 1)
        findings.add(
            "structure/one-data-div",
            dataDivs.length === 0
                ? "There is no #bloomDataDiv, so the title, languages and credits are lost."
                : `There are ${dataDivs.length} elements with the id bloomDataDiv.`,
            { el: dataDivs[1] },
        );
    else if (dataDivs[0].parent !== body)
        add(
            "structure/one-data-div",
            "#bloomDataDiv must be a direct child of <body>.",
            dataDivs[0],
        );
    if (htmlEl && !metas.has("BloomFormatVersion"))
        findings.add(
            "structure/format-version",
            'The head has no <meta name="BloomFormatVersion">.',
        );
};

const checkPages = ({ pages, pageOf, add }) => {
    const pageById = new Map();
    const sizes = new Map();
    for (const page of pages) {
        const { el } = page;
        const id = el.attrs.id ?? "";
        if (!id)
            add("page/has-id", "This page has no id. Give it a new GUID.", el);
        else {
            if (/[\s"'=<>]/.test(id))
                add(
                    "page/valid-id",
                    `The page id "${id}" has a character that Bloom cannot search for. Use a new GUID.`,
                    el,
                );
            if (pageById.has(id))
                add(
                    "page/unique-id",
                    `The pages at positions ${pageById.get(id).position} and ${page.position} have the same id. Give the new one a new GUID.`,
                    el,
                );
            else pageById.set(id, page);
        }

        const sizeClasses = [...el.classes].filter(
            (c) => /(portrait|landscape)$/i.test(c) && !/^layout-/.test(c),
        );
        const known = sizeClasses.filter((c) => PAGE_SIZES.includes(c));
        if (known.length !== 1 || sizeClasses.length !== 1)
            add(
                "page/has-size-class",
                sizeClasses.length === 0
                    ? "This page has no size class such as A5Portrait. Use the one that the book's other pages have."
                    : sizeClasses.length > 1
                      ? `This page has ${sizeClasses.length} size classes: ${sizeClasses.join(", ")}. Keep one.`
                      : `Bloom has no page size called ${sizeClasses[0]}.`,
                el,
            );
        if (known.length === 1)
            sizes.set(known[0], [...(sizes.get(known[0]) ?? []), page]);

        const marginBoxes = [...el.descendants()].filter(
            (e) => e.has("marginBox") && pageOf(e) === page,
        );
        if (marginBoxes.length === 0)
            add("page/has-margin-box", "This page has no .marginBox.", el);
        // Bloom looks at the last one when there are several.
        const marginBox = marginBoxes.at(-1);
        if (marginBox && !el.has("bloom-customLayout")) {
            if (marginBox.children.length === 0)
                add(
                    "page/margin-box-not-empty",
                    'The .marginBox is empty. If the page is meant to be blank, put <div class="split-pane-component-inner"></div> in it; otherwise restore what was there or remove the page.',
                    marginBox,
                );
            else if (marginBox.children.some((c) => c.has("pageLabel")))
                add(
                    "page/margin-box-not-empty",
                    "The .pageLabel is inside the .marginBox. It belongs before it, as a direct child of the page.",
                    marginBox,
                );
        }
        for (const child of el.children) {
            if (
                [
                    "pageLabel",
                    "pageDescription",
                    "marginBox",
                    "bloom-pageCoverColor",
                    "bloom-translationGroup",
                ].some((c) => child.has(c)) ||
                child.tag === "script" ||
                child.tag === "style" ||
                [...child.descendants()].some((e) => e.has("marginBox"))
            )
                continue;
            if (!page.isMatter)
                add(
                    "page/expected-children",
                    `${describe(child)} is a direct child of the page and should be inside its .marginBox.`,
                    child,
                );
        }
        if (
            !page.isMatter &&
            !["numberedPage", "side-left", "side-right"].some((c) => el.has(c))
        )
            add(
                "page/content-numbered",
                'This content page has no "numberedPage" class, so it gets no page number.',
                el,
            );
    }
    if (sizes.size > 1) {
        const [[commonSize], ...others] = [...sizes].sort(
            (a, b) => b[1].length - a[1].length,
        );
        for (const [size, those] of others)
            add(
                "page/same-size",
                `Page(s) ${those.map((p) => p.position).join(", ")} are ${size}, and the rest of the book is ${commonSize}.`,
                those[0].el,
            );
    }
};

const checkDataDiv = ({ dataDivs, add }) => {
    for (const entry of dataDivs.length === 1 ? dataDivs[0].children : []) {
        if (!DATA_DIV_KEYS.some((key) => entry.attrs[key] !== undefined))
            add(
                "data-div/keyed",
                `This child of the data div has none of ${DATA_DIV_KEYS.join(", ")}.`,
                entry,
            );
        const key = entry.attrs["data-book"] ?? entry.attrs["data-derived"];
        if (key !== undefined && entry.attrs.lang === undefined)
            add(
                "data-div/lang",
                `The value of "${key}" has no lang. Use lang="*" if it has no language.`,
                entry,
            );
    }
};

const isBlank = (page) => {
    for (const el of page.descendants()) {
        if (el.has("bloom-editable") && hasVisibleText(el.text())) return false;
        if (el.tag === "img" && !isPlaceholder(el.attrs.src ?? ""))
            return false;
        if (/background-image/.test(el.attrs.style ?? "")) return false;
        if (/^(video|iframe|table|textarea|input|button|canvas)$/.test(el.tag))
            return false;
    }
    return !page.has("bloom-interactive-page");
};

const checkText = ({ everything, inDataDiv, pageOf, add }) => {
    for (const el of everything) {
        // The data div stores custom covers too, whose parts are not displayed there.
        if (inDataDiv.has(el)) continue;
        if (el.has("bloom-translationGroup")) {
            const outer = el.parent?.closest((e) =>
                e.has("bloom-translationGroup"),
            );
            if (outer)
                add(
                    "text/group-not-nested",
                    `This .bloom-translationGroup is inside the one on line ${outer.line}.`,
                    el,
                );
            const boxes = el.children.filter(
                (c) => c.has("bloom-editable") || c.tag === "textarea",
            );
            if (boxes.length === 0)
                add(
                    "text/group-has-editable",
                    'This .bloom-translationGroup has no .bloom-editable child. Add one for each language of the book, or one with lang="z".',
                    el,
                );
            const seen = new Map();
            for (const box of boxes) {
                const lang = box.attrs.lang;
                if (!lang || lang === "z") continue;
                if (seen.has(lang))
                    add(
                        "text/one-editable-per-language",
                        `This group already has a box with lang="${lang}" on line ${seen.get(lang).line}.`,
                        box,
                    );
                else seen.set(lang, box);
            }
        }
        if (!el.has("bloom-editable")) continue;
        if (el.tag !== "div")
            add(
                "text/editable-is-div",
                `This .bloom-editable is a <${el.tag}>.`,
                el,
            );
        if (!el.attrs.lang?.trim())
            add(
                "text/editable-has-lang",
                'This .bloom-editable has no lang. Use the language code of its text, or "*" for text that has no language.',
                el,
            );
        const page = pageOf(el);
        if (
            page &&
            !page.isMatter &&
            !page.el.has("bloom-interactive-page") &&
            el.attrs.lang !== "*" &&
            !el.parent.has("bloom-translationGroup")
        )
            add(
                "text/editable-in-group",
                `This .bloom-editable is a child of ${describe(el.parent)}, not of a .bloom-translationGroup.`,
                el,
            );
    }
};

/** Finds words that no reader sees, because their language is not one that their group shows. */
const checkLanguagesShown = ({ pages, dataDivs, collectionLanguages, add }) => {
    const tags = [1, 2, 3].map((n) =>
        dataDivs
            .flatMap((div) => div.children)
            .find((el) => el.attrs["data-book"] === `contentLanguage${n}`)
            ?.text()
            .trim(),
    );
    const ofBook = languagesOfBook(tags, collectionLanguages);
    if (!ofBook) return;
    for (const { el: page, isMatter } of pages) {
        if (isMatter) continue;
        const groups = [...page.descendants()]
            .filter(
                (el) =>
                    el.has("bloom-translationGroup") &&
                    !el.has("bloom-imageDescription") &&
                    // The line at the top of a game, which Bloom's own pages have only in English.
                    ![el, ...el.children].some((e) =>
                        e.has("GameHeader-style"),
                    ),
            )
            .map((group) => {
                const languages = group.children
                    .filter(
                        (box) =>
                            box.has("bloom-editable") &&
                            box.attrs.lang &&
                            box.attrs.lang !== "z" &&
                            hasVisibleText(box.text()),
                    )
                    .map((box) => box.attrs.lang);
                const shown = languagesOfGroup(
                    group.attrs["data-default-languages"],
                    ofBook,
                    collectionLanguages,
                );
                return {
                    group,
                    languages,
                    shown,
                    isHidden:
                        !!shown && !languages.some((l) => shown.includes(l)),
                };
            })
            .filter(({ languages }) => languages.length);
        const hidden = groups.filter((g) => g.isHidden);
        // In a book that is being translated, a page often has a few boxes that are not done yet. A game
        // cannot be played without one of its boxes.
        const isGame = !!page.attrs["data-activity"];
        if (!hidden.length || (!isGame && hidden.length < groups.length))
            continue;
        const { group, languages, shown } = hidden[0];
        const more =
            hidden.length > 1 ? ` (and ${hidden.length - 1} more here)` : "";
        add(
            "text/language-not-shown",
            `The words in this group${more} are in ${languages.join(", ")}, but it shows only ${shown.join(", ") || "a language that the book does not have"}, so readers do not see them. To show them, set data-default-languages on the group: "N1" for the collection's second language, "N2" for the third, or the language's code.`,
            group,
        );
    }
};

const checkStyles = ({ everything, inDataDiv, customCss, add, findings }) => {
    for (const el of everything) {
        if (!el.attrs.style || inDataDiv.has(el)) continue;
        const properties = Object.keys(parseStyle(el.attrs.style));
        if (el.tag === "div") {
            // Bloom itself styles other divs, such as a picture's, and those on activity pages.
            if (
                ![
                    "bloom-editable",
                    "bloom-translationGroup",
                    "split-pane",
                    "split-pane-component",
                    "split-pane-component-inner",
                    "marginBox",
                    "bloom-page",
                ].some((c) => el.has(c)) ||
                el.closest((e) => e.has("bloom-interactive-page"))
            )
                continue;
            const isOverPicture = el.closest(
                (e) =>
                    e.has("bloom-canvas-element") ||
                    e.has("bloom-textOverPicture"),
            );
            const wrong = properties.filter(
                (p) =>
                    !ALLOWED_DIV_PROPERTIES.test(p) &&
                    // Bloom writes these two itself: a size to measure em units by, and the text
                    // color that the user gives a bubble.
                    !(p === "font-size" && el.has("bloom-translationGroup")) &&
                    !(p === "color" && isOverPicture),
            );
            if (wrong.length > 0)
                add(
                    "style/no-inline-div-styling",
                    `This <div> has ${wrong.join(", ")} in its style attribute. Put the look in a named style and a rule in userModifiedStyles.`,
                    el,
                );
        } else if (
            (el.tag === "p" || el.tag === "span") &&
            el.closest((e) => e.has("bloom-editable"))
        ) {
            const formatting = properties.filter((p) =>
                TEXT_FORMATTING_PROPERTIES.has(p),
            );
            if (formatting.length > 0)
                add(
                    "style/no-inline-text-formatting",
                    `This <${el.tag}> has ${formatting.join(", ")} in its style attribute.`,
                    el,
                );
        }
    }

    const userModified = everything.find(
        (el) => el.tag === "style" && el.attrs.title === "userModifiedStyles",
    );
    const css = (userModified?.text() ?? "").replace(/\/\*[\s\S]*?\*\//g, " ");
    const seen = new Set();
    for (const [, selectorText] of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
        const selector = selectorText.replace(/\s+/g, " ").trim().toLowerCase();
        if (seen.has(selector))
            findings.add(
                "style/unique-user-modified-selectors",
                `userModifiedStyles has more than one rule for "${selector}". Join them into one.`,
                { el: userModified },
            );
        seen.add(selector);
    }

    const defined = new Set(BUILTIN_STYLES);
    for (const text of [css, ...customCss])
        for (const [, name] of text.matchAll(/\.([A-Za-z0-9_-]+)-style\b/g))
            defined.add(name);
    const reported = new Set();
    for (const el of everything) {
        if (!el.has("bloom-editable") && !el.has("bloom-translationGroup"))
            continue;
        for (const className of el.classes) {
            const name = /^([A-Za-z0-9_-]+)-style$/.exec(className)?.[1];
            if (!name || defined.has(name) || reported.has(name)) continue;
            reported.add(name);
            add(
                "style/named-style-defined",
                `The style "${className}" is used but not defined in the book.`,
                el,
            );
        }
    }
};

/** What an empty pane holds, or undefined when the pane has something in it. */
const emptiness = (inner) => {
    const inside = [...inner.descendants()];
    if (
        inside.some(
            (e) =>
                e.has("split-pane") ||
                e.has("bloom-videoContainer") ||
                e.has("bloom-widgetContainer") ||
                e.has("bloom-table") ||
                /^(video|iframe|table|input|button|textarea|svg)$/.test(e.tag),
        ) ||
        hasVisibleText(
            inside
                .filter((e) => e.has("bloom-editable") && e.attrs.lang !== "z")
                .map((e) => e.text())
                .join(""),
        )
    )
        return undefined;
    const images = inside.filter((e) => e.tag === "img");
    if (images.some((img) => !isPlaceholder(img.attrs.src ?? "")))
        return undefined;
    if (inside.some((e) => /background-image/.test(e.attrs.style ?? "")))
        return undefined;
    if (images.length > 0) return "only the placeholder picture";
    // Bloom gives the same class to a text box that a page's author has turned off.
    const groups = inside.filter(
        (e) => e.has("bloom-translationGroup") && !e.has("box-header-off"),
    );
    if (groups.length > 0) return "only an empty text box";
    return inside.length > 0 && hasVisibleText(inner.text())
        ? undefined
        : "nothing";
};

const percent = (value) => {
    const match = /^([\d.]+)%$/.exec(value ?? "");
    return match ? parseFloat(match[1]) : undefined;
};

const checkOrigami = ({ withClass, inDataDiv, pageOf, add }) => {
    for (const split of withClass("split-pane")) {
        if (inDataDiv.has(split)) continue;
        const horizontal = split.has("horizontal-percent");
        if (horizontal === split.has("vertical-percent")) {
            add(
                "layout/split-pane-direction",
                `This .split-pane has ${horizontal ? "both" : "neither"} horizontal-percent and vertical-percent.`,
                split,
            );
            continue;
        }
        const panes = split.children.filter((c) =>
            c.has("split-pane-component"),
        );
        const dividers = split.children.filter((c) =>
            c.has("split-pane-divider"),
        );
        const shims = split.children.filter((c) =>
            c.has("split-pane-resize-shim"),
        );
        for (const child of split.children)
            if (
                !panes.includes(child) &&
                !dividers.includes(child) &&
                !shims.includes(child)
            )
                add(
                    "layout/split-children",
                    `${describe(child)} does not belong directly in a .split-pane.`,
                    child,
                );
        if (shims.length > 1)
            add(
                "layout/split-children",
                `This .split-pane has ${shims.length} .split-pane-resize-shim children. Keep one.`,
                split,
            );
        if (panes.length !== 2)
            add(
                "layout/two-panes",
                `This .split-pane has ${panes.length} pane(s) and must have two.${panes.length === 1 ? " If you removed a pane, replace this .split-pane with the content of the pane that is left." : ""}`,
                split,
            );
        if (dividers.length !== 1)
            add(
                "layout/one-divider",
                `This .split-pane has ${dividers.length} dividers and must have one.`,
                split,
            );
        if (panes.length !== 2) continue;

        const [first, second] = panes;
        const [divider] = dividers;
        const names = horizontal
            ? ["position-top", "position-bottom", "horizontal-divider"]
            : ["position-left", "position-right", "vertical-divider"];
        [first, second, divider].forEach((el, i) => {
            if (el && !el.has(names[i]))
                add(
                    "layout/pane-positions",
                    `The ${["first pane", "second pane", "divider"][i]} of this ${horizontal ? "horizontal-percent" : "vertical-percent"} split must have the class ${names[i]}.`,
                    el,
                );
        });
        if (!divider) continue;

        // Both numbers measure the second pane, from the bottom or the right.
        const edge = horizontal ? "bottom" : "right";
        const extent = horizontal ? "height" : "width";
        const values = [
            parseStyle(first.attrs.style)[edge],
            parseStyle(divider.attrs.style)[edge],
            parseStyle(second.attrs.style)[extent],
        ];
        const given = values.filter((v) => v !== undefined);
        const numbers = values.map(percent);
        if (
            given.length > 0 &&
            (numbers.includes(undefined) ||
                Math.max(...numbers) - Math.min(...numbers) > 0.5)
        )
            add(
                "layout/pane-sizes-pair",
                `The sizes of this split do not agree: the first pane has ${edge}: ${values[0] ?? "(none)"}, the divider ${edge}: ${values[1] ?? "(none)"}, the second pane ${extent}: ${values[2] ?? "(none)"}. All three must be the same percentage.`,
                split,
            );

        const page = pageOf(split);
        if (page?.isMatter || page?.el.has("bloom-interactive-page")) continue;
        panes.forEach((pane, i) => {
            const inner = pane.children.find((c) =>
                c.has("split-pane-component-inner"),
            );
            if (!inner || pane.children.some((c) => c.has("split-pane")))
                return;
            const holds = emptiness(inner);
            if (!holds) return;
            const size = numbers[2];
            const share =
                size === undefined
                    ? ""
                    : `, and takes ${Math.round(i === 0 ? 100 - size : size)}% of its split`;
            add(
                "layout/empty-pane",
                `The ${names[i].slice("position-".length)} pane holds ${holds}${share}.`,
                pane,
            );
        });
    }

    for (const pane of withClass("split-pane-component")) {
        if (inDataDiv.has(pane) || pane.has("marginBox")) continue;
        if (!pane.parent.has("split-pane"))
            add(
                "layout/pane-in-split",
                `This .split-pane-component is inside ${describe(pane.parent)} and must be a direct child of a .split-pane.`,
                pane,
            );
        const contents = pane.children.filter(
            (c) => c.has("split-pane-component-inner") || c.has("split-pane"),
        );
        if (contents.length !== 1 || pane.children.length !== 1)
            add(
                "layout/pane-content",
                contents.length === 0
                    ? "This pane has neither a .split-pane-component-inner nor a nested .split-pane."
                    : `This pane has ${pane.children.length} children: ${pane.children.map(describe).join(", ")}. It must have one .split-pane-component-inner or one nested .split-pane.`,
                pane,
            );
    }
    for (const inner of withClass("split-pane-component-inner")) {
        if (inDataDiv.has(inner)) continue;
        if (
            !inner.parent.has("split-pane-component") &&
            !inner.parent.has("marginBox")
        )
            add(
                "layout/pane-in-split",
                `This .split-pane-component-inner is inside ${describe(inner.parent)} and must be in a .split-pane-component or the .marginBox.`,
                inner,
            );
    }
    for (const marginBox of withClass("marginBox")) {
        if (inDataDiv.has(marginBox)) continue;
        const position = [...marginBox.classes].find((c) =>
            c.startsWith("position-"),
        );
        const sizes = Object.keys(parseStyle(marginBox.attrs.style)).filter(
            (p) => /^(top|bottom|left|right|width|height)$/.test(p),
        );
        if (position || sizes.length > 0)
            add(
                "layout/margin-box-position",
                `The .marginBox has ${[position, ...sizes.map((s) => `${s} in its style`)].filter(Boolean).join(" and ")}. Remove it.`,
                marginBox,
            );
    }
};

const checkCanvases = ({
    withClass,
    inDataDiv,
    pageOf,
    add,
    maintenanceLevel,
}) => {
    for (const canvas of withClass("bloom-canvas")) {
        if (!pageOf(canvas) && !inDataDiv.has(canvas))
            add(
                "canvas/in-page",
                "This .bloom-canvas is outside every page.",
                canvas,
            );
        // Before canvases had elements, the picture could be named by the canvas's own style or, in
        // the data div, by its text.
        const isOldPicture =
            /background-image/.test(canvas.attrs.style ?? "") ||
            (inDataDiv.has(canvas) && canvas.attrs["data-book"] !== undefined);
        if (
            !isOldPicture &&
            !canvas.children.some(
                (c) =>
                    c.has("bloom-canvas-element") ||
                    (c.tag === "img" &&
                        !canvas.has("bloom-has-canvas-element")),
            )
        )
            add(
                "canvas/has-content",
                "This .bloom-canvas has no .bloom-canvas-element. Give it one with bloom-backgroundImage and the picture, or remove the canvas and its pane.",
                canvas,
            );
        // Bloom's own Table of Contents page has its link grid before the background picture.
        const elements = canvas.children.filter(
            (c) =>
                c.has("bloom-canvas-element") &&
                !c.children.some((child) => child.has("bloom-link-grid")),
        );
        const background = elements.find((c) => c.has("bloom-backgroundImage"));
        if (background && background !== elements[0])
            add(
                "canvas/background-first",
                `The background picture comes after ${elements.indexOf(background)} other .bloom-canvas-element, so it lies on top of them and takes their clicks. Move it before them.`,
                background,
            );
    }
    for (const el of withClass("bloom-canvas-element")) {
        if (!el.parent.has("bloom-canvas"))
            add(
                "canvas/element-in-canvas",
                `This .bloom-canvas-element is inside ${describe(el.parent)} and must be a direct child of a .bloom-canvas.`,
                el,
            );
        const containers = el.children.filter((c) =>
            c.has("bloom-imageContainer"),
        );
        const hasContent =
            containers.length > 0 ||
            el.children.some(
                (c) =>
                    [
                        "bloom-translationGroup",
                        "bloom-editable",
                        "bloom-videoContainer",
                        "bloom-widgetContainer",
                        "bloom-rectangle",
                        "bloom-svg",
                        "bloom-gif",
                        "bloom-table",
                        "bloom-link-grid",
                        "game-drawer-tray",
                    ].some((name) => c.has(name)) || c.tag === "img",
            );
        // The data div keeps the parts of a custom cover under other class and attribute names.
        const isStored =
            inDataDiv.has(el) &&
            el.children.some(
                (c) =>
                    c.has("tg-inactive") ||
                    c.has("edit-inactive") ||
                    c.attrs["data-book-inactive"] !== undefined ||
                    c.attrs["data-derived-inactive"] !== undefined,
            );
        // On a cover that is laid out freely, Bloom puts such things as the language name, the topic
        // and the sponsor's logo straight into an element.
        const isCoverField =
            el.closest((e) => e.has("bloom-customLayout")) !== undefined &&
            el.children.some(
                (c) =>
                    c.attrs["data-book"] !== undefined ||
                    c.attrs["data-derived"] !== undefined,
            );
        if (!hasContent && !isStored && !isCoverField)
            add(
                "canvas/element-content",
                `This .bloom-canvas-element has no content that Bloom knows${el.children.length > 0 ? ` (it has ${el.children.map(describe).join(", ")})` : ""}.`,
                el,
            );
        for (const container of containers) {
            const images = container.children.filter((c) => c.tag === "img");
            // A drawing of Bloom's own, such as a game's button, has an svg in place of a picture.
            if (images.length !== 1 && !container.has("bloom-svg"))
                add(
                    "canvas/one-image-per-container",
                    `This .bloom-imageContainer has ${images.length} <img> children and must have one.${images.length === 0 ? ' For an empty one, use <img src="placeHolder.png"/>.' : ""}`,
                    container,
                );
            for (const img of images) checkCrop(img, el, add);
        }
        checkRememberedPlace(el, add);
    }
    for (const canvas of withClass("bloom-canvas"))
        if (canvas.attrs["data-initialrect"] !== undefined)
            for (const name of ["data-initialrect", "data-finalrect"]) {
                const numbers = (canvas.attrs[name] ?? "")
                    .trim()
                    .split(/\s+/)
                    .map(Number);
                const [left, top, width, height] = numbers;
                const isGood =
                    numbers.length === 4 &&
                    Math.min(left, top) >= -0.01 &&
                    Math.min(width, height) > 0 &&
                    Math.max(left + width, top + height) <= 1.01 &&
                    // Bloom rounds to whole pixels.
                    Math.abs(width - height) < 0.03;
                if (!isGood)
                    add(
                        "canvas/motion-rectangle",
                        `${name} is "${canvas.attrs[name] ?? ""}".`,
                        canvas,
                    );
            }
    if (maintenanceLevel >= 7)
        // Bloom puts a copy of a thing to drag into its target.
        for (const container of withClass("bloom-imageContainer"))
            if (
                !container.parent.has("bloom-canvas-element") &&
                !container.closest(
                    (e) => e.attrs["data-target-of"] !== undefined,
                )
            )
                add(
                    "canvas/container-in-element",
                    `This .bloom-imageContainer is inside ${describe(container.parent)} and must be in a .bloom-canvas-element.`,
                    container,
                );
};

const pixels = (text, name) => {
    const found = text?.match(
        new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*(-?[\\d.]+)px`),
    );
    return found && Number(found[1]);
};

/** Bloom puts a bubble back to the place that its text in the book's language remembers. */
const checkRememberedPlace = (el, add) => {
    const box = [...el.descendants()].find(
        (e) => e.has("bloom-content1") && e.attrs["data-bubble-alternate"],
    );
    const remembered =
        box?.attrs["data-bubble-alternate"].match(/`style`:`([^`]*)`/)?.[1];
    if (!remembered) return;
    const differs = ["left", "top"].some((side) => {
        const [now, then] = [el.attrs.style, remembered].map((s) =>
            pixels(s, side),
        );
        return (
            now !== undefined && then !== undefined && Math.abs(now - then) > 2
        );
    });
    if (differs)
        add(
            "canvas/remembered-place",
            `It is at "${el.attrs.style}", and its text remembers "${remembered}".`,
            el,
        );
};

/** A cropped picture is larger than its frame, and covers it. */
const checkCrop = (img, frame, add) => {
    const style = img.attrs.style ?? "";
    const width = pixels(style, "width");
    const frameWidth = pixels(frame.attrs.style ?? "", "width");
    // What is turned on its side covers its frame in another way.
    if (!width || !frameWidth || /rotate\(-?(90|270)deg/.test(style)) return;
    const left = pixels(style, "left") ?? 0;
    const top = pixels(style, "top") ?? 0;
    if (left > 2 || top > 2 || left + width < frameWidth - 2)
        add(
            "canvas/crop-covers-frame",
            `The picture is ${width}px wide and starts at ${left}px, ${top}px, and its frame is ${frameWidth}px wide.`,
            img,
        );
};

/** A game can look right and be impossible to win. See dragActivityRuntime.ts and SimpleDomChoice.ts in bloom-player. */
const checkGame = (page, add) => {
    const parts = [...page.descendants()];
    checkDrawers(parts, add);
    checkForTranslators(page, parts, add);
    const activity = page.attrs["data-activity"];
    const hasContent = (el) =>
        el.text().trim() !== "" ||
        [...el.descendants()].some(
            (e) =>
                e.tag === "img" &&
                e.attrs.src &&
                !/placeHolder/i.test(e.attrs.src),
        );

    const ids = parts.map((e) => e.attrs["data-draggable-id"]).filter(Boolean);
    const targets = parts.filter(
        (e) => e.attrs["data-target-of"] !== undefined,
    );
    const say = (text, el = page) => add("game/targets", text, el);
    const scripted = !!page.attrs["data-game-script"];
    if (
        activity === "drag-image-to-target" &&
        !scripted &&
        !targets.length &&
        parts.some(
            (el) =>
                el.attrs["data-draggable-id"] &&
                !("data-drop-anywhere" in el.attrs),
        )
    )
        say("Nothing on this page is a target, so any answer counts as right.");
    if (page.has("draggables-need-shuffling"))
        say(
            "The page has the class draggables-need-shuffling, so Bloom will join things and targets at random.",
        );
    for (const target of targets) {
        checkTargetMarks(target, add);
        const id = target.attrs["data-target-of"];
        if (!ids.includes(id))
            say(
                `The target of "${id}" belongs to nothing on the page.`,
                target,
            );
    }
    // Matching pieces cannot occupy two targets at once. A script may judge the pieces itself.
    const requiredById = new Map();
    for (const target of targets) {
        const id = target.attrs["data-target-of"];
        const count = target.attrs["data-target-count"];
        const holds = target.attrs["data-target-holds"];
        const needed = holds === undefined ? 1 : Number(count ?? 0);
        if (!Number.isInteger(needed) || needed <= 0) continue;
        requiredById.set(id, (requiredById.get(id) ?? 0) + needed);
        const accepts = target.attrs["data-target-accepts"];
        if (
            !scripted &&
            accepts?.trim() &&
            !accepts.trim().split(/\s+/).includes(id)
        )
            say(
                `The target excludes the "${id}" pieces needed for a right answer.`,
                target,
            );
    }
    for (const [id, needed] of requiredById) {
        const available = ids.filter((piece) => piece === id).length;
        if (!scripted && available > 0 && available < needed)
            say(
                `The targets need ${needed} "${id}" pieces but only ${available} are available.`,
            );
    }

    const answer = (text) => add("game/right-answer", text, page);
    if (activity === "multiple-choice" && !scripted) {
        const mode = page.attrs["data-choice-mode"] ?? "single";
        const choices = parts.filter((el) => el.has("game-choice"));
        const right = choices.filter((el) => el.has("game-choice-correct"));
        if (!["single", "multiple"].includes(mode))
            answer(`Unknown choice mode "${mode}".`);
        if (!right.length || (mode === "single" && right.length !== 1))
            answer(
                `In ${mode} mode, ${right.length} choices are marked right.`,
            );
        if (
            parts.some(
                (el) => el.has("game-choice-correct") && !el.has("game-choice"),
            )
        )
            answer("An element marked right is missing the game-choice class.");
    } else if (activity === "simple-dom-choice") {
        const right = parts.filter(
            (e) =>
                (e.attrs["data-activityrole"] ??
                    e.attrs["data-activityRole"]) === "correct-answer",
        );
        if (right.length !== 1)
            answer(`${right.length} of the choices are marked as right.`);
        else if (!hasContent(right[0])) answer("The right choice is empty.");
    } else if (activity === "simple-checkbox-quiz") {
        const choices = parts.filter((e) =>
            e.has("checkbox-and-textbox-choice"),
        );
        if (!choices.some((e) => e.has("correct-answer") && hasContent(e)))
            answer("No answer with words in it is marked as right.");
    } else if (activity === "drag-sort-sentence") {
        const sentences = parts
            .filter((e) => e.has("drag-item-order-sentence"))
            .flatMap((e) =>
                [...e.descendants()].filter((x) => x.has("bloom-editable")),
            );
        if (!sentences.some((e) => /\S\s+\S/.test(e.text().trim())))
            answer(
                "There is no sentence of two words or more to put in order.",
            );
    }

    for (const container of parts.filter((e) =>
        e.has("bloom-widgetContainer"),
    )) {
        const isEmpty = !container.children.some((e) => e.tag === "iframe");
        if (
            isEmpty !== container.has("bloom-noWidgetSelected") ||
            (!isEmpty && activity !== "iframe")
        )
            add(
                "game/widget",
                `It has ${isEmpty ? "no" : "an"} <iframe>, the class "${container.attrs.class}", and the page has data-activity "${activity ?? ""}".`,
                container,
            );
    }
};

const checkAudioMarkup = ({ everything, inDataDiv, pageOf, add }) => {
    const byId = new Map();
    for (const el of everything) {
        if (inDataDiv.has(el)) continue;
        const times = el.attrs["data-audiorecordingendtimes"];
        if (times?.trim()) {
            const timeCount = times.trim().split(/\s+/).length;
            const spanCount = [...el.descendants()].filter((e) =>
                e.has("bloom-highlightSegment"),
            ).length;
            if (timeCount !== spanCount)
                add(
                    "audio/timings-match",
                    `This box has ${timeCount} end time(s) and ${spanCount} bloom-highlightSegment span(s).`,
                    el,
                );
        }
        if (!el.has("audio-sentence")) continue;
        const id = el.attrs.id;
        if (!id) {
            add("audio/has-id", "This audio-sentence has no id.", el);
            continue;
        }
        const page = pageOf(el);
        // Bloom shows one book-wide text (such as the title) in several places with one recording.
        const isShared = el.closest(
            (e) =>
                e.attrs["data-book"] !== undefined ||
                e.attrs["data-collection"] !== undefined ||
                e.has("bloom-customLayout"),
        );
        if (page && !page.isMatter && !isShared) {
            if (byId.has(id))
                add(
                    "audio/unique-id",
                    `The recording id "${id}" is already on line ${byId.get(id).line}.`,
                    el,
                );
            else byId.set(id, el);
        }
        const md5 = el.attrs.recordingmd5;
        if (
            el.tag === "span" &&
            /^[0-9a-f]{32}$/.test(md5 ?? "") &&
            !textChecksums(el.text()).includes(md5)
        )
            add(
                "audio/text-changed",
                `The text "${el.text().trim().slice(0, 40)}" is not the text that was recorded.`,
                el,
            );
    }
};

/**
 * The checksums that Bloom may have in recordingmd5 for this text. It takes the md5 of the text as
 * the browser shows it, without the | marks that divide it for recording. Versions have differed
 * in what they did with spaces, so there is more than one.
 */
export const textChecksums = (text) => {
    const words = text.replace(/\|/g, "");
    const singleSpaced = words.replace(/[ \t\r\n]+/g, " ");
    return [words, singleSpaced, singleSpaced.trim()].map((t) =>
        createHash("md5").update(t).digest("hex"),
    );
};
