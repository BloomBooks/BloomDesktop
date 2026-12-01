---
name: replace-book-font
description: Replace a font in books already published on Bloom Library (e.g. Comic Sans MS → Comic Relief) and re-upload them over their existing records as a moderator, keeping each book's original uploader. Use when the harvester refuses a font ("InvalidFont", no BloomPub/ePUB because of a font) or when asked to change the font of published books.
argument-hint: "the font to replace, the replacement font, and the Bloom Library book ids"
---

# Replace a font in published books

The harvester makes no BloomPub or ePUB for a book whose font it lacks or whose license forbids
embedding (Comic Sans MS, Arial, Calibri, Times New Roman, Cambria, Nirmala UI). This skill swaps
such a font for an open one in each book and re-uploads the book over its library record. The font
name is rewritten in the two files where Bloom keeps a font choice; Bloom Desktop does the rest:
it regenerates its stylesheets, brings the book up to date, measures overflow, and uploads. The
developer running it is a Bloom Library moderator.

Scripts are in this folder; run them with `node`. They read Bloom Library (Parse and S3) without
writing to it; every write to the library goes through Bloom's own Upload. The `bloomPage.mjs`
commands run inside the Bloom page over CDP, so they call Bloom's own API the way its UI does
(never send a request to a live Bloom just to see whether an endpoint exists: an unknown endpoint
raises an error dialog on the developer's screen).

## Gates

The developer decides at each gate; ask with your question tool and wait.

- **Permission.** A book adapted from a publisher's work (the survey's `original` column, e.g.
  "Bible for Children, Inc.") is changed only once the developer says that publisher has agreed.
- **First book.** Nothing is uploaded until the developer has seen the first book's before/after
  pages and diff and said go.
- **Batch.** After the first upload, report it and get a go before the rest.
- **Sign-in.** The developer signs in to Bloom Library in Bloom. Never ask for a password or token.

## Steps

1. **Survey.** `node survey.mjs --font "<old font>" --out <work dir> <ids…>` saves each book's
   current upload under `<work dir>/<id>/original` and prints one line per book: uploader, harvest
   state, branding, the publisher behind an adaptation, and where the font is named:
   - `collection=L1=es`: the collection's language font, from the collection settings uploaded
     with the book.
   - `userModifiedStyles=N`: rules the Format dialog wrote into the .htm.
   - `defaultLangStyles` follows the collection font; Bloom regenerates it.
   - `inline`, `other`, or `NO SETTINGS FILE`: this skill has no route for these yet; list the
     book for a person.
   Done when every id has a line and the developer has said which books pass the permission gate.
2. **Machine.** The replacement font is installed for this Windows user, so Bloom renders the
   pages in it and the overflow check measures the real text: download the font files (Google Fonts repository,
   `ofl/<family>/`), copy them to `%LOCALAPPDATA%\Microsoft\Windows\Fonts`, and add one
   `HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts` value per file
   (`"<Family> (TrueType)"` / `"<Family> Bold (TrueType)"` → the file path). Done when
   `System.Drawing.Text.InstalledFontCollection` lists the family. The Bloom for the job is the one
   the developer names, running (run-bloom); it must have `process-book`'s `reportOverflow` (6.5
   or later). The collections go in Bloom's own collections folder,
   `[Environment]::GetFolderPath('MyDocuments')\Bloom`, where download-for-edit puts them.
3. **Collection and before state.** `node makeCollection.mjs <work dir> <id> <collections dir>`
   builds from the saved upload exactly the collection Bloom's "download for editing" makes (the
   book, its uploaded collection settings as the `.bloomCollection`, `downloadForEdit.json`), and
   a "Font swap placeholder" collection beside it. It records the path in `<work dir>/<id>/collection.txt`.
   `<bookId>` below is the survey's `bookInstanceId`. Then:
   - `bloomPage.mjs <cdpPort> open-collection <.bloomCollection>`, then `select-book <bookId>`.
     Selecting runs Bloom's usual update of the book.
   - `font-rows` → `before-fonts.json`.
   - `process-book <bookId>` → `before-overflow.json`. This brings every page up to date (and
     saves it, as editing would), then lists each text box the editor would mark as overflowing.
