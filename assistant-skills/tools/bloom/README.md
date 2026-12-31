# `bloom.mjs`: have Bloom do its part

Bloom works out some things that you should not: where a picture sits in its frame, the front and back pages, what
a reader would get. This script asks Bloom to do that, and tells you when only the person can.

    node tools/bloom/bloom.mjs find
    node tools/bloom/bloom.mjs finish <book folder...>
    node tools/bloom/bloom.mjs lock <book folder...>
    node tools/bloom/bloom.mjs refresh <book folder...>
    node tools/bloom/bloom.mjs select <book folder>
    node tools/bloom/bloom.mjs sign-in
    node tools/bloom/bloom.mjs check-upload <book folder>
    node tools/bloom/bloom.mjs check <book folder>
    node tools/bloom/bloom.mjs picture-tools <book folder>
    node tools/bloom/bloom.mjs estimate-pictures <book folder> --tool <id> [--set <name>=<value>]...
    node tools/bloom/bloom.mjs make-pictures <book folder> --tool <id> [--set <name>=<value>]...
    node tools/bloom/bloom.mjs use-pictures <book folder> <result id>...

Add `--json` for everything in a form that a program can read. **Exit code 0** means done, **1** means that something
failed, and **2** means that the person has to do something first: tell them what the message says, then run it again.

**It needs a Bloom at least as new as the one that brought this package**, and finds that out by what a Bloom can do, without
going by its number. `find` marks any other TOO OLD. While such a Bloom has the collection open, or does not say what it has open, the
commands that change or refresh a book exit with 2. Ask the person to close it, and to update Bloom.

| Command | Use it | What it needs from Bloom |
| --- | --- | --- |
| `find` | At the start of a job, except in Bloom's Assistant, where Bloom tells you what is open | Nothing |
| `finish` | After you changed panes, the page size, or the shape of a picture | Closed, or open on this collection in any tab, but not with this book open in the Edit or Publish tab |
| `lock` | Before `snapshot.mjs take` and before you change a book's files, each time | Nothing: when no Bloom has the collection open it says so, and you go on |
| `refresh` | Right after you change a book's files while Bloom is running | Nothing |
| `select` | When a new book that you made is ready, so that the person sees it (`turn-book.mjs` does it itself) | Open on this collection, in the Collection tab. Otherwise it changes nothing, and says so |
| `sign-in` | When the person asked for something that needs their Bloom Library account, such as an upload. It opens the sign-in page in their browser and waits up to 100 seconds. If they are signed in already, it only says who they are, unless you add `--again` | Open on any collection |
| `check-upload` | Before you offer to upload a book, or correct one that is on the site: whether the person may upload it, and whether it replaces one that is there. It uploads nothing. It exits with 1 when Bloom Library or Bloom refuses, and says why | Open on any collection, with the person signed in |
| `check` | Before you call a job done, above all if you added a page or a language | Closed or open |

## `finish`

- It takes about half a second a page, and a few seconds more for each run. For many books, run it in the background.
- **Use the folder that it prints from then on.** Bloom names the folder after the book's title.
- **It does not say whether the text fits.** So run `check-fit.mjs` for the finished books, by the folders that it prints:
  [../pictures/README.md](../pictures/README.md).
- If one page fails, Bloom keeps none of that book's new layout. The error has the id of that page. The other books are still done.
- With Bloom closed, no window appears. In a running Bloom, a progress window covers Bloom until each book is done, so
  somebody who is typing in the Edit tab is interrupted at every book. Tell the person first. What they typed is safe.
- **It leaves a book that is open in the Edit tab**, and says what to ask the person. There `refresh` is enough:
  Bloom shows the book again and lays out its pages if the book has the note `pageLayoutUpdateLevel` with `-1`. If you did not
  `lock` the book, `refresh` refuses it, as described below.
