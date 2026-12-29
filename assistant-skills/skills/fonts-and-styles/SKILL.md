---
name: fonts-and-styles
description: "Change how text looks in a Bloom book: bigger or smaller words, font, bold, alignment, line spacing, color of words, a new style, or a size that will not change. Not for colors of pages and covers (book-theme-and-colors), nor for text that is cut off (make-text-fit)."
---

# Styles: fonts, sizes, alignment

Text looks the way its **named style** says. A style is a class whose name ends in `-style`, on the text box (and often
on its translation group too; put it on every box, since Bloom may take it off the group): `normal-style`,
`Title-On-Cover-style`, or one that the user made, such as `Verse-style`. Never put a font or a size on the element
itself: see [styling-rule.md](../../format/styling-rule.md).

## Where a style is defined

Bloom's own stylesheets define its own styles. **What the user changed is in the head of the book's HTML**, in the block
`userModifiedStyles`:

```html
<style type="text/css" title="userModifiedStyles">
  /*<![CDATA[*/
  .normal-style { font-size: 14pt !important; line-height: 1.5 !important; }
  .normal-style[lang="tpi"] { font-family: Andika !important; font-size: 14pt !important; }
  .normal-style > p { margin-bottom: 0.5em !important; }
  /*]]>*/
</style>
```

To change how text looks in the whole book, change the rule here. To make a new look, add a style with a new name and
put its class on the boxes. Use letters and digits in the name.

## Rules for writing in this block

They keep Bloom's Format dialog working. If you break them, the book looks right, but the user's changes in the dialog
do nothing.

1. **One rule for each selector.** The dialog changes the first rule with a selector, and a second one overrides it. Put
   the properties together in one rule.
2. **Put each property where the dialog puts it:**

   | Property | Selector |
   | --- | --- |
   | `font-family` | `.X-style[lang="tpi"]` |
   | `font-size`, `line-height` | `.X-style`, and also `.X-style[lang="tpi"]` if there is such a rule with that property |
   | `text-align`, `font-weight`, `color` and the rest | `.X-style` |
   | `text-indent`, `margin-bottom` (space between paragraphs) | `.X-style > p` |

   A size in the rule for a language wins over the one for the style. So when you change sizes, **look for both**.
3. **Every value has `!important`**, as Bloom writes it.
   On a game page, take a color from the page's theme, not a fixed one: see the skill [games-colors](../games-colors/SKILL.md).
4. **The color that follows the reading** is in three rules, without `!important`. Give all three the same body, such as
   `{ background-color: rgb(…); color: rgb(…); }`: `.X-style span.ui-audioCurrent`,
   `.X-style span.ui-audioCurrent > span.ui-enableHighlight` and `.X-style.ui-audioCurrent p`.

## Changing the size of text

`node <package>/tools/pictures/text-sizes.mjs "<collection>"` gives, for each style and language, the size that a reader
sees, the pages, and any stylesheet that overrides the book's own rule. **Start from the size that a reader sees**: in a
trial the rule said 20 pt, readers saw 16, and "20% more" than the rule would have been 50% more than what the teachers
knew.

- **`styleSizeEdit` in `tools/lib/styles.mjs`** makes the change, for one language or for all. For a language, it writes
  the rule `.X-style[lang="…"]`, which is stronger than most other stylesheets (see below).
- **Use whole numbers.** The Format dialog offers fixed sizes: 7 to 14, then 16, 18, 20, 22, 24, 26, 28, 30, 35 and so
  on. Any size works on the page. The dialog shows another whole number as an extra choice, and rounds a size such as
  16.8, so the person would see a number that is not true.
- **A style can be used where you do not expect it**, such as a note at the end that shares the story's style. The tool
  lists the pages.
- **A language that does not show now can still be chosen by readers on a phone**, if the Publish tab has it ticked. So
  ask whether it should grow too, and measure it with `check-fit.mjs --show fr --hide snk`.
- Then see that everything still fits: the skill [make-text-fit](../make-text-fit/SKILL.md).

### For another page size

Text with no size of its own is 10 pt, unless the template's CSS says otherwise. Sizes are in points, so they do not
grow with the page. When you make a big book from a small one, change the `font-size` of what is read aloud, in each of
the forms above, and add rules for the styles that the book uses and does not define: `normal-style`, the styles of the
cover and the title page (`Title-On-Cover-style`, `Title-On-Title-Page-style`), and those of text over pictures (often
`Bubble-style`). Credits are read by one adult from near by and can stay small. Then have Bloom finish the book, and
run `check-fit.mjs`.

## The other stylesheets

Bloom puts the block `userModifiedStyles` first in the head, and after it the links to the stylesheets, in the order of
this table. So this decides which of two rules counts:

1. A rule with `!important` wins over one without. Rules in `userModifiedStyles` have it, and most of Bloom's own do
   not. That is why the user's sizes usually win.
2. When both have it, the stronger selector wins: `.normal-style[lang="snk"]` over `.normal-style`.
3. When the selectors are equal too, **the later one wins, and that is the stylesheet, not `userModifiedStyles`**. A
   `customCollectionStyles.css` with `.normal-style { font-size: 16pt !important; }` overrides the same rule in the book.

| Stylesheet, in order | What it is | What Bloom does to it when it updates the book |
| --- | --- | --- |
| `basePage.css` (`basePage-legacy-5-6.css` for the old look), `previewMode.css`, `origami.css` | the page itself | replaced by those of the installed Bloom |
| the template's, and `<set>-XMatter.css` | page kinds; front and back pages | replaced. The second is that of the collection's set |
| `branding.css` | the sponsor's look | replaced by that of the collection's subscription |
| `defaultLangStyles.css` | the font of each language | written again with the collection's fonts. Languages that the collection does not have are kept |
| `appearance.css` | theme and margins | made again from `appearance.json`. Not used with `legacy-5-6` |
| `customCollectionStyles.css` | the user's CSS for all books of a collection | **replaced by the file in the collection's folder. If there is none, the copy in the book is no longer used**, though it may stay on the disk |
| `customBookStyles2.css` | the user's CSS, for the newer themes | kept. Not used with `legacy-5-6` |
| `customBookStyles.css` | the user's CSS for the book | kept |

A book with a newer theme does not use `customCollectionStyles.css` or `customBookStyles.css` when that file sets sizes or
margins of `.marginBox`, unless it says `compatibleWithAppearanceVersion: 6.0` or higher.

**So the look of a book from another collection can change when Bloom updates it**, even if you changed nothing. A book
downloaded from bloomlibrary.org often has a `customCollectionStyles.css` in its own folder, which the person's
collection does not have. Its rules count until Bloom updates the book, and then they are gone. When you change a size
in such a book, write the rule for the language, which holds before and after, and look at both states.
