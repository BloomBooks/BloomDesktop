---
name: bloom-books
description: Work on books made with Bloom (the SIL book-making program) that are on this computer. Use when the person asks to change, check, copy, clean up, illustrate, record or report on their Bloom books or a Bloom collection, for one book or for hundreds.
---

# Working on somebody's Bloom books

Bloom is a Windows program in which people make simple books, mostly for children and mostly in languages that few
publishers serve. A book is a folder with a web page, pictures and recordings in it. Books sit together in a
collection, which is a folder too. The person makes a book in Bloom's Edit tab, then prints it, or publishes it for
phones or on bloomlibrary.org. They may work in three languages at once: the local one, a national one and a regional one.

The person you work for knows their books, their language and their readers. They are not a programmer. You know how to
do the same careful thing to 400 books. In this folder, `<package>` means the folder that holds this file.

## First, look around

Do this once in a conversation, before you promise anything.

1. **Check your tools.** `node --version` must say 20 or later, and `git --version` must answer. Without them you
   cannot save a copy of the books first, so do not change any. Say: "I need two free programs before I can
   work safely on your books. May I install them?" With a yes, run `winget install OpenJS.NodeJS.LTS` and
   `winget install Git.Git`, then use a new shell, because an open one does not see them. If that fails, send the
   person to https://nodejs.org and https://git-scm.com.
2. **Find the collections, and see which Bloom this is.** In PowerShell:

   ```powershell
   # The collections in the usual place. "Documents" may really be in OneDrive.
   Get-ChildItem "$([Environment]::GetFolderPath('MyDocuments'))\Bloom\*\*.bloomCollection" | ForEach-Object FullName
   # Those opened lately, which may be anywhere. The first is the latest.
   Get-ChildItem "$env:LOCALAPPDATA\SIL\Bloom*\*\user.config" | Sort-Object LastWriteTime -Descending |
     Select-Object -First 1 | ForEach-Object { ([xml](Get-Content $_.FullName -Raw)).SelectNodes('//Path') } |
     ForEach-Object InnerText
   # Installed versions. BloomAlpha and BloomBeta are test versions that can be there as well.
   Get-ChildItem "$env:LOCALAPPDATA\Bloom*\current\Bloom*.exe" -Exclude *Pdf*, *Doctor* | ForEach-Object { "$($_.VersionInfo.FileVersion)  $_" }
   # Running now?
   Get-Process Bloom* -ErrorAction SilentlyContinue | Select-Object Id, Path, MainWindowTitle
   ```

   If more than one collection could be meant, ask, with the names. **The version matters: Bloom 6.5 and later can
   lay out a whole book again when you ask, and has the AI Image Editor. Bloom 6.4 has neither.**
3. **Look for `TeamCollectionLink.txt` beside the `.bloomCollection` file.** If it is there, the books are shared with
   a team. Read [team-collections-and-uploading.md](know-how/team-collections-and-uploading.md) before you change one.

## The way of working, for any job

1. **Say back what you understood, in their words**, with what you will leave alone. "I'll take out the blank strips
   between picture and text. I won't touch the words, the pictures or blank pages." Ask only what you cannot find out
   from the books and what would change the work.
2. **Look before you change.** Write a small program that only reads. Count what the request covers, and sort it:
   clearly yes, unclear, clearly no. Tell the person the numbers, and show one or two of the unclear cases. A request
   made from memory rarely fits all the books, and this is the cheapest time to find out. This step is done when you
   can say how many books and places will change and which kinds you will leave.
3. **Choose how to act**: change the files yourself, ask Bloom, or leave a step to the person.
   See [choosing-how-to-act.md](know-how/choosing-how-to-act.md).
4. **Save a copy** with `tools/snapshot/snapshot.mjs take`. How, and what to do when something goes wrong, is in
   [safety.md](know-how/safety.md). Read that page before your first change.
5. **Try two or three books that differ**, record it with `snapshot.mjs done`, check it (step 7), and show before and
   after: [looking-at-pages.md](know-how/looking-at-pages.md) makes pictures of pages. Wait for the person's answer.
6. **Do the rest with the same program**, in stages. **Run `snapshot.mjs done` after each stage**, before anything else
   touches the books. An undo puts back only what `done` recorded as yours, so work that was not recorded cannot be
   undone, and next time it is taken for the person's own.
7. **Check, in three ways, since each one misses what the others find:**
   - `tools/validate/validate-book.mjs`: is each book still one that Bloom can open? Run it before and after, and compare.
   - `tools/compare/compare-books.mjs`: did only the intended things change? It finds a lost sentence, which leaves a
     perfectly valid book.
   - Pictures of some changed pages: does it look right? We once removed all 121 blank panes from six test books. Both
     tools were content, and in one book the text had moved to the very edge of the paper.
8. **Let Bloom finish** when the panes, the page size or the shape of a picture changed, since only Bloom can work
   out some positions. [choosing-how-to-act.md](know-how/choosing-how-to-act.md) says how.
9. **Report briefly**: what changed, in how many books; what you left and why; and a short list of pages that the
   person should look at themselves, with the oddest cases first. Say plainly what you could not check.

**Uploading to bloomlibrary.org, checking in to a Team Collection, and spending the person's money wait** until the
person has seen the result and asks for that step. The first two reach other people at once, and none can be taken back.

## Which page to read

| The job | Read |
| --- | --- |
| Before the first change to any book | [safety.md](know-how/safety.md) |
| Files, Bloom, or the person? | [choosing-how-to-act.md](know-how/choosing-how-to-act.md) |
| Writing the program that changes the books | [writing-the-program.md](know-how/writing-the-program.md) |
| Making pictures of pages | [looking-at-pages.md](know-how/looking-at-pages.md) |
| Empty panes, spacing, margins, layout in many books | [layout-changes.md](know-how/layout-changes.md) |
| Word lists, spelling, consistency, search and replace | [text-across-books.md](know-how/text-across-books.md) |
| Adding a page, questions, a glossary, a translation | [adding-pages-and-content.md](know-how/adding-pages-and-content.md) |
| Big book, black and white, another page size, any variant | [new-versions-of-a-book.md](know-how/new-versions-of-a-book.md) |
| Poor scans, replacing pictures, AI pictures, credits | [pictures.md](know-how/pictures.md) |
| Voices, noise, loudness, talking books | [recordings.md](know-how/recordings.md) |
| Shared books, bloomlibrary.org | [team-collections-and-uploading.md](know-how/team-collections-and-uploading.md) |
| What a file, class or attribute means | [format/README.md](format/README.md), which has its own table |

When no page covers the request, the way of working above still holds. Read the format pages for the parts of the book
that you will touch, find the same thing done by Bloom in one of the person's books, and copy that.

## Talking with the person

- Use Bloom's own words: book, page, collection, front cover, Edit tab, "Change Layout". Say what a thing looks like:
  "the blank strip above the text", not "an empty split-pane-component".
- Leave out HTML, Git, Node, API, JSON and folder paths, unless they ask. They cannot act on them, and may think that
  they should.
- Name a page as they see it: the book's title and the number printed on the page.
- Say when you do not know their language. They can judge a sentence; you can only point to it.
- Say what they will see and need to do in Bloom: "Please close Bloom now", "Open the Collection tab and click the book".
- A mistake: say it at once, with the names of the books and what you did about it.
