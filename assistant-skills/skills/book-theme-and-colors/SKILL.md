---
name: book-theme-and-colors
description: "Change the look of a whole Bloom book apart from its text: the color of the cover or the pages, margins, page numbers, theme, what the cover shows, full bleed. Bloom calls this Book and Page Settings. Also to choose colors that suit a book."
---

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
  "cover-background-color": "#RRGGBB",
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
theme it chooses, and how to forecast it, is in [core/what-bloom-does.md](../../core/what-bloom-does.md). **With
`legacy-5-6`, the settings below have no effect**, `appearance.css` is not used, and nothing puts space between a
picture and text. That is why older books have empty panes as spacers. The other themes give a text box some padding
(`--topLevel-text-padding`, 1em in the default theme), but only in the common layouts: see "The space between a picture
and text" in the skill [page-layout](../page-layout/SKILL.md).

Changing the theme changes every page of the book. Show the person some pages. For a book that is read on a screen, have among them
`edge-to-edge` ("Edge to Edge" in Bloom) and `rounded-border-ebook` ("Rounded Border Ebook"), which are made for screens and fill them. They are not for paper: most printers cannot print to the edge.

## The cover's color in a book without `appearance.json`

There it is a rule in a `<style>` in the head of the HTML, and Bloom takes it from there:

```css
DIV.bloom-page.coverColor { background-color: #RRGGBB !important; }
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

After a change to the margins, pictures on canvases must be laid out again, which only Bloom can do: `bloom.mjs finish`.

## Choosing colors that suit the book

This is for colors that are yours to pick, for a cover, a page background or a speech bubble. When the person named colors, use those. When they asked for a mood
("night", "cheerful"), that comes first and the book's colors second.

1. **Measure**: `node <package>/tools/pictures/picture-colors.mjs "<book>"` gives the main colors of all the pictures, as exact values, with how
   much of the pictures each covers and how many have it. You need not look at the pictures for this. Do not guess the values from a picture
   that you see, because they come out dull and brownish.
2. **Look at one picture**, to learn what the colors belong to, such as the sky or the main character's clothes. A page that you have seen in this chat
   is enough. Otherwise use the cover: `page-pictures.mjs "<book>" --out <folder> --pages cover --scale 0.5`.
3. **Choose few colors.** Every color more than these makes a page noisy, even when it is in the pictures too:
   - **A page or box behind words** is very pale or quite deep: white, a very pale tint, or a deep shade from the book. A middle tone is lovely in a
     picture and tiring as a whole page. Pale sand or cream looks like old paper.
   - **The words** are a very dark shade of the same hue, or nearly black, and white on a deep color.
   - **A strong color**, for a cover, is one that most of the pictures have, and not one that is in only a few.

Keep the hue from the book, and change how light it is. A deep or a very pale blue is still the sky of the book, and a middle tone rarely gives
enough contrast with words. Let the pictures stand out: do not put mostly green ones on a green page. Use the same colors through the book. If the pictures are only
black, white and grey, keep to the color that the cover has, and do not bring many colors into the book.

**Let the person choose, before you change the book.** Copy the book's folder and the collection's `.bloomCollection` file into your work folder.
Make two to four sets of colors there that differ clearly, take a picture of the same page in each, and let the person choose from the pictures. The
pictures show what `appearance.css` says and not `appearance.json`: in the copy, change a color in both. For another theme, run
`bloom.mjs finish` on the copy before the picture.
Then give the book itself the chosen one. Leave this out only when they named the colors or left the choice to you.

Look at the changed page once. Then tell the person in a few words where the colors came from, and how to change them.
