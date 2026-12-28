---
name: many-books
description: "The safe order of work for a job on many Bloom books, a whole collection or a whole book, or for a new version of a book: count, try on a copy, change a few, show, do the rest, check, undo. Not needed for a job on one page."
---

# Many books, or a whole book

[core/what-bloom-does.md](../../core/what-bloom-does.md) says what Bloom rebuilds, renames or restyles in a book, and when. Read it before step 2.

The person may have worked on these books for years, and the Undo of Bloom's Edit tab does not reach a change that was
made to the files. So before the first change, make sure that you can put everything back, and after each change, check what
it did.

`<collection>` is the folder that holds the `.bloomCollection` file. The copies need Git, which came
with Bloom. If `take` does not find it, it says what to tell the person. Change no books until `take` works.

## The order of work

These steps are for a job that covers many books or a whole book, or whose effects spread: layout, page size, styles, pictures.
A job on one page has shorter steps, which you have read. If the job changes nothing (a list, a count, a question), do steps
1, 2 and 11 only.

1. **Say back what you understood, in the person's words**, with what you will leave alone, or talk first:
   [talking-with-the-person.md](../../core/talking-with-the-person.md).
2. **Look before you change.** `node <package>/tools/survey/survey.mjs "<collection>"` gives each book's languages, size, look,
   recordings and pictures, and warns with CAREFUL. Count what the request covers, and sort it: clearly yes, unclear, clearly
   no. Tell the person the numbers, and show one or two of the unclear cases. A request made from memory rarely fits all the
   books, and now is the cheapest time to find out. You are done when you can say how many books and places will change, which
   kinds you will leave, and what Bloom will do to those books afterwards.
3. **Make a new book when the request allows it.** "Make a big book version of this" asks for a new book, and then the
   original cannot be harmed. `tools/copy-book/copy-book.mjs` makes one that has its own identity. The other steps still
   apply.
4. **Rehearse on a scratch copy**, outside the collection, when the change touches layout or many books. There you can
   change everything, have Bloom finish it, and measure, before you ask the person anything.
5. **Lock the books that you are about to change**: `node <package>/tools/bloom/bloom.mjs lock "<book>" ...`. Bloom saves
   what the person typed, and until you run `bloom.mjs refresh` for the book, neither they nor Bloom can change it. In
   the Assistant, the lock also ends with your turn, so lock the book again in the next one. It ends too when the person
   takes the book back: then leave the book alone until they ask you to go on. Without the lock, Bloom writes the open
   book back from memory, over your change, without a warning. If Bloom is closed,
   `lock` says so and you go on, and you ask the person not to open that collection until you are done. If it ends with
   exit code 2, it could not find out, or Bloom is busy, or too old. Do what it says first, and change nothing.
   If `lock` says that another AI is changing the book, leave the book alone and tell the person.
6. **Save a copy of the collection as it is now**, however small the change:

   ```
   node <package>/tools/snapshot/snapshot.mjs take "<collection>" "Before changing the page size"
   ```

   The first time takes about 20 seconds for each gigabyte, and nearly as much disk space as the books. After that it
   takes a second or two. If it lists something as not saved, leave that alone.
7. **Change two or three books that differ**: a simple one, a long one, one with recordings or an unusual layout.
8. **Record what you did, then check it:**

   ```
   node <package>/tools/snapshot/snapshot.mjs done "<collection>" "Changed the page size of three books"
   node <package>/tools/compare/compare-books.mjs "<collection>@<number that take printed>"
   ```

   `done` tells the snapshots that these changes were yours and not the person's. Undoing depends on it. Run it before
   anything else touches the books, and again after Bloom has finished them.
9. **If more books are to follow, show the person, and wait for the answer.** Pictures of before and after are quickest. If they want to look in
   Bloom instead, they can once you have run `refresh`. Lock the book again before you go on.
10. **Do the rest with the same program** ([how to write it](../../core/writing-a-program.md)), **in stages**, and repeat step 8 for each stage, so that you can undo the last stage and
    keep the ones before it. Have Bloom finish the books: `tools/bloom/bloom.mjs finish` lays out pages after a change to panes,
    page size, margins or the shape of a picture. Then check in four ways, since each misses what the others find:
    - `tools/validate/validate-book.mjs`: is each book still one that Bloom can open?
    - `tools/compare/compare-books.mjs`: did only the intended things change? A lost sentence leaves a valid book.
    - `tools/pictures/check-fit.mjs --before` and `page-pictures.mjs --before`: does the text fit, did it come too close
      to a picture, did a picture shrink, and does it look right?
    - `tools/bloom/bloom.mjs check`, when you added a page or a language: would a reader get it?
