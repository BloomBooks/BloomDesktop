# Writing the program that changes the books

Write one small program for the job, with Node, and run it on every book. A program does the same thing in the 400th book as in the first,
can be tried on copies, and can be corrected and run again. Keep it, with its lists of what it will change, in a work folder outside the
collection: Bloom may take a stray folder with a web page in it for a book, and deletes sound and picture files that no book uses.

## Read with a parser, change the text of the file

Find things with an HTML parser. Regular expressions go wrong on nested `<div>`s. But do not have the parser write the file again,
because that alters thousands of places that you did not mean to touch. Ask it for the position of each element, and replace just that piece
of the file. Then the comparison shows your change and nothing else.

The package has what you need, with nothing to install:

```js
import fs from "node:fs";
import { parse } from "<package>/tools/compare/vendor/parse5.mjs"; // on Windows, a file:/// address
import { booksInCollection, findBookHtml } from "<package>/tools/validate/lib/check-book.mjs"; // Bloom's own rules for what is a book

const classes = (node) => (node.attrs?.find((a) => a.name === "class")?.value ?? "").split(/\s+/);
const has = (node, name) => classes(node).includes(name);
const kids = (node) => (node.childNodes ?? []).filter((n) => n.tagName);
const all = (node, test) => kids(node).flatMap((k) => [...(test(k) ? [k] : []), ...all(k, test)]);

for (const folder of booksInCollection(collection)) {
    const { file } = findBookHtml(folder);
    let html = fs.readFileSync(file, "utf8");
    for (;;) {
        const doc = parse(html, { sourceCodeLocationInfo: true });
        const change = nextChange(doc, html); // yours: { start, end, text }, or nothing when the book is done
        if (!change) break;
        html = html.slice(0, change.start) + change.text + html.slice(change.end);
    }
    if (!dryRun) fs.writeFileSync(file, html);
}
```

An element's place is `node.sourceCodeLocation`: `startOffset` and `endOffset` for the whole, and `startTag.endOffset` to
`endTag.startOffset` for what is inside. Parsing again after each change keeps the positions right when changes are nested; for changes that
do not overlap, go from the end of the file to the start instead. Programs built this way removed 843 panes from 63 books in four seconds, with no other
difference.

## Habits that prevent damage

- **List the folder; do not type its name.** Titles contain accents, curly quotes and invisible characters, and a folder can
  be named after a title in any script.
- **Run without writing first**, and print what would change: book, page, what, and why it was chosen. Read the list.
- **Make it safe to run twice.** Look for the state to change, and do nothing where it is already right. A long job gets interrupted.
- **When a book does not look as you expected, skip it and report it.** Do not guess. Old books have older markup, and a few are odd.
- **Read and write UTF-8.** In Windows PowerShell, `Set-Content` and `>` do not by default, and they ruin the letters of many languages. Use Node.
- **New ids**: `crypto.randomUUID()`, with an `i` in front if it is for a recording.
- **Keep a list of exceptions** as the person decides about them ("leave page 12 of Little Goat"), and have the program read it.

## See also

`format/html-structure.md` for the file itself, and [safety.md](safety.md) for the order of work.
