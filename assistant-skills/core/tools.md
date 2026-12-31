# The tools

Each tool is a Node script in `<package>/tools/` with nothing to install. They work on a book folder, and most work on a
whole collection. `--help` gives every option, and `--json` gives the result in a form for your own program. Only the
tools marked **writes** change a book.

A state from before the job can be named `"<collection>@<number>"`, with the number that `snapshot.mjs take` printed.
All the tools with a "before" accept that.

## Finding out

| What you want to know | Tool, with an example |
| --- | --- |
| Can Bloom do this, what is it called, where is it in the window, and can I do it myself? | `features/find-feature.mjs "make the words bigger"`; with a quoted label, `--label "Outil Musique" --ui-lang fr` |
| Which collections are there, and in which languages? | `survey/survey.mjs "<Documents>/Bloom"` |
| What are these books like: languages, words, size, theme, recordings, pictures, license, what the Publish tab has ticked? What will Bloom change? | `survey/survey.mjs "<collection>"` |
| What does this book say, page by page, in every language, hidden ones too? | `survey/survey.mjs "<book>" --pages` |
| What is missing: recordings, picture descriptions, credits, pictures, topic, summary? | `survey/whats-missing.mjs "<collection>" --out missing.xlsx` |
| How large is the text to a reader, in each style, and does a stylesheet override the book's own rule? | `pictures/text-sizes.mjs "<collection>"` |
| Which Bloom is installed, which is open, on what, and what can it do? | `bloom/bloom.mjs find` |
| Where does a word or a phrase occur? All the text of one language? | `text/extract-text.mjs "<collection>" --lang snk --out text.xlsx` |
| Which words are there, how often and where? | `text/word-list.mjs "<collection>" --lang snk --out words.xlsx` |
| Which colors does this book have, so that a theme or a page suits it? | `pictures/picture-colors.mjs "<book>"` |
| Which pictures are there, whose are they, and are they sharp enough on the page? | `pictures/list-pictures.mjs "<book>" --below 150` |
| How do the pages look? | `pictures/page-pictures.mjs "<book>" --out <folder>` |
| Where do I put a speech bubble, and does its tail point at the speaker's mouth? | `pictures/page-pictures.mjs "<book>" --out <folder> --bubbles 4` |

## Changing

| What you want to do | Tool, with an example |
| --- | --- |
| Save the books before and after each stage, and undo | `snapshot/snapshot.mjs take "<collection>" "<what comes next>"`. **Its `restore` writes** |
| Make a new book from an old one | `copy-book/copy-book.mjs "<book>" --name "<new name>" --write`. **Writes** a new book |
| Make a landscape version of a portrait book, or the reverse, from start to finish | `turn-book/turn-book.mjs "<book>" --to landscape`. **Writes** a new book |
| Put the credit of the old picture file into the new one, or a given credit into many files | `pictures/copy-credit.mjs dog.png dog-new.png`. **Writes** the second file |
| Have pictures redrawn, cleaned up or changed by Bloom's AI Image Editor | `bloom/bloom.mjs estimate-pictures`, `make-pictures`, then `use-pictures`: [redraw-pictures-with-ai](../skills/redraw-pictures-with-ai/SKILL.md). **Costs money, and the last one writes** |
| Add a page that Bloom has ready: a game, a quiz, a video, another arrangement | `pages/add-page.mjs "<book>" "Just Video" --after 7 --write`. **Writes**. `--list` names them |
| Turn an older quiz or choosing game into the new kind | `skills/games-modernize/modernize-game.mjs "<book>" --pages 10 --write`: [games-modernize](../skills/games-modernize/SKILL.md). **Writes** |
| Turn an activity from another program into Bloom's own games | `skills/games-from-widget/convert-widget.mjs "<book>" --page 12 --work <folder> --write`: [games-from-widget](../skills/games-from-widget/SKILL.md). **Writes** |
| Change a book's words, pages, panes, styles, pictures | your own program: [writing-a-program.md](writing-a-program.md) |
| Have Bloom lay out the pages and bring the books up to date | `bloom/bloom.mjs finish "<book>"`. **Writes** |
| Keep the person and Bloom from changing a book while you do | `bloom/bloom.mjs lock "<book>"`, until `refresh` |
| Have an open Bloom read a book again, and unlock it | `bloom/bloom.mjs refresh "<book>"` |

## Checking

| What you want to know | Tool, with an example |
| --- | --- |
| Can Bloom open these books? | `validate/validate-book.mjs "<collection>"` |
| What did I change? Was a word, a picture or a recording lost? | `compare/compare-books.mjs "<collection>@1" --expect-no-text-change` |
| Is the new book the same as the old one, apart from what I meant? | `compare/compare-books.mjs "<old book>" "<new book>"` |
| Does a game or a widget work, and how does each step look to a reader? | `pictures/play-page.mjs "<book>" --page 12 --out <folder>` |
| Which of these themes does the person want for a game? | `pictures/try-themes.mjs "<book>" --page 10 --theme "<name>:<colors>" --theme … --out <folder>` |
| Can people read the colors of a game's theme, and which color would do? | `pictures/check-theme.mjs "<book>"` |
| Does the text fit, and did a page get worse? | `pictures/check-fit.mjs "<collection>" --before "<collection>@1"` |
| How did the pages look before, and how do they look now? | `pictures/page-pictures.mjs "<book>" --before "<collection>@1" --out <folder>` |
| Did a picture lose its artist, copyright or license? | `pictures/check-credits.mjs "<collection>@1" "<collection>"` |
| Which pages and languages would a reader get? | `bloom/bloom.mjs check "<book>"` |

## What each check misses

- **`find-feature`** knows the features of the Bloom that this package came with. "Nothing fits" says nothing about
  Bloom: try other words, or `--areas`. What Bloom cannot do has entries that say so.
- **The validator** knows the form of a book. It does not know that a sentence used to be there, or that the page looks
  crowded.
- **The comparison** knows what changed in the files. Borders, motion, links and what is right in a game stand under
  Pages, as "settings on the page". It does not look inside picture files, and does not know how a
  page looks.
- **`check-fit`** measures every page. It finds text that is cut off, lies on other text or came close to a picture or an
  edge, and a picture that shrank. It does not find a page that is ugly. It leaves out the front and back pages unless
  you add `--matter`.
- **Pictures of pages** show the files as they are now. Bloom may still give an old book another look.
- **`bloom.mjs check`** is Bloom's own word on what would be published, and says nothing about looks. It does not say why
  a page is left out: ["Why Bloom leaves a page out"](../skills/check-before-publishing/SKILL.md#why-bloom-leaves-a-page-out) has the reasons.

## Fonts and the browser

The page tools use Microsoft Edge or Google Chrome, without a window, and Bloom's own fonts (`fonts\` beside `Bloom.exe`, with Andika and others). When they print MISSING
FONTS or NO FONT NAME, the text breaks into lines elsewhere than on the person's page, so "it fits" is not certain. In that case say so.

## For your own program

`tools/lib/` has what the tools share: `books.mjs` (collections, books, pages, texts, edits), `panes.mjs` (how a page is
divided, moving a divider), `styles.mjs` (the size of a named style), `pictures.mjs` (size and credit of a picture file, cropping), `theme.mjs` (the theme that Bloom will choose),
`words.mjs` (splitting text into words), `xlsx.mjs` (spreadsheets) and `installed-bloom.mjs` (fonts and programs that
come with Bloom).
