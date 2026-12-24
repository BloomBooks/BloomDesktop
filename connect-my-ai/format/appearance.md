# Appearance: theme, margins and colors

`appearance.json` says how the pages look around the text and pictures: the theme, the margins, the cover's color, page numbers. Bloom makes
`appearance.css` from it. Change the JSON file, never `appearance.css`. The user makes the same changes in Bloom under "Book and Page Settings".

```json
{
  "cssThemeName": "default",
  "fullBleed": false,
  "pageNumber-show": true,
  "pageNumber-position": "automatic",
  "cover-background-color": "#98D0B9",
  "cover-title-L1-show": true,
  "cover-title-L2-show": true,
  "cover-title-L3-show": false,
  "cover-topic-show": true,
  "cover-languageName-show": true
}
```

A property that is missing has its default. Bloom may leave out a property that it does not know.

## Themes

| `cssThemeName` | What it is |
| --- | --- |
| `default` | normal margins |
| `edge-to-edge` | no margins, for pictures that fill a screen. Older books call it `zero-margin-ebook` |
| `rounded-border-ebook` | a rounded frame, for screens |
| `legacy-5-6` | how books looked before Bloom 6.0 |

A book from before 6.0 has no `appearance.json`. Bloom adds one, with `legacy-5-6` or, if nothing in the book's own CSS stands in the way,
another theme. **With `legacy-5-6`, the settings below have no effect**, `appearance.css` is not used, and nothing puts space between a picture and
text. That is why older books have empty panes as spacers. The other themes give each text box that is not on a picture some padding
(`--topLevel-text-padding`, 1em in the default theme).

Changing the theme changes every page of the book. Show the user some pages.

## Settings

- **Margins** (CSS lengths with a unit, such as `"12mm"`): `page-margin-top`, `page-margin-bottom`, `page-margin-left`, `cover-margin-top`,
  `cover-margin-bottom`, and `page-gutter`, the extra space at the binding. If they are not set, the default theme gives each page size a margin that
  suits it: 15 mm for A4 and Letter, 12 mm for A5, 10 mm for A6, 10 px for screens.
- **Between things**: `topLevel-text-padding`, and `multilingual-editable-vertical-gap` (between two
  languages).
- **Colors**: `cover-background-color`, `page-background-color`, `marginBox-background-color`.
- **Page numbers**: `pageNumber-show`, and `pageNumber-position`, which is `automatic`, `left`, `center`, `right` or `hidden`.
- **On the cover**: the `cover-…-show` settings are true or false.
- **`fullBleed`**: true when pictures are to be printed to the edge of the paper and cut. It needs a subscription and a page size that allows it.

Each of the settings with a unit or a color becomes a CSS variable on `.bloom-page`, with `--` before its name. A book's `customBookStyles2.css` can set
the same variables for one page size or one kind of page.

After a change to the margins, pictures on canvases must be laid out again. See "What only Bloom can do" in [canvas.md](canvas.md).

## See also

[styles.md](styles.md), [pages.md](pages.md), [xmatter.md](xmatter.md).

For maintainers: `src/BloomExe/Book/AppearanceSettings.cs` and `src/content/appearanceThemes/`. We checked the property names there, and have not checked
that every one of them has an effect in every theme.
