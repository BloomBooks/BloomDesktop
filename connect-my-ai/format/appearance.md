# Appearance: theme, margins and colors

`appearance.json` says how the pages look around the text and pictures: the theme, the margins, the cover's color, page
numbers. Bloom makes `appearance.css` from it. Change the JSON file, never `appearance.css`. The user makes the same
changes in Bloom under "Book and Page Settings".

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

A property that is missing has its default. **An empty value means the same**: with `"topLevel-text-padding": ""`, Bloom
writes nothing for it to `appearance.css`, and what the theme says holds. The dialog calls that "Default (set by Theme)".

## Themes

| `cssThemeName` | What it is |
| --- | --- |
| `default` | normal margins |
| `edge-to-edge` | no margins, for pictures that fill a screen. Older books call it `zero-margin-ebook` |
| `rounded-border-ebook` | a rounded frame, for screens |
| `legacy-5-6` | how books looked before Bloom 6.0 |

A book from before 6.0 has no `appearance.json`. Bloom adds one the first time that it brings the book up to date. Which
theme it chooses, and how to forecast it, is in [../core/what-bloom-does.md](../core/what-bloom-does.md). **With
`legacy-5-6`, the settings below have no effect**, `appearance.css` is not used, and nothing puts space between a
picture and text. That is why older books have empty panes as spacers. The other themes give a text box some padding
(`--topLevel-text-padding`, 1em in the default theme), but only in the common layouts: see "The space between a picture
and text" in [origami.md](origami.md).

Changing the theme changes every page of the book. Show the person some pages. `edge-to-edge` and `rounded-border-ebook`
are for screens: most printers cannot print to the edge.

## The cover's color in a book without `appearance.json`

There it is a rule in a `<style>` in the head of the HTML, and Bloom takes it from there:

```css
DIV.bloom-page.coverColor { background-color: #EE3644 !important; }
```

Old books may also set colors and backgrounds of pages in `customBookStyles.css`.

## Settings

- **Margins** (CSS lengths with a unit, such as `"12mm"`): `page-margin-top`, `page-margin-bottom`, `page-margin-left`,
  `cover-margin-top`, `cover-margin-bottom`, and `page-gutter`, the extra space at the binding. If they are not set, the
  default theme gives each page size a margin that suits it: 15 mm for A4 and Letter, 12 mm for A5, 10 mm for A6, 10 px
  for screens.
- **Between things**: `topLevel-text-padding` ("Text Padding" in the dialog), and `multilingual-editable-vertical-gap` (between two languages).
- **Colors**: `cover-background-color`, `page-background-color`, `marginBox-background-color`. To go back to an old
  color of the cover, write that color: Bloom brings back a color that you only take out.
- **Page numbers**: `pageNumber-position`, which is `automatic`, `left`, `center`, `right` or `hidden`. Bloom sets
  `pageNumber-show` from it, so a change there is lost.
- **On the cover**: the `cover-…-show` settings are true or false.
- **`fullBleed`**: true when pictures are to be printed to the edge of the paper and cut. It needs a subscription and a
  page size that allows it.

Each of the settings with a unit or a color becomes a CSS variable on `.bloom-page`, with `--` before its name. A book's
`customBookStyles2.css` can set the same variables for one page size or one kind of page.

After a change to the margins, pictures on canvases must be laid out again. See "What only Bloom can do" in
[canvas.md](canvas.md).

## See also

[styles.md](styles.md), [pages.md](pages.md), [xmatter.md](xmatter.md).
