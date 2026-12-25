// Every rule the validator checks: its id, its severity, what it requires, and why. The checks in
// check-book.mjs take the severity from here, and write-rule-docs.mjs writes format/validation.md
// from here, so this file is the only place to change either.
//
// How the severity is chosen:
//   error    Bloom refuses the book, silently puts an older copy of it back, throws content away, or
//            shows the page broken. Real books that Bloom wrote never have one (see README.md for
//            the books this was tried on), so an error after an edit was made by the edit.
//   warning  Bloom opens the book and may even repair it, but something is probably not as intended.
//            Books in use have some of these, so compare with the count before the edit.
//   info     A fact worth knowing, and not a fault.

export const RULES = [
    // --- The HTML file ---------------------------------------------------------------------
    {
        id: "structure/html-file",
        severity: "error",
        page: "book-folder.md",
        rule: "The book folder has one HTML file that Bloom can recognize as the book: `<folder name>.htm` or `.html`, or else the only HTML file there.",
        why: "Bloom finds no book in a folder where it cannot tell which file is the book.",
    },
    {
        id: "structure/html-and-body",
        severity: "error",
        page: "html-structure.md",
        rule: "The file is one `<html>` element with a `<body>`.",
        why: "Bloom cannot load the file without them.",
    },
    {
        id: "structure/tags-balanced",
        severity: "error",
        page: "html-structure.md",
        rule: "Every start tag has its end tag, and every end tag closes something.",
        why: "One missing or extra `</div>` moves everything after it into the wrong element, often the next pages into this one.",
    },
    {
        id: "structure/self-closed",
        severity: "warning",
        page: "html-structure.md",
        rule: "No element that can have content is written as `<div ... />`; write `<div ...></div>`. (`<img/>` and `<br/>` are fine, and so is anything inside an `<svg>`.)",
        why: "Bloom reads `<div/>` as an empty element, but a browser reads it as a start tag and puts what follows inside it.",
    },
    {
        id: "structure/block-in-paragraph",
        severity: "warning",
        page: "translation-groups.md",
        rule: "A `<p>` contains no `<div>`, `<p>`, list, table or heading.",
        why: "A browser ends the paragraph where the inner block starts, so the text comes out split.",
    },
    {
        id: "structure/encoding",
        severity: "warning",
        page: "html-structure.md",
        rule: "The file is UTF-8 text with no replacement characters (U+FFFD).",
        why: "A replacement character marks a letter that was lost when the file was read or written in the wrong encoding.",
    },
    {
        id: "structure/has-pages",
        severity: "error",
        page: "html-structure.md",
        rule: "The book has at least one `.bloom-page`.",
        why: "Bloom's own check fails, and Bloom puts back its backup copy of the book or refuses to open it.",
    },
    {
        id: "structure/pages-at-body-level",
        severity: "error",
        page: "html-structure.md",
        rule: "Every `.bloom-page` is a direct child of `<body>`.",
        why: "Bloom's own check fails, and Bloom puts back its backup copy of the book or refuses to open it. The cause is nearly always a missing or extra `</div>` on the page before.",
    },
    {
        id: "structure/stray-body-content",
        severity: "warning",
        page: "html-structure.md",
        rule: "`<body>` contains only the data div and pages.",
        why: "Content outside a page belongs to no page. An extra `</div>` that closes a page early leaves the rest of that page here.",
    },
    {
        id: "structure/unique-ids",
        severity: "error",
        page: "html-structure.md",
        rule: "No two `<p>`, `<img>` or `<textarea>` elements in the book have the same `id`, and at most one has an empty one.",
        why: "Bloom's own check fails: Bloom puts back its backup copy when it loads the book, or stops with an error when it saves. The usual cause is a page that was copied with its ids.",
    },
    {
        id: "structure/one-data-div",
        severity: "warning",
        page: "data-div.md",
        rule: "There is exactly one `#bloomDataDiv`, a direct child of `<body>`.",
        why: "It holds the title, the languages, the credits and the cover picture. Bloom makes an empty one when it is missing, and those are lost.",
    },
    {
        id: "structure/format-version",
        severity: "warning",
        page: "html-structure.md",
        rule: 'The head has `<meta name="BloomFormatVersion">`.',
        why: "Bloom uses it to tell whether it is new enough to open the book. Bloom writes it when it saves.",
    },

    // --- Pages -----------------------------------------------------------------------------
    {
        id: "page/has-id",
        severity: "warning",
        page: "pages.md",
        rule: "Every page has an `id`.",
        why: "Bloom gives a page without one a new id when it loads the book.",
    },
    {
        id: "page/unique-id",
        severity: "error",
        page: "pages.md",
        rule: "No two pages have the same `id`.",
        why: "Bloom finds a page by its id, so an edit to one of the two would be saved over the other.",
    },
    {
        id: "page/valid-id",
        severity: "error",
        page: "pages.md",
        rule: "A page `id` has no spaces, quotes, `=`, `<` or `>`. Use a new GUID.",
        why: "Bloom searches the file's text for the id when it saves one page.",
    },
    {
        id: "page/has-size-class",
        severity: "warning",
        page: "pages.md",
        rule: "Every page has one class for its size and orientation, from Bloom's list (such as `A5Portrait`).",
        why: "Bloom changes a book whose size it does not know to `A5Portrait`.",
    },
    {
        id: "page/same-size",
        severity: "warning",
        page: "pages.md",
        rule: "All the pages of a book have the same size class.",
        why: "Bloom takes the size from one page and gives it to all of them.",
    },
    {
        id: "page/has-margin-box",
        severity: "error",
        page: "pages.md",
        rule: "Every page contains a `.marginBox`.",
        why: "Bloom takes the page to be damaged and replaces it with a page that says its contents were lost.",
    },
    {
        id: "page/margin-box-not-empty",
        severity: "error",
        page: "pages.md",
        rule: "The `.marginBox` of a page has at least one element in it, and no `.pageLabel`. (A page with `bloom-customLayout` may be empty.)",
        why: "Bloom takes the page to be damaged and replaces it with a page that says its contents were lost. To leave a page blank, keep an empty `.split-pane-component-inner` in the margin box.",
    },
    {
        id: "page/expected-children",
        severity: "warning",
        page: "pages.md",
        rule: "A page's direct children are its label, its description and its margin box (and, on some covers, a color layer or a text group).",
        why: "Content outside the margin box is not laid out with the page.",
    },
    {
        id: "page/content-numbered",
        severity: "warning",
        page: "pages.md",
        rule: "A content page has the class `numberedPage`, or already has the `side-left` or `side-right` that Bloom gives it.",
        why: "A new page without `numberedPage` gets no page number and is left out of the count.",
    },
    {
        id: "page/blank",
        severity: "info",
        page: "pages.md",
        rule: "Notes a content page with no text in any language, no picture, no video and no activity.",
        why: "Some books have one on purpose. After an edit, make sure that it was already blank.",
    },

    // --- The data div ----------------------------------------------------------------------
    {
        id: "data-div/keyed",
        severity: "warning",
        page: "data-div.md",
        rule: "Each child of `#bloomDataDiv` has `data-book`, `data-derived`, `data-collection`, `data-library` or `data-xmatter-page`.",
        why: "Bloom does not read a value that has no key.",
    },
    {
        id: "data-div/lang",
        severity: "warning",
        page: "data-div.md",
        rule: 'Each `data-book` or `data-derived` value has a `lang`; `lang="*"` marks one that has no language.',
        why: "Bloom looks a value up by its key and its language together.",
    },

    // --- Text ------------------------------------------------------------------------------
    {
        id: "text/editable-has-lang",
        severity: "error",
        page: "translation-groups.md",
        rule: "Every `.bloom-editable` on a page has a `lang` that is not empty.",
        why: "Bloom never shows a text box that has no language.",
    },
    {
        id: "text/editable-in-group",
        severity: "warning",
        page: "translation-groups.md",
        rule: 'On a content page, every `.bloom-editable` is a direct child of a `.bloom-translationGroup`. (Activity pages, and `lang="*"` boxes, may be otherwise.)',
        why: "Outside a group Bloom does not add the other languages or work out which language to show.",
    },
    {
        id: "text/editable-is-div",
        severity: "error",
        page: "translation-groups.md",
        rule: "A `.bloom-editable` is a `<div>`.",
        why: "Bloom looks for text boxes with `div.bloom-editable`, and finds no other.",
    },
    {
        id: "text/group-not-nested",
        severity: "error",
        page: "translation-groups.md",
        rule: "No `.bloom-translationGroup` is inside another.",
        why: "Bloom would add each language to both of them.",
    },
    {
        id: "text/group-has-editable",
        severity: "warning",
        page: "translation-groups.md",
        rule: 'A `.bloom-translationGroup` has at least one `.bloom-editable` child (`lang="z"` counts).',
        why: "The group shows nothing until Bloom has opened the page and added the boxes.",
    },
    {
        id: "text/one-editable-per-language",
        severity: "warning",
        page: "translation-groups.md",
        rule: "A group has only one `.bloom-editable` for each `lang`.",
        why: "Bloom joins the text of the two into one box.",
    },
    {
        id: "text/language-not-shown",
        severity: "warning",
        page: "translation-groups.md",
        rule: "A content page with words shows some of them: at least one is in a language that its group shows. In a game, that holds for each group but the instruction at the top.",
        why: "Readers get a page with no words. It happens when a page is added in another language than the book's, and no `data-default-languages` says to show it.",
    },

    // --- Styles ----------------------------------------------------------------------------
    {
        id: "style/no-inline-div-styling",
        severity: "warning",
        page: "styling-rule.md",
        rule: "A text box, translation group, pane, margin box or page has only position and size in its `style` attribute (plus margin, padding, overflow, opacity, text direction and `--` variables). Two exceptions, which Bloom writes itself: `font-size` on a translation group, and `color` on text over a picture. Activity pages and the data div are exempt.",
        why: "Fonts, colors and alignment belong to a named style. The user cannot change them in Bloom's Format dialog when they are on the element.",
    },
    {
        id: "style/no-inline-text-formatting",
        severity: "info",
        page: "styling-rule.md",
        rule: "Notes a `<p>` or `<span>` in a text box with a font, color or size in its `style` attribute.",
        why: "Bloom writes a color this way when a user colors some words. Do not add one yourself for a whole text.",
    },
    {
        id: "style/named-style-defined",
        severity: "info",
        page: "styles.md",
        rule: "Notes a `…-style` class that is not one of Bloom's own and has no rule in `userModifiedStyles` or a custom stylesheet of the book.",
        why: "It may come from a template's stylesheet, or be a spelling mistake.",
    },
    {
        id: "style/unique-user-modified-selectors",
        severity: "warning",
        page: "styles.md",
        rule: "No two rules in `userModifiedStyles` have the same selector.",
        why: "Bloom's Format dialog changes the first one, and the later one overrides it, so the dialog seems to do nothing.",
    },

    // --- Origami ---------------------------------------------------------------------------
    {
        id: "layout/split-pane-direction",
        severity: "error",
        page: "origami.md",
        rule: "A `.split-pane` has exactly one of `horizontal-percent` and `vertical-percent`.",
        why: "Without it neither pane has a place on the page.",
    },
    {
        id: "layout/two-panes",
        severity: "error",
        page: "origami.md",
        rule: "A `.split-pane` has exactly two `.split-pane-component` children. To remove one pane, replace the whole `.split-pane` with what the other pane holds.",
        why: "A split with one pane leaves the space of the missing one empty, and Bloom cannot drag its divider.",
    },
    {
        id: "layout/one-divider",
        severity: "error",
        page: "origami.md",
        rule: "A `.split-pane` has exactly one `.split-pane-divider`, between its two panes.",
        why: "The user drags the divider to resize the panes. With no second pane there is nothing for it to divide.",
    },
    {
        id: "layout/pane-positions",
        severity: "error",
        page: "origami.md",
        rule: "The first pane is `position-top` (or `position-left`), and the second is `position-bottom` (or `position-right`), to match the direction of the split. The divider's class matches too.",
        why: "Bloom's stylesheet places the first child at the top or left whatever its class says, and sizes it with the property that belongs there.",
    },
    {
        id: "layout/pane-sizes-pair",
        severity: "error",
        page: "origami.md",
        rule: "In a top and bottom split, the top pane's `bottom`, the divider's `bottom` and the bottom pane's `height` are the same percentage. In a left and right split, the same holds for `right`, `right` and `width`. Or none of the three has a size.",
        why: "Different numbers make the panes overlap or leave a gap between them.",
    },
    {
        id: "layout/pane-content",
        severity: "error",
        page: "origami.md",
        rule: "A `.split-pane-component` directly contains one `.split-pane-component-inner` or one nested `.split-pane`, and nothing else.",
        why: "Bloom finds a pane's content through these.",
    },
    {
        id: "layout/pane-in-split",
        severity: "error",
        page: "origami.md",
        rule: "A `.split-pane-component` is a direct child of a `.split-pane`. (Only the margin box may have the class elsewhere.) A `.split-pane-component-inner` is in a pane or in the margin box.",
        why: "A pane left without its split has no size.",
    },
    {
        id: "layout/split-children",
        severity: "warning",
        page: "origami.md",
        rule: "A `.split-pane` has only panes, a divider and at most one `.split-pane-resize-shim` as children.",
        why: "Anything else lies on top of the panes.",
    },
    {
        id: "layout/margin-box-position",
        severity: "warning",
        page: "origami.md",
        rule: "A `.marginBox` has no `top`, `bottom`, `left`, `right`, `width` or `height` in its `style`, and no `position-` class.",
        why: "They are left over from a pane that took the margin box's place, and they squeeze the page. Older versions of Bloom left some.",
    },
    {
        id: "layout/empty-pane",
        severity: "info",
        page: "origami.md",
        rule: "Notes a pane of a split that holds nothing, or only text boxes with no text in any language, or only the placeholder picture.",
        why: "Books made when a pane was the only way to put space between things have many. The message says what the pane holds and how much of its split it takes.",
    },

    // --- Pictures and canvases -------------------------------------------------------------
    {
        id: "canvas/in-page",
        severity: "error",
        page: "canvas.md",
        rule: "A `.bloom-canvas` is in a page (or in the data div, which stores custom covers).",
        why: "Outside a page it is never shown.",
    },
    {
        id: "canvas/has-content",
        severity: "error",
        page: "canvas.md",
        rule: "A `.bloom-canvas` directly contains at least one `.bloom-canvas-element` (or an `<img>`, as in older books, if it does not have the class `bloom-has-canvas-element`).",
        why: "A canvas with nothing in it leaves an area that the user cannot put a picture in.",
    },
    {
        id: "canvas/element-in-canvas",
        severity: "error",
        page: "canvas.md",
        rule: "A `.bloom-canvas-element` is a direct child of a `.bloom-canvas`.",
        why: "Its position is measured from the canvas.",
    },
    {
        id: "canvas/element-content",
        severity: "error",
        page: "canvas.md",
        rule: "A `.bloom-canvas-element` directly contains a picture, text, video, sound, activity or rectangle.",
        why: "An element with nothing in it shows as an empty box that the user cannot fill.",
    },
    {
        id: "canvas/one-image-per-container",
        severity: "error",
        page: "canvas.md",
        rule: "A `.bloom-imageContainer` in a canvas element has exactly one direct `<img>`.",
        why: "Bloom changes, crops and describes the one picture it finds there.",
    },
    {
        id: "canvas/container-in-element",
        severity: "warning",
        page: "canvas.md",
        rule: "In a book that Bloom 6.2 or later has saved, a `.bloom-imageContainer` is a direct child of a `.bloom-canvas-element`.",
        why: "Bloom 6.2 changed the structure. It converts older books when it opens them, but does not look for the old form in a book that it has already converted.",
    },
    {
        id: "canvas/crop-covers-frame",
        severity: "warning",
        page: "canvas.md",
        rule: "A cropped picture (an `<img>` with a `width` in its `style`) covers the whole width of its `.bloom-canvas-element`: `left` and `top` are 0 or less.",
        why: "A strip beside the picture stays empty, and it shows only on the page. `cropEdits` in `tools/lib/pictures.mjs` works the numbers out.",
    },
    {
        id: "canvas/remembered-place",
        severity: "warning",
        page: "canvas.md",
        rule: "A `.bloom-canvas-element` with text is where the `data-bubble-alternate` of its text in the book's first language says.",
        why: "Bloom puts it back to that place. To move it, take off every `data-bubble-alternate` in it.",
    },
    {
        id: "canvas/motion-rectangle",
        severity: "warning",
        page: "canvas.md",
        rule: "`data-initialrect` and `data-finalrect` each have four numbers from 0 to 1: left, top, width and height, with the width equal to the height.",
        why: "They are shares of the canvas. Bloom Player stretches the picture when the two last numbers differ.",
    },

    // --- Games -----------------------------------------------------------------------------
    {
        id: "game/targets",
        severity: "warning",
        page: "games.md",
        rule: "In a game with things to drag, each `data-target-of` names one `data-draggable-id` of the page, each thing has at most one target, and the page does not have the class `draggables-need-shuffling`.",
        why: "A target that belongs to nothing counts for nothing, so a wrong answer passes for right. With that class, Bloom joins them again at random.",
    },
    {
        id: "game/right-answer",
        severity: "warning",
        page: "games.md",
        rule: "A page of choices has one right answer that is not empty, a quiz has at least one, and a sentence to put in order has two words or more.",
        why: "Otherwise nobody can answer it right, and the page looks as it should.",
    },
    {
        id: "game/sound-missing",
        severity: "warning",
        page: "games.md",
        rule: "Every file that `data-correct-sound`, `data-wrong-sound` and `data-sound` name is in `audio/`. (`none` means no sound.)",
        why: "The reader hears nothing.",
    },
    {
        id: "game/widget",
        severity: "warning",
        page: "games.md",
        rule: 'A `.bloom-widgetContainer` has an `<iframe>` with a file of the book, and its page has `data-activity="iframe"`. An empty one has the class `bloom-noWidgetSelected`.',
        why: "Bloom Player shows an empty page, or turns the page when the reader uses the widget.",
    },

    // --- Files that the book refers to -----------------------------------------------------
    {
        id: "image/file-missing",
        severity: "error",
        page: "book-folder.md",
        rule: "Every picture that a content page or the cover uses is in the book folder.",
        why: "The page shows a broken picture. The `src` is URL-encoded, so a space in the file name is `%20` there.",
    },
    {
        id: "video/file-missing",
        severity: "warning",
        page: "book-folder.md",
        rule: "Every video that a page uses is in the book folder (normally in `video/`).",
        why: "The page shows an empty video box.",
    },
    {
        id: "audio/file-missing",
        severity: "warning",
        page: "talking-books.md",
        rule: "In a book that has recordings, every `audio-sentence` of the story that shows has `audio/<its id>.mp3` or `.wav`.",
        why: "The reader hears nothing for that sentence. A sentence that nobody has recorded yet looks the same, so compare with the count before the edit.",
    },
    {
        id: "audio/unseen-file-missing",
        severity: "info",
        page: "talking-books.md",
        rule: "Notes the same for text that is not story text in view: hidden languages, picture descriptions, and the front and back pages.",
        why: "Often nobody meant to record these, and a book whose whole story is recorded can still have many.",
    },
    {
        id: "audio/has-id",
        severity: "warning",
        page: "talking-books.md",
        rule: "Every `audio-sentence` has an `id`.",
        why: "The id is the name of the recording's file. Bloom gives a sentence without one a new id, which has no recording.",
    },
    {
        id: "audio/unique-id",
        severity: "error",
        page: "talking-books.md",
        rule: "No two `audio-sentence` elements on content pages have the same `id`.",
        why: "Both would play the same recording. Bloom gives one of them a new id and tells the user that the book needs to be checked. Give a copied sentence a new id, and copy its audio file to match.",
    },
    {
        id: "audio/text-changed",
        severity: "info",
        page: "talking-books.md",
        rule: "Notes a recorded sentence whose text is not the text that was recorded (its `recordingmd5` does not match).",
        why: "The recording may need to be made again.",
    },
    {
        id: "audio/timings-match",
        severity: "warning",
        page: "talking-books.md",
        rule: "A text box with `data-audiorecordingendtimes` has as many times as it has `bloom-highlightSegment` spans.",
        why: "The highlight falls on the wrong sentence while the recording plays.",
    },
    {
        id: "audio/music-missing",
        severity: "warning",
        page: "talking-books.md",
        rule: "The background music that a page names in `data-backgroundaudio` is in `audio/`.",
        why: "The page plays no music.",
    },

    // --- Other files in the folder ---------------------------------------------------------
    {
        id: "meta/present",
        severity: "warning",
        page: "meta-json.md",
        rule: "The folder has a `meta.json` that is valid JSON.",
        why: "It holds the book's identity and its history on Bloom Library. Bloom makes a new one, with a new identity, when it is missing.",
    },
    {
        id: "meta/instance-id",
        severity: "warning",
        page: "meta-json.md",
        rule: "`meta.json` has a `bookInstanceId`.",
        why: "It is the book's identity.",
    },
    {
        id: "meta/id-matches-html",
        severity: "warning",
        page: "meta-json.md",
        rule: 'If the HTML still has `<meta name="bloomBookId">`, it equals the `bookInstanceId` in `meta.json`.',
        why: "They are the same identity. Only very old books have it in the HTML.",
    },
    {
        id: "appearance/parses",
        severity: "warning",
        page: "appearance.md",
        rule: "`appearance.json`, if there is one, is valid JSON.",
        why: "Bloom cannot read the book's theme and margins.",
    },
    {
        id: "collection/unique-instance-ids",
        severity: "warning",
        page: "collection-folder.md",
        rule: "No two books in a collection have the same `bookInstanceId`. (Checked when you validate a whole collection.)",
        why: "The usual cause is a book folder that was copied. Uploading one of them to Bloom Library would replace the other.",
    },
];

export const RULES_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));
