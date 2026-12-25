---
name: remove-empty-panes
description: Remove the blank strips or empty boxes that older Bloom books have between a picture and its text, or at the edges of pages, from one book or hundreds. Use when the person asks to clear empty panes, blank strips, empty boxes or extra space from their Bloom pages.
---

# Removing blank strips from many books

Older Blooms put no space between a picture and its text, so people added an empty pane with "Change Layout" to make
some. Newer themes give that space themselves, so in many books the strips are surplus. In others they are still all the
space there is. This job goes wrong in one way: the books pass every check, and the text sits right against the picture
or at the edge of the paper.

You need [../../core/what-bloom-does.md](../../core/what-bloom-does.md) (themes) and
[../../core/working-safely.md](../../core/working-safely.md) first.

## 1. Sort the panes

```
node <package>/skills/remove-empty-panes/plan-panes.mjs "<collection>" --plan <work folder>/plan.json
```

It lists every pane that shows nothing, with what is on each side of it and the theme of the book, and suggests
`remove`, `ask` or `keep`, with the reason. When the person spoke of one kind, add `--only "between picture and text"`;
the panes at other places are then `keep`. In one collection 98 of 194 panes were above the pictures, and the person had
not mentioned them.

**These are suggestions, from the files alone, and they can be wrong.** Check them by rehearsing on a scratch copy and
looking at the pages (step 2). In a trial an earlier version of this tool marked 7 panes `remove` that should have
stayed, and only the rehearsal showed it: a heading stood between the strip and a paragraph, and Bloom gives a heading
there no space of its own. The tool now says `ask` for those. The next collection may have a layout that nobody has
seen.

**Count the books of each theme before you say what will happen.** This is what is left between picture and text without
the strip, after Bloom has updated the book:

| Theme | With the strip | Without it |
| --- | --- | --- |
| `default` | mostly 40 to 54 pixels | 15 to 21 pixels (4 to 5 mm), which looks normal. **Less where the text is not in one of the usual places**: "The space between a picture and text" in [../../format/origami.md](../../format/origami.md) |
| `legacy-5-6` | 7 to 20 | **2 to 5: the text almost touches the picture** |
| `rounded-border-ebook` (few books) | 15 | 5 |

FORECAST beside a theme means that Bloom has not chosen one yet. Say so to the person, or let Bloom finish a scratch
copy and measure. An agent told a person that 26 books would get no space, and for three of them that was wrong, so 40
strips stayed that could have gone.

## 2. Rehearse on a scratch copy

Copy the collection to a work folder, remove the panes there, and run `tools/pictures/check-fit.mjs "<scratch>" --before
"<collection>"`. Then you can show the person real pages before you touch their books. This is also how to judge the
panes marked `ask`.

- **Read the gaps that it prints, too**: for each book the usual gap between text and picture, and the smallest with its
  page. Look at the page with the smallest gap, at one ordinary page of each theme, and at every page that is MUCH CLOSER.
- **Does Bloom have to finish the books?** Not when each strip lay in the text's half of the page: no picture frame
  changed. The comparison then says "pictures given more or less room in 0 books", and the note that the tool leaves for
  Bloom is enough. When a picture got more room, have Bloom finish the scratch copy, or, when the installed Bloom cannot,
  say that the place of the pictures is an estimate.
- **Finishing does more than lay out pages.** It takes the sponsors' logos off a book whose branding is not the
  collection's (the survey says CAREFUL). Opening the book in Bloom does the same. So the person decides about that
  first.
- **A book without a theme (FORECAST) will look different once Bloom has it.** Rehearse on a copy in the look that Bloom
  will give: [../../core/looking-at-pages.md](../../core/looking-at-pages.md) says how, also when Bloom cannot finish.
- **A strip between text and the edge of the page is a margin.** In six of 63 books, text came within 2 mm of the edge
  of the paper without it. Keep it unless you measured.
- **Text can lose room.** A text box that comes against a page edge or a picture gets padding from the theme, and in one
  book the second line of a page vanished.
- **Text can appear** that a strip had squeezed out of sight. That is good news, but tell the person.

## 3. Ask what only the person can decide

Their words set the limits. "Between the pictures and the text" does not cover strips at the edges, and most books that
have the one have the other. Show one picture of each kind that is in doubt: large blank areas, empty text boxes (they
may wait for a translation or an answer), strips in books with the older design.

For the older design, they can leave those books alone, accept the closer text, or move the books to a newer theme in
Bloom ("Book and Page Settings"). That last changes margins and more on every page, so it is a separate job with its own
trial.

## 4. Remove them

Change `suggest` in the plan to what was decided. Then, after `bloom.mjs lock` and `snapshot.mjs take`:

```
node <package>/skills/remove-empty-panes/remove-panes.mjs "<collection>" <plan.json> --books "<name>" --write     two or three first
node <package>/skills/remove-empty-panes/remove-panes.mjs "<collection>" <plan.json> --write                      the rest
```

It takes out what the plan calls `remove`, refuses a pane that is not empty, and tells Bloom to lay out those books
again. The second command counts the pages of the first books as already done. After it, follow steps 5 to 8 of
`<package>/SKILL.md`, with `bloom.mjs finish` for the books that need it (step 2).

## Done when

- The number of removed panes is the number that you announced, and the comparison says that text, pictures and
  recordings changed in 0 books.
- `check-fit.mjs --before` finds nothing worse, you read the smallest gap of each book, and you looked at that page and
  at pages of each theme and each kind of layout that you changed. A page with a heading, or with more than one text, is a
  kind of its own.
- The person knows what you left, and why: "I left 6 larger blank areas, on these pages, because they looked intended."
