# Trying something with a user's problem book

Use this to reproduce a user's problem, or to prove a workaround, on the book that Report a Problem
uploaded for a card. `openBloom.mjs BL-12345` downloads the book with the user's `.bloomCollection`,
so their subscription and languages apply, and opens a copy. "Explore in an open Bloom" in
`SKILL.md` says how to drive it.

- **Reproduce the problem first.** After each step, look at what the UI shows, the relevant HTML
  attributes, and the files on disk.
- **Try every likely action**, not only the one that the code suggests, each on a fresh book.
- **Pick pages by their position** in `getPages`. The captions are template names, not page numbers.
- The book is the user's own work, so never commit it. `--stop` deletes the copy; the download
  stays in `%TEMP%\bloom-open\problem-books`.

## Check the version that the user has

Something that works on master can fail, or do harm, in the user's version. Compare the code
involved with that version's branch (`git show origin/Version6.4:<path>`). When it differs, test
with the older logic in one of these ways, and report which one you used:

- **Put the older logic into the working tree for one run**, then restore the file. This suits a
  small front-end difference. Open with `--vite-port 5173`, so that Bloom uses the working tree.
- **Run the installed release.** Versions without `--user-settings-folder` (6.4 is one) use the
  developer's real settings, so ask the developer first. Then:
  1. Make sure that no Bloom of that version is running.
  2. Back up `%LOCALAPPDATA%\SIL\Bloom\<version>\user.config` (such as `6.4.5.0`) and
     `%LOCALAPPDATA%\SIL\Bloom\Registration.json`. An internal, beta or alpha release uses the
     folder named for its channel, such as `SIL\BloomBeta`.
  3. Start its `Bloom.exe` with the path of a copied `.bloomCollection` and `--automation`, with
     `FEEDBACK=off` in its environment so that it sends no analytics.
  4. After it has exited, put both files back. Bloom saves its settings as it exits, so a restore
     before then is overwritten.

  Restoring the files does not undo an update: a release whose automatic updates are on can
  update itself while it runs.
