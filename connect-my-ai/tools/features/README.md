# Looking up a feature of Bloom

```
node find-feature.mjs "<what the person wants, in English>"
node find-feature.mjs "<English words>" --label "<a label that they quoted>" --ui-lang <code>
node find-feature.mjs --areas
node find-feature.mjs --area <area>
node find-feature.mjs --id <entry>
```

It searches the index in `features/`, and prints for each entry where the thing is in Bloom's window, whether you or only
the person can do it, what it changes in the book, and which subscription it needs. `--json` and `--limit` are as in the
other tools. It only reads. Node 20 or later, nothing to install.

- **Translate the person's words into English first.** Give a label that they read in their own Bloom as it is, with
  `--label`: the tool finds it in Bloom's translations, also without its accents.
- **`--ui-lang` prints the labels as that person's Bloom shows them**, with the English in `[ ]`. Tell the person the words
  outside the brackets. Bloom shows a label in English when nobody has approved a translation, and the tool does too. If the
  person's Bloom shows more, they chose "Show translations which have not been approved yet": add `--unapproved`.
- **"Nothing fits" says nothing about Bloom.** Try other words, or look through an area. What Bloom cannot do has entries
  that say so, in the area `not-in-bloom`.
- The translations are those of the Bloom that this package came with, or else of an installed one.

`changed-strings.mjs` is for Bloom's developers: see `features/README.md`.
`node --test "*.test.mjs"` runs the tests. `questions.json` holds the questions that must find their entry.