11. **Report briefly**: what changed, in how many books; what you left and why; the pages that the person should look at
    themselves, the oddest first; and what you could not check. A forecast or a guess is reported as one.

A scratch copy is a copy of the whole collection folder, or of a few books with the `.bloomCollection` file, somewhere
outside Documents/Bloom. Nothing that you do there can harm anyone, and Bloom can finish the books in it with the right
settings.

## Reading the comparison

Before you run it, write down what should have changed and what should not. The summary at the end is there to hold
against that. **Anything that you did not intend is a mistake of yours until you know why it is there.** A book can be
perfectly valid and still have lost a paragraph.

- `--expect-no-text-change`, `--expect-no-picture-change` and `--expect-no-audio-change` make the command exit with 3
  when something changed that must not, and when the pages of a book could not be compared.
  `--expect-only-added-pages` does this for a job that only adds pages. `--summary` leaves out the details of each book.
- Too few changed books is a mistake too. Compare the number with what you announced.
- "Text changed but the recording did not" means that readers will hear the old words. Tell the person which sentences
  those are.
- "Pictures given more or less room" is normal after a layout change.
- Front and back pages under their own heading are Bloom's work, once Bloom has updated the book.
- **It does not see inside picture files.** After a change to pictures, run `tools/pictures/check-credits.mjs` too.

Run the validator before the job as well as after. Many books have old faults, and only the new ones are yours.

## Undoing

```
node <package>/tools/snapshot/snapshot.mjs list "<collection>"
node <package>/tools/snapshot/snapshot.mjs restore "<collection>" <number> --dry-run
node <package>/tools/snapshot/snapshot.mjs restore "<collection>" <number> ["<book>" ...]
```

- `restore` puts back only what `done` recorded as yours. So run `done` first, even for a failed attempt.
- It exits with 2 and changes nothing when the person has edited one of those books since, and says what they changed: text,
  pictures, recordings, styles, pages or settings. Tell them which books those are and ask which version they want. Add
  `--overwrite-later-edits` only on their word. What Bloom does to a book by itself, such as laying out its pages or naming
  its folder after the title, does not count as their edit. For a very old book that Bloom updated for the first time since,
  it can still name Bloom's work as theirs.
- If the person worked on a book while you worked on others, name it in `done` with `--except "<book>"`, so that their
  work is never undone as if it were yours. Do the same with a book that another AI changed meanwhile.
- In Bloom's Assistant, "yours" means the work of this chat. When the person wants the work of an earlier chat undone,
  `list` shows which chat did it: add `--chat <id>` to `restore`. An AI outside of Bloom does the same to undo the work of
  a chat.
- If Bloom was closed while an AI was in the middle of a job, `list` shows a copy from "before a job" and no work done after it,
  and `restore` takes the half-done change for the person's. Compare the book with that copy, tell the person what differs, and
  once they agree, name the book: `restore "<collection>" <number> "<book>" --overwrite-later-edits`.
- It saves the present state first, so an undo can itself be undone.
- Run `bloom.mjs lock` for the books before you put them back, and `bloom.mjs refresh` afterwards.
- The copies are on this computer only, so they are no backup against a lost or broken computer. `snapshot.mjs where
  "<collection>"` gives the folder and its size. They stay until somebody deletes that folder.

## Where to put your own files

Bloom takes a stray folder with a web page in it for a book, and deletes files that no book uses. So put nothing of
yours into the collection.

- **Programs, lists, scratch copies**: a work folder of your own outside it.
- **What the person is to keep** (a word list, a page to print): a folder in Documents with a plain name, such as "Word
  list from Claude". Tell them where it is.
- **Originals that you replaced** (recordings, pictures): a folder named for the book, outside the collection. The saved
  copy has them too.

## Which skill to open

| The person wants | Skill |
| --- | --- |
| another paper or screen size, or landscape in place of portrait | [page-size](../page-size/SKILL.md) |
| a big book, or a paper version of a book made for phones | [big-book](../big-book/SKILL.md) |
| a black and white version of a color book, for printing or copying | [black-and-white](../black-and-white/SKILL.md) |
| the blank strips or empty boxes gone from their pages | [remove-empty-panes](../remove-empty-panes/SKILL.md) |
