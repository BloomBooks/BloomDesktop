# `bloom.mjs`: have Bloom do its part

Bloom works out some things that you should not: where a picture sits in its frame, the front and back pages, whether
text fits. This script asks Bloom to do that, whichever version is installed, and tells you when only the person can.

    node tools/bloom/bloom.mjs find
    node tools/bloom/bloom.mjs finish <book folder...>
    node tools/bloom/bloom.mjs lock <book folder...>
    node tools/bloom/bloom.mjs refresh <book folder...>
    node tools/bloom/bloom.mjs check <book folder>
    node tools/bloom/bloom.mjs connect [collection folder]
    node tools/bloom/bloom.mjs picture-tools <book folder>
    node tools/bloom/bloom.mjs estimate-pictures <book folder> --tool <id> [--set <name>=<value>]...
    node tools/bloom/bloom.mjs make-pictures <book folder> --tool <id> [--set <name>=<value>]... [--use]
    node tools/bloom/bloom.mjs use-pictures <book folder> <result id>...

Add `--json` for everything in a form that a program can read. **Exit code 0** means done, **1** means that something
failed, and **2** means that the person has to do something first: tell them what the message says, then run it again.

| Command | Use it | What it needs from Bloom |
| --- | --- | --- |
| `find` | At the start of a job | Any version. Bloom 6.4 does not say which collection is open. 6.5 says that, but not the tab or the selected book. A Bloom built with `processBook` says all of it |
| `finish` | After you changed panes, the page size, or the shape of a picture | Bloom closed: a Bloom that has the `processBook` command, **which no release has yet**. Bloom open on this collection: any tab, but not a book that is open in the Edit or Publish tab; 6.5 needs the Collection tab. 6.4: not possible, and it says what the person can do |
| `lock` | Before `snapshot.mjs take` and before you change a book's files, each time | The Bloom that brought this package. With an older one or none, it says so, and you go on |
| `refresh` | Right after you change a book's files while Bloom is running | 6.5 or later. In 6.4, Bloom must be closed before you change files |
| `check` | Before you call a job done, above all if you added a page or a language | Any version that can publish without a window; tried with 6.4.5. Newer ones also say why a page is left out |
| `connect` | To see the words that Bloom gives a person to paste into their AI | A running Bloom that has the "AI Helper" tab, with a collection that is not a Team Collection. If Bloom refuses, the script prints Bloom's reason |

## `finish`

- It takes about half a second a page, and a few seconds more for each run. For many books, run it in the background.
- **Use the folder that it prints from then on.** Bloom names the folder after the book's title.
- It lists the pages where text does not fit, with the language and the first words. Look at pictures of those pages.
  "Needs scrolling" is for phone pages, where the reader can scroll. A Bloom without `processBook` can't tell you, and
  the script says so. The list tells you what is so now: look for the same pages in the old book before you blame your change.
- If one page fails, Bloom keeps none of that book's new layout. The other books are still done.
- With Bloom closed, no window appears. In a running Bloom, a progress window covers Bloom until each book is done, so
  somebody who is typing in the Edit tab is interrupted at every book. Tell the person first. What they typed is safe.
- **It leaves a book that is open in the Edit tab**, and says what to ask the person. There `refresh` is enough:
  Bloom shows the book again and lays out its pages if the book has the note `pageLayoutUpdateLevel` with `-1`. If you did not
  `lock` the book, that drops what they typed on that page since Bloom last saved it, so ask before you run it.
- If Bloom is publishing or uploading, it says so and does nothing. Run it again later.
- It refuses a Team Collection. The person checks the book out and chooses More > Update Book.
- **Ask the person not to open the collection in Bloom until it is done.** It refuses to start if they have it open, but
  cannot stop them from opening it later.

## `lock` and `refresh`

`lock` has Bloom save what the person typed. Then the person can look at the book and cannot change it, and Bloom saves nothing to
it. Above the book, Bloom shows "Your AI is working on this book", with a button for the person to stop you. Lock only
the books that you are about to change, and **run `refresh` for each of them, even if you changed nothing**, because that is what unlocks
it. (`finish` does it too.) Unlock before you wait for an answer from the person. If `refresh` says that the person took the book back, do what it says.
If a dialog is open in Bloom, or Bloom is publishing, `lock` waits ten seconds and then says so.

Bloom keeps the selected book in memory, and saves its own copy over your change without a word. `refresh` makes it read the book
again. If the book is open in the Edit tab, the Bloom that brought this package shows the same page again, and Bloom 6.5 and 6.6 go
to the Collection tab. Do it before the person leaves the page or the tab. If you did not `lock` the book, anything that they typed on that page and that is not
yet saved is lost.

## `check`

It copies the book to a temporary folder, has Bloom publish the copy as it would for phones and bloomlibrary.org, and reports:

- whether Bloom would refuse to publish the book at all, because a page needs a higher subscription;
- pages that Bloom leaves out, and why: for example, a page has text only in a language that is not chosen for publishing;
- the languages that a reader can choose, and which of them show on each page at first;
- fonts that Bloom could not include.

It does not say whether the text fits, or how the pages look. Nothing is sent anywhere, and the book itself is not touched. The
person can go on working in Bloom, in any tab.

## Pictures

`picture-tools`, `estimate-pictures`, `make-pictures` and `use-pictures` run Bloom's AI Image Editor without its window. It
is the same editor: the same tools, prices and account. No Bloom that is released can do this yet. An older one says so, and
the person then uses the editor's window.

- **`estimate-pictures`** gives the total for the whole job, what the person can still spend, and whether the editor is
  connected to their account. It spends nothing. The bill can differ a little from it.
- **`make-pictures`** makes the pictures and leaves the book as it is. It takes a minute or so for a picture, four at a
  time, so run it in the background for a whole book. The person can go on working in Bloom.
  - Without `--picture`, it does all the pictures of the book, except logos, QR codes and empty places. Name one or more
    with `--picture <file name>`.
  - It refuses a job above 1 US dollar unless `--max-cost <dollars>` says what the person agreed to. If the pictures turn
    out to cost more than estimated, it stops at that amount.
  - A picture that failed is listed, and the others are kept. Run it again for the ones that are missing.
  - `--use` puts the pictures into the book at once.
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

`BLOOM_USER_SETTINGS_FOLDER` is for developers: Bloom then keeps its settings in that folder. A Bloom that lacks that option (6.4.5 does) uses
its normal settings.
