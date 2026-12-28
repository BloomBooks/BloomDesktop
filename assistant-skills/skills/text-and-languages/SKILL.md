---
name: text-and-languages
description: "Change, add, translate or read the words of a Bloom book, choose which languages a page shows, or set a border, hint, picture or reading order of a text box. Use for a typing error, a translation, a second language, text that does not show. Not for how text looks (fonts-and-styles) or its sound (recordings)."
---

# Text and languages

All the text that a reader sees is in a **translation group**: a container with one box for each language. Bloom shows
the boxes of the languages that the book is set to show, and hides the others.

```html
<div class="bloom-translationGroup normal-style" data-default-languages="auto">
  <div class="bloom-editable normal-style bloom-content1 bloom-contentCL1 bloom-visibility-code-on"
       lang="tpi" contenteditable="true">
    <p>Dok i ran.</p>
  </div>
  <div class="bloom-editable normal-style bloom-contentNational1" lang="en" contenteditable="true">
    <p>The dog runs.</p>
  </div>
  <div class="bloom-editable normal-style" lang="z" contenteditable="true"><p></p></div>
</div>
```

- `.bloom-editable` is one language's text. It is always a `<div>`, a direct child of the group, with a `lang` that is
  not empty. Bloom never shows a box with no language.
- A group has only one box for each language. Bloom joins the text of two into one.
- One group never contains another.
- A `<label class="bubble">` in a group is a hint for the person who edits.

## Reading the text of a book

- Take the boxes on pages, not those in the data div, or you will count the title twice.
- Choose the language by `lang`. **Hidden languages are there too.** The book's main language is the value of
  `contentLanguage1` in the [data div](../../format/data-div.md).
- `tools/text/extract-text.mjs` and `word-list.mjs` follow these rules. Use them, or `readBooks` in
  `tools/lib/books.mjs`, before you write your own.
- Leave out `lang="z"`. It is the pattern that Bloom copies to add a language, and `lang="*"` marks text that has no
  language, such as a number.
- Text on the front and back matter is mostly names, credits and Bloom's own words. For a word list, take content pages
  and the title.
- A group with the class `bloom-imageDescription` describes a picture for people who cannot see it. It is text of the
  book, but it is not printed. In one collection these were a third of all the words, so say whether you counted them.
- Text that is part of a picture, or of a scanned page, is in no box.
- Words are not always whole: `<span>` elements for recordings can begin and end anywhere, and a word may have a soft
  hyphen or a joiner (such as U+200D) that belongs to the script. Join the text of the whole `<p>` first.

## What a book says, when you do not know its language

Look in this order, and tell the person how sure you are of the story and from what:

1. The same text in another language, hidden in the book: `survey.mjs "<book>" --pages` shows it all.
2. `summary` and `originalTitle` in `meta.json`, and the picture descriptions.
3. The pictures, every one of them.
4. Other books of the collection that have both languages, which serve as a small dictionary.
5. The person: "From the pictures I think that the hyena is tricked over a melon. Is that right?"

If you write something about the story, such as questions, base each on a page, and give the person the page numbers and
the answers that you expect. A wrong question in a printed school book costs far more than asking.

If you translate, text that you add has no recording, and somebody who speaks the language must read it before it is
shared.

## Changing text

1. Change only the text of the right box, inside its `<p>` elements.
2. Keep `<strong>`, `<em>`, `<u>` and `<sup>` where they still fit.
3. If the box or a `<span>` in it has `audio-sentence`, the text is recorded. Keep the spans and ids, and see "Changing
   recorded text" in the skill [recordings](../recordings/SKILL.md).
4. If the box has a `data-book` attribute, the same text is in the data div, and perhaps on other pages. **Change the
   data div**, because it wins. See [data-div.md](../../format/data-div.md).
5. Write `&`, `<` and `>` as `&amp;`, `&lt;` and `&gt;`.

To add a language, add a box beside the others in the same group: copy one, change its `lang` and text, and leave out
the classes that start with `bloom-content` and `bloom-visibility`, which Bloom sets.

## What may be in a box

`<p>` for each paragraph; in it plain text, `<strong>`, `<em>`, `<u>`, `<sup>`, `<br/>`, `<a>` and `<span>`. Never put a
`<div>` or another `<p>` in a `<p>`. A `<span class="bloom-linebreak"></span>` is a line break that the user made with
Shift+Enter; it stays empty.

Headings and `<ul>`/`<li>` lists survive in Bloom, but its toolbar cannot make or remove them, and Bloom's CSS sets all
padding to zero, so bullets fall outside the box unless a rule in `userModifiedStyles` gives the list some
`padding-left`. Paragraphs that start with "•" or a number are simpler.

## Which languages show: `data-default-languages`

| Value | Shows |
| --- | --- |
| `auto`, or none | the languages that the user has turned on for this book: one, two or three. Ordinary text has this |
| `V` or `L1` | the book's first language |
| `L2`, `L3` | the second or third language that is turned on for this book |
| `N1`, `N2` | the **collection's** second or third language, whether or not the book shows it on its pages. Covers and credits use these |
| `CL1` | the collection's first language, even if the book does not show it (newer versions of Bloom) |
| `*` | text with `lang="*"` |
| a code, such as `en` | that language |

Values can be joined: `V,N1`. A cover may have a longer form, such as `[CoverCreditsLanguage] DEFAULT:V`. Do not change
this attribute to work around something; it says what the field is for.

The languages turned on for the book are `contentLanguage1`, `2` and `3` in the data div. The user sets them with the
language menu in the Edit tab.

## What can be set on one box

Each of these goes on the `.bloom-translationGroup`, in any book:

- **A border**: the class `bloom-borderstyle-black`, `-black-round`, `-gray` or `-gray-round`. `bloom-top-border-off` (also
  `left`, `right`, `bottom`) takes one side away. **A gray background**: `bloom-background-gray`.
- **A hint for the person who fills in the page**: `<label class="bubble" lang="en">Write one sentence.</label>` as the first
  child, one for each language. Bloom shows it beside the box, or under the "i" tab when the original text shows there. It
  is never printed or published.
- **The order in which the boxes of a page are read aloud**: `tabindex="1"`, `"2"` and so on. Number all the boxes of the page.

**A picture inside the text**, with the words flowing around it (Bloom 6.6; not on front and back pages, nor in text on a
canvas), goes at the start of **every** language box of the group, also `lang="z"`, with the same id in each:

```html
<div class="bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval" contenteditable="false"
     data-bloom-inline-image-id="iNEW-GUID" style="--inline-image-width: 40%; --inline-image-aspect-ratio: 580 / 420;">
  <img src="dog.png" alt=""></img>
</div>
```

The last two numbers are the size of the picture. `bloom-inlineImageLeft`, `Middle` and `Bottom` are the other places. With
`Bottom` it goes at the end of the box.

## Classes that Bloom sets

Bloom takes off and puts back every class that starts with `bloom-content`, and `bloom-visibility-code-on`, each time it
updates the book. So do not try to show or hide a language with them. If a program must find what is visible in a saved
book, `bloom-visibility-code-on` says so.

## Style

A class that ends in `-style` says how the text looks. See
[styling-rule.md](../../format/styling-rule.md) for why there is no `style` attribute with a font here. A `min-height` in the `style`
of a box is Bloom's own.
