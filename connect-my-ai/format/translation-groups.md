# Text and languages

All the text that a reader sees is in a **translation group**: a container with one box for each language. Bloom
shows the boxes of the languages that the book is set to show, and hides the others.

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

- `.bloom-editable` is one language's text. It is always a `<div>`, a direct child of the group, with a `lang`
  that is not empty. Bloom never shows a box with no language.
- A group has only one box for each language. Bloom joins the text of two into one.
- One group never contains another.
- A `<label class="bubble">` in a group is a hint for the person who edits.

## Reading the text of a book

- Take the boxes on pages, not those in the data div, or you will count the title twice.
- Choose the language by `lang`. **Hidden languages are there too.** The book's main language is the value of
  `contentLanguage1` in the [data div](data-div.md).
- Leave out `lang="z"`. It is the pattern that Bloom copies to add a language, and `lang="*"` marks text that has no
  language, such as a number.
- Text on the front and back matter is mostly names, credits and Bloom's own words. For a word list, take content
  pages and the title.
- A group with the class `bloom-imageDescription` describes a picture for people who cannot see it. It is text of
  the book, but it is not printed.
- Words are not always whole: `<span>` elements for recordings can begin and end anywhere, and a word may have a
  soft hyphen or a joiner (such as U+200D) that belongs to the script. Join the text of the whole `<p>` first.

## Changing text

1. Change only the text of the right box, inside its `<p>` elements.
2. Keep `<strong>`, `<em>`, `<u>` and `<sup>` where they still fit.
3. If the box or a `<span>` in it has `audio-sentence`, the text is recorded. Keep the spans and ids, and see
   [talking-books.md](talking-books.md).
4. If the box has a `data-book` attribute, the same text is in the data div, and perhaps on other pages. **Change the
   data div**, because it wins. See [data-div.md](data-div.md).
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

## Classes that Bloom sets

Bloom takes off and puts back every class that starts with `bloom-content`, and `bloom-visibility-code-on`, each time it
updates the book. So do not try to show or hide a language with them. If a program must find what is visible in a saved
book, `bloom-visibility-code-on` says so.

## Style

A class that ends in `-style` says how the text looks. See [styles.md](styles.md), and [styling-rule.md](styling-rule.md) for
why there is no `style` attribute with a font here. A `min-height` in the `style` of a box is Bloom's own.

## See also

[data-div.md](data-div.md), [talking-books.md](talking-books.md), [pages.md](pages.md).

For maintainers: `TranslationGroupManager.cs` (`ShouldNormallyShowEditable`, `UpdateContentLanguageClassesOnElement`,
`FixDuplicateLanguageDivs`), and `src/BloomBrowserUI/bookEdit/js/translationGroupLanguages.ts`.
