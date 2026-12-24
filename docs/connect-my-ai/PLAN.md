# Connect my AI (BL-17639): proof of concept

John Hatton and the lead session agreed on this direction in chat on 24 December 2026. It
replaces the direction in the original brief (a sparkle in Bloom, a one-time code and three
permissions), which was designed for an AI that does everything through Bloom.

## What we are trying to find out

In a year, many people will work with an AI partner beside their desktop apps. The Bloom team has
spent a year teaching Claude to drive Bloom for development. This experiment asks how to package
that knowledge so that an advanced Bloom user, with a Claude subscription and a Claude desktop app
that can run commands (Claude Code, or the Code tab of Claude Desktop), can get real work done on
their own books. Other AI services come later.

The user has an installed Bloom. They have no git knowledge, no build and no command line habits.

## The scenarios, in John's words

- "I have all these empty divs in my 400 books, remove them." Bloom once needed an empty origami
  pane between a picture and text to make space. It no longer does. A person spent most of a year
  removing them by hand.
- "Go through all my books and create a word list and look for possible misspellings."
- "Read through this book and add a page with comprehension questions written in French", though
  the book is in a local language.
- "Take these ten nice, colorfully illustrated books and make me simple black and white ones that
  will look good on a printer."
- "Make a 'big book' version of this book that was originally designed for viewing on phones."
- "The quality of this book is really poor because it's a bunch of old scans. Make it look clean
  and crisp." The AI should know that Bloom has an AI image editor without being told.
- "The voice for Myra is supposed to be a little girl, but it sounds like an adult woman. Use my
  ElevenLabs key to replace her voice." A voice changer that works on the recording keeps the
  pronunciation and the timing; text to speech would not.
- "Let's add some comprehension games to this book", and "make the girl wave at the player" in a
  scripted game. These two need the games-2027 branch, so they are outside this proof of concept.

## What the proof of concept contains

Everything the user's Claude needs is in one folder, `connect-my-ai/` at the repo root, so that it
can ship with Bloom and match that Bloom's version:

- `SKILL.md`: the entry point that Claude reads first.
- `format/`: what a Bloom book is on disk. It starts from the 14 pages in
  `D:/BloomBridge/docs/bloom-format`.
- `know-how/`: which method fits which request, what goes wrong, and what to check before calling
  a job done.
- `tools/`: scripts that Claude runs.
  - A validator that says whether a book is a well-formed Bloom book. It combines the validator in
    `D:/BloomBridge/packages/lib/src/validate` with `.claude/skills/edit-bloom-book/validateBloomBook.mjs`.
  - A comparison tool that says what a job changed in a book's text, pictures and recordings, so
    that a valid but damaged book is caught.
  - A way to hand a book to the running Bloom to finish, as BloomBridge does with
    `external/process-book`.

Safety comes from an instruction, with no change to Bloom: Claude takes a Git snapshot before it
changes anything and after each stage, with Git's own folder kept outside the collection. Claude
tries a change on two or three books and shows them before doing the rest, makes a new book when
the request allows it, and leaves uploads and Team Collection check-ins until the person has looked.

## The question the experiment must answer

An AI can act on the Bloom world in at least these ways: the CDP port of Bloom's WebView2, Bloom's
HTTP API, direct changes to the files, `Bloom.exe` command-line verbs, a command line for
bloomlibrary.org, an MCP server, and skills. A key outcome is a principled way to decide which to
use for a given job, and which ones the team should invest in. `WAYS-TO-ACT.md` in this folder
will hold the answer, with the evidence from running the scenarios.

## How it is tested

An agent that has only `connect-my-ai/` and a request in a user's words plays the user's Claude,
on copies of real books under `D:/connect-my-ai-poc/`. What it gets wrong is fixed in the package,
and a fresh agent tries again. No money is spent: the image scenario uses the AI image editor's
free dummy model, and the voice scenario is written up but not run.

## Limits

- Nothing merges to `master` until John says that `master` is open for 6.7.
- A real undo system inside Bloom is outside this effort.
- The original repo `D:/BloomBridge` is read, never changed.
