# Files, Bloom, or the person?

> **Waiting for evidence.** The Bloom team is still measuring these ways of working. Until that is finished, this page rests on
> Bloom's source, the format pages, trials of direct file changes, and the first few trials with a running Bloom.

A job usually has parts, and each part has its own best way. Removing blank panes is a change to files, then a layout pass by
Bloom, then a look by the person. Choose for each part by asking: **who knows how to do this correctly?**

| Part of the job | Way | Why |
| --- | --- | --- |
| Reading, counting, searching | Read the files | Bloom need not even be running, and 400 books take seconds |
| The same exact change in many places | Change the files with a program, then validate and compare | You can test it, repeat it, show what it did, and undo it |
| Anything measured on the real page: where a picture sits in its frame, whether text fits, where speech bubbles go | Bloom | Only Bloom's own page code computes it as Bloom does |
| Front and back pages, page numbers, sides, `meta.json`, the CSS files | Leave out. Bloom makes them again | Your version is overwritten |
| Changes to the collection's settings, a book's languages, a subscription | The person, in Bloom | Bloom keeps these in memory and checks them |
| Recording, choosing among results, judging language and looks | The person | It is their voice, their readers and their name on the book |
| One small change to one book, while the person is sitting there | Often the person | "Click the picture and choose Change Image" is quicker and safer than a program |

## Changing files

This is the main way, and for text, pictures and removed panes it works well. See [writing-the-program.md](writing-the-program.md).

**Bloom must not have the book open.** It holds the open book in memory and saves the whole of it, over your change and without a
warning. The simplest is for the person to close Bloom. If Bloom is needed, let it be on the Collection tab with another book selected.
The collection list may show an old title or thumbnail until Bloom opens the collection again.

## Handing the result to Bloom

Bloom measures pages in a browser and stores the results in pixels. After you change the page size, the panes or the shape of a
picture, those numbers are wrong, and a picture may be too small for its place or off to one side. What to do depends on the version:

- **Bloom 6.5 and later: "Update Book".** The person goes to the Collection tab, right-clicks the book, and chooses **More > Update Book**.
  Bloom rebuilds the front and back pages and lays out every page. If any page fails, Bloom saves none of the new page layouts and
  says so. For a few books this is the right way.
- **Bloom 6.5 and later: asking the running Bloom** to do the same (`external/process-book`). A tool for this is planned at
  `tools/bloom/`; if the folder is there, read its README. Bloom refuses unless it is on the Collection tab, refuses in a Team
  Collection, and does one book at a time. A progress window covers Bloom meanwhile, so warn the person. A book of 16
  pages took 10 seconds in a trial, so 400 books take an hour or more: work in stages. It may rename the folder to match the book's title, so
  use the path that it reports.
- **Bloom 6.4 and earlier: the person opens each page** of the book in the Edit tab. "Update Book" exists there too, but it does not
  lay out the pages again. For many books this is not reasonable: say so before you begin, and suggest a newer Bloom.
- **Bloom does it by itself later.** In 6.5 and later, `<meta name="pageLayoutUpdateLevel" content="-1">` in a book's head tells Bloom
  to lay the pages out before the person next edits the book. **Set it whenever you change layout and do not have Bloom finish at once.** Without it, a book that
  Bloom has laid out before says that it is up to date. In a trial, Bloom then corrected only the pages that the person happened to open; with it, Bloom corrected
  every page as soon as the book was opened in the Edit tab. (Tried with a page size change, in a build newer than 6.5.)

Books with `maintenanceLevel` below 7 in the head have pictures without stored pixel positions, so removing panes from
them leaves nothing out of date. Text and bubbles over pictures are the exception. Bloom converts such a book when it updates it.

**Hand over a book only after it validates without errors.** Bloom answers a broken book by putting back its own older copy, and then your
work is gone. After Bloom is done, compare again: its changes are then mixed with yours. Expect new front and back pages, and nothing else.

## Bloom's command line

`Bloom.exe` in the install folder also takes commands, without a window. They were written for the team's own services, so use them with care:

- `createArtifacts` makes a BloomPUB or ePUB from a book, given `--bookPath` and `--collectionPath`. Work on a copy: it updates the book first.
- `hydrate` updates a book, with a page size if you give one. **Do not use it on the person's own books.** It knows only what you
  pass, so it leaves out the collection's branding and fonts, and it locks the book's name.
- `changeLayout` gives **every page of every book** in a collection one layout. That is almost never what was asked.
- `upload` puts books on bloomlibrary.org. See [team-collections-and-uploading.md](team-collections-and-uploading.md).

## Driving Bloom's windows

Some things exist only as a window: the AI Image Editor, recording, game set-up. Until `tools/bloom/` offers more, guide the person through them
a step at a time: which tab, which button, what they should see. If you have a tool that can click in other programs, use it only
with the person watching, since a wrong click in the Edit tab is saved as they leave the page.

## Before you call it done

- Nothing that you changed is waiting for Bloom, or the person knows which books are and what to do.
- You ran the validator and the comparison **after** Bloom's part, not only after yours.