4. **Change the font.** `open-collection` the placeholder, so Bloom lets go of the book's
   collection, and copy the collection folder as `<work dir>/<id>/opened`: the baseline for the
   font change alone. Then `node replaceFont.mjs <collection folder> "<old font>" "<new font>"`
   rewrites the language fonts in the `.bloomCollection` and the font-family values in each book's
   `userModifiedStyles`. `open-collection` the book's collection again and `select-book`: Bloom
   regenerates `defaultLangStyles.css` from the new collection font. Run `replaceFont.mjs` once
   more; done when it says no file names the old font (`*.bak` files are never uploaded and not
   counted). Anything it lists that you cannot explain: stop and report.
5. **Check.** With the book selected, `font-rows` and `process-book` again → `after-*`.
   The book is *clean* when every `after-overflow` entry also appears in `before-overflow` (same
   page, kind, lang and style) and the font rows differ only by the font name. A book that is not
   clean is skipped and listed for a person.
6. **Review.** `node bookDiff.mjs <original .htm> <current .htm>` lists what the upload would
   change, by meaning. Separate the font change from what Bloom did by opening the book (compare
   `opened` with the current folder): typically a new Generator and maintenanceLevel, images
   wrapped in canvas elements, the back-cover QR badge, inline font sizes on text groups. Screenshot
   each page that `font-rows` shows using the font (Edit tab, `bloomPage.mjs shot`), before and after.
   For the first book, put the pairs and the diff in front of the developer and wait at the gate.
7. **Upload.** Publish tab → Bloom Library; the developer signs in. Bloom finds the existing record
   by bookInstanceId and asks "Is this an update of your existing book?": choose "Yes, I want to
   update this book", leave **"Change the official uploader to …" unchecked**, then upload.
   Then `node libraryStatus.mjs <work dir>/survey.json <id>`: it exits 1 if the uploader changed.
   The upload sets `harvestState` to `Updated`; rerun later until it reads `Done` or `Failed`, and
   record whether the font error is gone from `harvestLog` and a BloomPub/ePUB was made.
8. **Record.** Keep a table per book: id, title, what changed, overflow before/after, uploaded or
   skipped and why, harvest result. Then draft a note per uploader (for the librarian to send):
   their own copy still uses the old font, so their next upload from it brings the problem back;
   they should set the new font in their collection's Settings (and in any Format-dialog style).

## Why the uploader stays

`uploadCollisionDlg.tsx` sends `libraryPublish/upload` unless the change-uploader box is ticked
(then `uploadWithNewUploader`); `LibraryPublishApi.HandleUpload` passes that on as `changeUploader`,
and `BloomLibraryBookApiClient.FinishBookUpload` sends it as `becomeUploader`. The server
(`bloom-azure-functions/books/uploadFinish.ts`) deletes any uploader from the metadata and sets a new
one only when `becomeUploader === true`. Bloom's command-line `upload` cannot do this job: it only
updates books the signed-in user uploaded and refuses others as an id collision.

## Traps

- Call `process-book` with the book's `id` for a book in the open collection. With `path`, Bloom
  renames the folder to match the title but the Collection tab keeps the old one, and selecting the
  book then fails with a NullReferenceException in `collections/selected-book`.
- Change a collection font by writing the `.bloomCollection` while another collection is open.
  `settings/setFontForLanguage` and `collectionSettings/changeLanguage` only feed the open Settings
  dialog; with no dialog they do nothing.
- Keep collections in Bloom's collections folder. A deeper folder (a temp or scratch folder) gives
  Bloom paths longer than it accepts: a "Bloom had a problem … path that was too long" dialog, and
  every API call behind it waits.
- Judge overflow from `process-book`'s report, not by stepping through the Edit tab: the editor
  marks overflow on a one-second timer, so a page read too soon looks clean.
- Windows PowerShell 5.1 turns a curly apostrophe (’) in an argument into a straight one; pass such
  paths from Git Bash or pwsh.
- A Parse query with a long `$in` list fails as a GET (404); `library.mjs` posts it with
  `_method: "GET"`.