- It refuses a book that another AI has locked. Leave that one alone.
- If Bloom is publishing or uploading, it says so and does nothing. Run it again later.
- It refuses a Team Collection. The person checks the book out and chooses More > Update Book.
- **With Bloom closed, tell the person not to open the collection in Bloom until it is done**, because whichever saves a
  book last wins. It refuses to start if they have it open, but cannot stop them from opening it later.

## `lock` and `refresh`

`lock` has Bloom save what the person typed. Then the person can look at the book and cannot change it, and Bloom saves nothing to
it. Above the book, Bloom shows "Your AI is working on this book", with a button for the person to stop you. Lock only
the books that you are about to change, and **run `refresh` for each of them, even if you changed nothing**, because that is what unlocks
it. (`finish` does it too.) Unlock before you wait for an answer from the person. If `refresh` says that the person took the book back, do what it says.
If a dialog is open in Bloom, or Bloom is publishing, `lock` waits ten seconds and then says so.

Bloom keeps the selected book in memory, and saves its own copy over your change without a word. `refresh` makes it read the book
again. If the book is open in the Edit tab, Bloom shows the same page again. Do it before the person leaves the page or the tab. If you did not `lock` a book that is open there,
`refresh` refuses it, because they may have typed something that Bloom has not saved: do what it says.

## `check`

It copies the book to a temporary folder, has Bloom publish the copy as it would for phones and bloomlibrary.org, and reports:

- the pages that Bloom leaves out, with the languages that each has text in. The reasons that Bloom can have, and when the
  Publish tab refuses a whole book, are in
  ["Why Bloom leaves a page out"](../../skills/check-before-publishing/SKILL.md#why-bloom-leaves-a-page-out);
- the languages that a reader can choose, and which of them show on each page at first;
- fonts that Bloom could not include.

It does not say whether the text fits, or how the pages look. Nothing is sent anywhere, and the book itself is not touched. The
person can go on working in Bloom, in any tab.

## Pictures

`picture-tools`, `estimate-pictures`, `make-pictures` and `use-pictures` run Bloom's AI Image Editor without its window. It
is the same editor: the same tools, prices and account.

- **`estimate-pictures`** gives the total for the whole job, what the person can still spend, and whether the editor is
  connected to their account. It spends nothing. The bill can differ a little from it.
- **`make-pictures`** makes the pictures and leaves the book as it is. It takes a minute or so for a picture, four at a
  time, so run it in the background for a whole book. The person can go on working in Bloom.
  - Without `--picture`, it does all the pictures of the book, except logos, QR codes and empty places. Name one or more
    with `--picture <file name>`.
  - Run it only after the person's yes to the cost. It refuses a job above 1 US dollar unless `--max-cost <dollars>` says what the person agreed to. If the pictures turn
    out to cost more than estimated, it stops at that amount.
  - A picture that failed is listed, and the others are kept. Run it again for the ones that are missing.
- **`use-pictures`** puts results into the book, each on every page that shows that picture, with the artist, copyright and
  license of the old one. `lock` the book before and `refresh` it after, as for any change. The person
  must not have it open in the Publish tab.
- `use-pictures` refuses to replace a picture that somebody has changed, cropped or replaced since the new one was made
  from it, and an old result of the editor's window, which does not say what it was made from. Ask the person. If they want
  the new one, add `--replace-changed`. Going from one of your results to another for the same picture needs no such word.
- **Every result stays** in `.ai-image-editor/history` in the book folder, beside the old picture. The person sees them all
  in the editor's window, and can put an old one back there.
- "Bloom has not laid out this book's pages" means: run `finish` first.
- It does not work on a Team Collection.

## Which Bloom it uses

`finish` and `check` use the Bloom that has the collection open. If none has, they use the Bloom that this folder came with. If it came
with none (a developer's copy), they use the installed release, and never a beta or alpha unless there is only one Bloom. To choose, give `--bloom <path of Bloom.exe>` or set `BLOOM_EXE`. Changing a book with a newer Bloom
than the person uses can leave them unable to open it.

`BLOOM_USER_SETTINGS_FOLDER` is for developers: Bloom then keeps its settings in that folder.
