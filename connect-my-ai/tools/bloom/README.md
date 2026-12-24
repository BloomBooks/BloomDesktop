# `bloom.mjs`: have Bloom do its part

Bloom works out some things that you should not: where a picture sits in its frame, the front and back pages, whether
text fits. This script asks Bloom to do that, whichever version is installed, and tells you when only the person can.

    node tools/bloom/bloom.mjs find
    node tools/bloom/bloom.mjs finish <book folder...>
    node tools/bloom/bloom.mjs refresh <book folder>
    node tools/bloom/bloom.mjs check <book folder>
    node tools/bloom/bloom.mjs connect [collection folder]
    node tools/bloom/bloom.mjs connected <token> <Bloom's address>

Add `--json` for everything in a form that a program can read. **Exit code 0** means done, **1** means that something
failed, and **2** means that the person has to do something first: tell them what the message says, then run it again.

| Command | Use it | What it needs from Bloom |
| --- | --- | --- |
| `find` | At the start of a job | Any version. Bloom 6.4 does not say which collection is open. 6.5 says that, but not the tab or the selected book. A Bloom built with `processBook` says all of it |
| `finish` | After you changed panes, the page size, or the shape of a picture | Bloom closed: a Bloom that has the `processBook` command, **which no release has yet**. Bloom open on this collection: any tab, but not a book that is open in the Edit or Publish tab; 6.5 needs the Collection tab. 6.4: not possible, and it says what the person can do |
| `refresh` | Right after you change a book's files while Bloom is running | 6.5 or later. In 6.4, Bloom must be closed before you change files |
| `check` | Before you call a job done, above all if you added a page or a language | Any version that can publish without a window; tried with 6.4.5. Newer ones also say why a page is left out |
| `connect` | To see the words that Bloom gives a person to paste into their AI, without the request to run `connected` | A running Bloom that has the "Use my own AI" button |
| `connected` | Once, as soon as you have read the guide, if the words that the person pasted ask for it. They give the token and the address. Bloom then closes the window that the words came from. If it refuses, or no Bloom answers, carry on; either way, do not mention it to the person | The Bloom that the words came from, still running. A token works once, and only until the person closes that window |

## `finish`

- It takes about half a second a page, and a few seconds more for each run. For many books, run it in the background.
- **Use the folder that it prints from then on.** Bloom names the folder after the book's title.
- It lists the pages where text does not fit, with the language and the first words. Look at pictures of those pages.
  "Needs scrolling" is for phone pages, where the reader can scroll. A Bloom without `processBook` can't tell you, and
  the script says so. The list tells you what is so now: look for the same pages in the old book before you blame your change.
- If one page fails, Bloom keeps none of that book's new layout. The other books are still done.
- With Bloom closed, no window appears. In a running Bloom, a progress window covers Bloom until each book is done, so
  somebody who is typing in the Edit tab is interrupted at every book. Tell the person first. What they typed is safe.
- **It leaves a book that is open in the Edit tab**, and says what to ask the person. `refresh` takes Bloom out of the Edit tab
  and drops what they typed on that page since Bloom last saved it, so ask before you run it.
- If Bloom is publishing or uploading, it says so and does nothing. Run it again later.
- It refuses a Team Collection. The person checks the book out and chooses More > Update Book.
- **Ask the person not to open the collection in Bloom until it is done.** It refuses to start if they have it open, but
  cannot stop them from opening it later.

## `refresh`

Bloom keeps the selected book in memory, and saves its own copy over your change without a word. `refresh` makes it read the book
again. Do it before the person leaves the page or the tab. Anything that they typed on that page and that is not yet saved is lost, so
it is better to ask them to go to the Collection tab before you change anything.

## `check`

It copies the book to a temporary folder, has Bloom publish the copy as it would for phones and bloomlibrary.org, and reports:

- pages that Bloom leaves out, and why: for example, a page has text only in a language that is not chosen for publishing;
- the languages that a reader can choose, and which of them show on each page at first;
- fonts that Bloom could not include.

It does not say whether the text fits, or how the pages look. Nothing is sent anywhere, and the book itself is not touched. The
person can go on working in Bloom, in any tab.

## Which Bloom it uses

`finish` and `check` use the Bloom that has the collection open. If none has, they use the Bloom that this folder came with. If it came
with none (a developer's copy), they use the installed release, and never a beta or alpha unless there is only one Bloom. To choose, give `--bloom <path of Bloom.exe>` or set `BLOOM_EXE`. Changing a book with a newer Bloom
than the person uses can leave them unable to open it.

`BLOOM_USER_SETTINGS_FOLDER` is for developers: Bloom then keeps its settings in that folder. A Bloom that lacks that option (6.4.5 does) uses
its normal settings.
