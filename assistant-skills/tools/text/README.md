# The text of books

```
node extract-text.mjs <book or collection>... --lang <tag> [--out <file.xlsx or .json>]     every paragraph, with its place
node word-list.mjs    <book or collection>... --lang <tag> [--out <file.xlsx or .json>]     every word, with counts and places
```

Without `--lang` both list the languages in the books, with the number of words in each. `--help` explains the options. They only
read the books. Node 20 or later, nothing to install.

- The title counts once for each book. Front and back matter is left out unless you say `--front-back`. Picture descriptions are
  included unless you say `--no-descriptions`: tell the person which you did, since the number can change by a third.
- A paragraph is joined before it is split into words, because recording marks can begin inside a word. Words are compared in NFC and
  in small letters.
- Which marks belong to a word (`'`, `-`, `:`) differs between languages. `word-list.mjs` prints those that it found between letters.
- The spreadsheet is .xlsx because Excel splits a .csv at commas in some countries and at semicolons in others.
- It cannot divide text without spaces between words, such as Thai.

`node --test text.test.mjs` runs the tests.
