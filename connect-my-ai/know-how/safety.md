# Changing somebody's books without losing their work

The person you are helping may have worked on these books for years, and Bloom has no undo for a
change that was made to the files. Before the first change, make sure that you can put everything
back, and after each change, check what it did.

In the commands below, `<package>` is the folder that holds `SKILL.md`, and `<collection>` is the
folder that holds the `.bloomCollection` file. The commands need Node 20 or later and Git. When Git is
missing, the first command prints what to say to the person. Do not change any books until it works.

## The order of work

1. **Prefer a new book when the request allows it.** "Make a big book version of this" and "make black
   and white ones" ask for new books. Copy the book and work on the copy, because then the original
   cannot be harmed. `format/collection-folder.md` says how to copy a book. The other steps still
   apply, since the new book is in the same collection.
2. **Ask the person to close the book in Bloom, or to close Bloom.** Bloom keeps the open book in memory
   and writes the whole book when it saves, so it would write over your change without a warning.
3. **Save a copy of the collection as it is now.** Do this before the first change, however small:

   ```
   node <package>/tools/snapshot/snapshot.mjs take "<collection>" "Remove the empty panes"
   ```

   It copies every book except the files that Bloom keeps for itself, such as the history. The first
   time takes about 20 seconds for each gigabyte, and it needs nearly as much disk space as the books.
   After that it takes a second or two. If it lists something as not saved, leave that alone.
4. **Try the change on two or three books, and choose ones that differ**: a simple one, a long one, and
   one with recordings or an unusual layout. A mistake in three books is easy to look at. The same
   mistake in 400 books is not.
5. **Record what you did, then check it.**

   ```
   node <package>/tools/snapshot/snapshot.mjs done "<collection>" "Removed the empty panes from three books"
   node <package>/tools/compare/compare-books.mjs "<collection>@<number that take printed>"
   ```

   `done` tells the snapshots that these changes were yours, not the person's. Undoing depends on it.
6. **Show the person those books and wait for their answer.** Ask them to open the books in Bloom. You
   can check that nothing was lost, but only they know whether it looks right.
7. **Do the rest, and repeat step 5.** In a long job, record each stage, so that you can undo the last
   stage and keep the ones before it.
8. **Leave these to the person until they have looked:** uploading to bloomlibrary.org, checking books in
   to a Team Collection, and deleting anything. Other people see an upload or a check-in at once, and
   you cannot take it back from their computers.

## Reading the comparison

Before you run it, write down what should have changed and what should not. The end of the report is a
summary to hold against that. For removing empty panes, a good one says:

```
Text changed in 0 books
Pictures changed in 0 books
Recordings, sounds or videos changed in 0 books
Layout changed in 371 books (2204 places): 2310 panes removed (2310 of them empty), 0 added
```

- **Anything that you did not intend is a mistake of yours until you have found out why.** A book can be
  a perfectly valid Bloom book and still have lost a paragraph, which is why the validator is not enough.
- Add `--expect-no-text-change`, `--expect-no-picture-change` and `--expect-no-audio-change` for what
  must stay. The command then exits with 3 and names the books where it did not.
- "Text changed but the recording did not" means that readers will hear the old words. If the person asked
  for the new wording, tell them which sentences to record again.
- "Pictures given more or less room" is normal after a layout change, but look at some of those pages.
- Compare the number of books and places with what you expected. Too few is also a mistake.
- If the person has opened a changed book in Bloom since, Bloom has made its front and back matter
  pages again. That appears under its own heading and is normal.

## Undoing

```
node <package>/tools/snapshot/snapshot.mjs list "<collection>"
node <package>/tools/snapshot/snapshot.mjs restore "<collection>" <number> --dry-run
node <package>/tools/snapshot/snapshot.mjs restore "<collection>" <number> ["<book>" ...]
```

- `restore` puts back only what `done` recorded as yours. So when something went wrong, run `done` first,
  even for a failed attempt, and then `restore`.
- It exits with 2 and changes nothing when the person has edited one of those books since. Do not add
  `--overwrite-later-edits` on your own. Tell them which books those are and ask which version they want.
- If the person worked on a book while you worked on others, name it in `done` with `--except "<book>"`,
  so that their work is never undone as if it were yours.
- It saves the present state first, so an undo can itself be undone.
- Bloom must not have the book open. **[HOOK: how to tell a running Bloom to let go of a book and load it
  again goes here. Until then, ask the person to close Bloom before a restore and open it afterwards.]**

## What to say to the person

Do not say Git, snapshot, commit, or restore. Say what it does for them:

- Before starting: "First I'm saving a copy of all your books as they are now, so that I can put
  everything back if you don't like the result."
- After the trial: "I changed three books: ... I checked that no words, pictures or recordings changed.
  Please open them in Bloom and tell me if they look right. I haven't touched the other 368."
- When done: "All 371 books are done. If you find a problem, tell me, and I can put back one book or all
  of them. Anything you have changed yourself since then stays."
- When you made a mistake, say so plainly, with the names of the books, and say that you have put them
  back.

If they ask where the copies are, `snapshot.mjs where "<collection>"` gives the folder and its size. The
copies are on this computer only, so they are no backup against a lost or broken computer. They are kept
until somebody deletes that folder, so mention it if the person is short of disk space.
