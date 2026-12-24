# Styles: fonts, sizes, alignment

Text looks the way its **named style** says. A style is a class whose name ends in `-style`, on the text box (and often on its translation group
too): `normal-style`, `Title-On-Cover-style`, or one that the user made, such as `Verse-style`. Never put a font or a size on the element itself:
see [styling-rule.md](styling-rule.md).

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

To change how text looks in the whole book, change the rule here. To make a new look, add a style with a new name and put its class on the boxes. Use letters and
digits in the name.

## Rules for writing in this block

They keep Bloom's Format dialog working. If you break them, the book looks right, but the user's changes in the dialog do nothing.

1. **One rule for each selector.** The dialog changes the first rule with a selector, and a second one overrides it. Put the properties
   together in one rule.
2. **Put each property where the dialog puts it:**

   | Property | Selector |
   | --- | --- |
   | `font-family` | `.X-style[lang="tpi"]` |
   | `font-size`, `line-height` | `.X-style`, and also `.X-style[lang="tpi"]` if there is such a rule with that property |
   | `text-align`, `font-weight`, `color` and the rest | `.X-style` |
   | `text-indent`, `margin-bottom` (space between paragraphs) | `.X-style > p` |

   A size in the rule for a language wins over the one for the style. So when you change sizes, **look for both**.
3. **Every value has `!important`**, as Bloom writes it.
4. Leave rules whose selectors have `.bloom-highlightSegment`, `ui-audioCurrent` or similar: they are the colors for reading along.

## Changing text size for another page size

Text with no size of its own is 10 pt, unless the template's CSS says otherwise. Sizes are in points, so they do not grow with the page. When you make a big
book from a small one, multiply every `font-size` in the block, in each of the forms above, and add rules for the styles that the book uses and does not
define, which includes `normal-style` if it has no rule. Text over pictures has styles of its own (often `Bubble-style`).
After that, look at every page in Bloom: it marks text that does not fit.

## The other stylesheets

From weakest to strongest: `basePage.css`, the template's CSS, `branding.css`, `defaultLangStyles.css` (the collection's fonts),
`appearance.css`, `customCollectionStyles.css` (in the collection's folder, for all its books), `customBookStyles2.css`, `customBookStyles.css`. Rules
with `!important` in `userModifiedStyles` win over all of them unless those also have `!important` and a stronger selector.

`customBookStyles.css` is the user's own CSS for the book. Bloom does not use it, or the collection's file, in a book whose theme is not
`legacy-5-6` if it sets things that the theme now sets, such as margins. `customBookStyles2.css` is for books with a newer theme, and
the legacy theme ignores it.

## See also

[styling-rule.md](styling-rule.md), [appearance.md](appearance.md), [translation-groups.md](translation-groups.md).

For maintainers: `StyleEditor.ts` in `src/BloomBrowserUI/bookEdit/StyleEditor/`, `StyleSheetLinkSorter.cs`,
`AppearanceSettings.ShouldUseCustomBookStyles`.
