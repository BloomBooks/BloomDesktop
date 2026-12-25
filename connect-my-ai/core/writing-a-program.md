# Writing the program that changes the books

Write one small Node program for the job, and run it on every book. A program does the same thing in the 400th book as
in the first, can be tried on copies, and can be corrected and run again. Keep it in a work folder outside the
collection.

## Read with a parser, change the text of the file

Find things with an HTML parser, because regular expressions go wrong on nested `<div>`s. But do not let the parser
write the file, because that alters thousands of places that you did not mean to touch. Ask it where each element
stands, and replace just that piece of the file. Then the comparison shows your change and nothing else.

```js
// node change.mjs "<collection>" [--write]
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const lib = pathToFileURL("<package>/tools/").href; // an import on Windows needs a file:/// address
const { all, applyEdits, attr, has, layoutAgainEdit, parseBook } = await import(lib + "lib/books.mjs");
const { booksInCollection, findBookHtml } = await import(lib + "validate/lib/check-book.mjs");

const [collection, option] = process.argv.slice(2);
for (const folder of booksInCollection(collection)) {
    const { file } = findBookHtml(folder); // undefined when Bloom would find no book there
    const html = fs.readFileSync(file, "utf8");
    const document = parseBook(html, true); // true: every element knows its place in the file
    const edits = [];
    for (const page of all(document, (n) => has(n, "numberedPage")))
        for (const box of all(page, (n) => has(n, "Question-style") && attr(n, "lang") === "fr")) {
            const { startTag, endTag } = box.sourceCodeLocation;
            edits.push({ start: startTag.endOffset, end: endTag.startOffset, text: "<p>…</p>" });
        }
    if (!edits.length) continue;
    // After a change to panes, page size, margins or the shape of a picture, add: edits.push(layoutAgainEdit(document));
    console.log(`${folder}: ${edits.length} places`);
    if (option === "--write") fs.writeFileSync(file, applyEdits(html, edits));
}
```

- **Use `parseBook`, and not a parser by itself.** Books begin with a byte-order mark, which a parser takes for text. It
  then finds no `<head>`, and puts what is in the head into the body. `parseBook` handles that and keeps the positions
  right.
- An element's place is `sourceCodeLocation`: `startOffset` and `endOffset` for the whole, `startTag.endOffset` to
  `endTag.startOffset` for what is inside, and `startTag.attrs.src` for one attribute (`attrs.src` in an `<img>` that
  has no end tag).
- `applyEdits` refuses changes that overlap. When changes are nested, make the inner one, parse again, and go on.
- Two common changes are ready to push into `edits`. Another size for a style: `styleSizeEdit(document, html, [{ style:
  "normal-style", lang: "snk", points: 24 }])` in `lib/styles.mjs`, which is `undefined` when nothing has to change.
  Another place for a divider: `...shareEdits(page, "", 45, html)` in `lib/panes.mjs` gives the lower or right pane of the
  first split 45% of the page. Put `layoutAgainEdit(document)` with it.
- `readBooks` in `lib/books.mjs` gives a book's pages and texts with their languages, whether they show, and whether
  they are recorded. For a whole collection, give it a function too, `readBooks([collection], (book) => …)`. It keeps only
  what that returns for each book, because hundreds of whole books do not fit in memory.

## Changing words

- **Match whole words with `splitWords` in `tools/lib/words.mjs`.** `\b` in JavaScript takes é and ɛ for spaces. Compare
  in NFC, since a letter with an accent can be stored in two ways.
- **Keep to one `lang`.** The same letters in another language's box are another word.
- **Join the paragraph before you search**, because recordings and bold can begin inside a word. If a match crosses a
  `<span>`, change the text on each side and keep the spans.
- **Titles and credits: change the data div**, since Bloom writes it over the pages.
- **An `audio-sentence` mark does not prove that there is a recording.** Look for the file in `audio/`. If there is one,
  readers go on hearing the old words. That is usually right for a corrected spelling and wrong for a new wording, so
  give the person the list.
- "All of them", said about a list that the person has read, is approval. About a list that they have not seen, it is
  not.

## Habits that prevent damage

- **List the folder, and do not type its name.** Titles contain accents, curly quotes and invisible characters, in any
  script.
- **Run without writing first**, print what would change (book, page, what, why), and read the list.
- **Make it safe to run twice.** Do nothing where the state is already right, since a long job gets interrupted.
- **When a book does not look as you expected, skip it and report it.** Pages from before Bloom 6.2 have older markup
  for pictures: see [../format/canvas.md](../format/canvas.md).
- **Write files with Node.** In Windows PowerShell, `Set-Content` and `>` ruin the letters of many languages.
- **Keep a program in a file**, not in `node -e "…"`, where PowerShell changes quotes and `$` before Node sees them. In a
  command, a path goes in double quotes, since the curly ’ of a title ends a text in single quotes.
- **New ids** are `crypto.randomUUID()`, with an `i` in front for a recording.
- **Keep the person's exceptions in a list** that the program reads ("leave page 12 of Little Goat").
