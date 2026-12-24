# Empty panes

```
node empty-panes.mjs <collection or book>... [--details] [--json]
```

It lists the panes of pages that hold nothing that shows: where each one is, what it holds, what is on each side of it (picture, text,
page edge), how thick it is, and how much of the page it takes. It states facts and gives no advice, and it only reads. Hidden text, in
a language that does not show, is listed as such: that pane looks empty and is not.

`panes.mjs` reads the panes of a page and is there for your own programs too. How panes are written, and how to remove one, is in
`../../format/origami.md`. `node --test layout.test.mjs` runs the tests.
