# The HTML file

One HTML document: a `<head>` with metadata and styles, and a `<body>` with the data div and the pages.

```html
<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <meta name="Generator" content="Bloom Version 6.5.0 …" />
    <meta name="BloomFormatVersion" content="2.1" />
    <meta name="maintenanceLevel" content="14" />
    <title>My Book</title>
    <style type="text/css" title="userModifiedStyles">
      /*<![CDATA[*/
      .BigWords-style { font-size: 45pt !important; text-align: center !important; }
      /*]]>*/
    </style>
    <link rel="stylesheet" href="basePage.css" type="text/css" />
    <link rel="stylesheet" href="appearance.css" type="text/css" />
  </head>
  <body>
    <div id="bloomDataDiv">…</div>
    <div class="bloom-page …" id="…">…</div>
    <div class="bloom-page …" id="…">…</div>
  </body>
</html>
```

## The head

- `BloomFormatVersion` says which versions of Bloom can open the book. Do not change it.
- `maintenanceLevel` says how far Bloom has converted the book to newer markup. **Below 7, the pictures have an older
  structure** (see [pictures](../skills/pictures/SKILL.md)). Most books on Bloom Library are below 7. Do not change this number: Bloom
  would then skip conversions that the book needs.
- `pageLayoutUpdateLevel` (Bloom 6.5 and later) says whether Bloom has laid out every page since the layout last
  changed. Set it to `-1` after a change to the layout, and Bloom lays out the pages again.
- `<style title="userModifiedStyles">` holds the user's changes to text styles. See [fonts-and-styles](../skills/fonts-and-styles/SKILL.md). Keep the
  `/*<![CDATA[*/` and `/*]]>*/` comments around the rules.
- Bloom sorts the `<link>` elements and adds any that are missing.
- Very old books have `<meta name="bloomBookId">`. Bloom moves it to `meta.json`.
- `<meta name="lockedDownAsShell" content="true">` has no effect in present versions of Bloom.
- In a book without `appearance.json`, a `<style>` with `coverColor` sets the cover's color. See
  [book-theme-and-colors](../skills/book-theme-and-colors/SKILL.md).

## The body

Its direct children are the data div and the pages, in reading order, and nothing else. No page is inside another page
or any other element. One missing or extra `</div>` breaks this for every page after it.

`<body>` itself has classes and attributes that Bloom works out, such as `data-l1`. Leave them.

## Reading and writing the file

- The file is **UTF-8**, and it begins with a byte-order mark. Many HTML parsers take that mark for text, and then put
  what is in the head into the body. `parseBook` in `tools/lib/books.mjs` handles it. Keep the mark when you write.
- Bloom writes every end tag. It writes `<img … />` and `<br />`, and it accepts `<br></br>`. Never write `<div … />` or
  `<p/>`: a browser reads that as a start tag.
- The file is close to XML but **may fail in a strict XML parser**. It has entities such as `&nbsp;`, and style blocks
  with raw characters. Use an HTML parser. If the parser writes the file back, check that it kept attributes with JSON
  in them (`data-bubble`) and the style block, and did not move anything out of `<svg>`.
- The safest edit replaces a piece of the text of the file and leaves every other byte as it was. Then a comparison with
  the old file shows just your change.
- Bloom indents the file. Spaces and line breaks between block elements mean nothing. Inside a `<p>` they can count, so
  do not reformat text.

## What Bloom checks when it loads a book

1. There is at least one page (except in template books).
2. Every page is a direct child of `<body>`.
3. No two `<p>`, `<img>` or `<textarea>` elements have the same `id`, and at most one has an empty id.

If one fails, Bloom puts back its backup copy of the book, or shows an error in place of the book. Ids on other
elements, such as the shapes in a speech bubble's drawing, may repeat within the book.

## See also

[data-div.md](data-div.md), [pages.md](pages.md), [validation.md](validation.md).
