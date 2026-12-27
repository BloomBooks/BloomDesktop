# The book validator

```
node validate-book.mjs <book folder, .htm file, or collection folder> [more...] [options]
```

It needs Node 20 or later and nothing else: no `npm install`, and no build step. `--help` lists the options, and
`../../format/validation.md` lists the rules. It only reads. The exit code is 1 when a book has an error, 2 when a path cannot be
read, and otherwise 0.

## For maintainers

- `lib/rules.mjs` is the one list of rules, with their severities and reasons. After changing it, run
  `node write-rule-docs.mjs`, which writes `format/validation.md`. A test fails when that file is out of date.
- `lib/parse-html.mjs` is a small HTML parser. A browser's parser hides the most common damage, a missing or extra
  `</div>`, by repairing it; this one reports it with its line. On real books it builds the same tree as jsdom.
- `lib/check-html.mjs` has the checks on the HTML, and `lib/check-book.mjs` those on the files around it.
- `node --test validate-book.test.mjs` runs the tests. Every rule must have a test that breaks it.

The rules come from the validator in BloomBridge and from `.claude/skills/edit-bloom-book/validateBloomBook.mjs`, checked
against Bloom's source. A rule is an error only when Bloom rejects, replaces or misshows the book, and when no real book breaks it. In
December 2026 that was so for the HTML of 288 books from Bloom Library, and for 111 books from there with all their files. Before you make a rule
an error, run it on such a set.
