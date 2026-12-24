# The first look at a person's books

```
node survey.mjs <folder of collections>        each collection, with its languages and number of books
node survey.mjs <collection or book>...        what each book is like
node survey.mjs <book> --pages                 the text of each page, by language
```

`--help` explains the options and `--json` gives everything to a program. It only reads. Node 20 or later, nothing to install.

For each book it gives the titles; the words in each language, with story text, picture descriptions and front and back matter
counted apart; pages, page size and words on a page; the theme; the front and back matter pack and the branding, each compared with the
collection's; recordings that exist against sentences that are marked; the coarsest picture; license, summary and the languages
ticked in the Publish tab.

- **The theme of a book from before Bloom 6.0 is a forecast**, and is marked so. `../lib/theme.mjs` follows Bloom's own rule, with the
  data of the installed Bloom. It gave the right theme for all 41 test books that had none, checked against what Bloom gave them.
- **The resolution of pictures is an estimate** from the share of the page. `../pictures/list-pictures.mjs` measures.
- `lockedDownAsShell` is a mark from old Blooms. Present ones ignore it.

`node --test survey.test.mjs` runs the tests.
