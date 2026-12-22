---
name: make-bloom-game
description: Make a game in a Bloom book - choose the page types, build the pages in a running Bloom, write a game script when no page type can play it, then play and look at every page in Bloom's Play tab and in bloom-player. Use when asked to make, change, test or check a Bloom game page (Multiple Choice, drag, Order Words, scripted), its settings such as tries or a shared score, or a level menu.
argument-hint: "the game to make, and the book or collection to put it in"
---

# Make a Bloom game

You are given a game to make, and you produce a book whose pages the Game tool could have made. Bloom adds
each page from the Games template, and you fill it in through the live editor, so an author can edit the
pages and a translator can translate them.

A game is finished when every page has been played right and wrong in **both players** (Bloom's Play tab and
bloom-player), and you have looked at the screenshots of both.

Work from a BloomDesktop worktree on the `games-2027` branch. `master` has none of the page settings, marks,
Multiple Choice pages or scripts. Start Bloom with the `run-bloom` skill, and take `httpPort` from
`launcherControl.mjs --status --json` every time, because it changes when Bloom restarts.

Before the first start, and after a branch switch, check that the version in `src/BloomBrowserUI/node_modules/bloom-player/package.json`
is the one in `src/BloomBrowserUI/pnpm-lock.yaml`. Starting Bloom does not install packages. When they differ, do what `traps.md` says under
"The front end's packages are stale".

| Beside this file | Read it |
|---|---|
| `page-html.md`: every attribute and class of a game page, and what each setting really does | before you build |
| `layouts.md`: layouts that worked, text sizes, crops, gaps in a sentence | when you place things, in step 4 |
| `scripts.md`: a complete script, what it exports, what `host` offers, how to design its page | when step 1 says that a page needs a script |
| `playing-and-tests.md`: bloom-player, `playerShots.mjs`, tests in both repos | at step 5 |
| `REVIEW.md`: what to ask of the screenshots | at step 6 |
| `traps.md`: symptoms seen while driving Bloom, with their causes | as soon as Bloom does something odd |
| `pictures.md`: generating a picture and recording its licence | when the game lacks a picture |

`bloomGame.mjs` holds the helpers for a running Bloom, and each function's comment says what it does.
`orderWords.mjs` drags the words of an Order Words page, in either player.
`gameCli.mjs` runs `add`, `fill`, `play` and `verify` over a JSON spec, which its header documents;
`example-spec.json` (Multiple Choice) and `example-drag-spec.json` are specs. `bowlGameExample.mjs` and
`mouseBedExample.mjs` build scripted pages of two books that the skill does not hold: copy their steps.

## 1. Choose the pages

John Hatton's first principle: "A game without a script is better than a game with a script." Take the first
row that fits:

| The player | Page |
|---|---|
| chooses one answer or several, or true or false | Multiple Choice with Text, or with Pictures; Choose Word from Image; Choose Image from Word |
| drags each thing to its place | Drag Images to Targets, Drag Images to Words, Drag Sound to Word and the like |
| drags things that fit in any of several places | the same, with one id on all those places and on every piece that fits |
| puts the words of one sentence in order | Order Words |
| puts a number of things in a place ("six beans in the bowl") | a drag page or Custom Game whose target has `data-target-holds` and `data-target-count` |
| drags with rules on what goes where, or sorts freely | the same, with `data-target-accepts` or `data-drop-anywhere` |
| makes an answer that must be worked out (a sum), or plays in a way that none of these does | Custom Game with a script |

- **One task is one page.** The rows of `data-game-tasks` suit only tasks that differ in numbers which the page's
  words do not mention, because a number inside a sentence cannot change from task to task. So the
  Ethiopian Money Game has 18 pages for its 18 amounts.
- **Pages of one quiz or level** name the same `addScoreTo`.
- **Levels** are a menu page with a link to each level's first page. The last page of each level names the menu
  in `goToPageWhenFinished`.
- **Not built, so design around it:** a number inside a sentence, a gap that moves with its sentence, shuffled pages, more than
  one Wrong screen, typed answers, values shared between pages, and progress kept between sessions. When the game is no good
  without one, see step 8.

Done when you have a list of the pages in order, each with its page type, right answer, settings and words in
every language of the book.

## 2. Design each page for the people who meet it

A game that plays correctly can still be a page that no author would understand.

- **The author or translator, on the Start tab.** The Start tab shows the game's first moment as the player will
  see it: the same pieces, places and sizes. It is never a storage area for later sentences or
  shrunken pieces.
- **What shows later has its own tab.** What the player sees after a right answer goes on the Correct tab, and
  after a wrong one on the Wrong tab, each at the place and size where it will appear.
- **The reader where the game does not play** (a PDF, a thumbnail, an old player) gets the Start layout. It must
  read as a sensible page.
- **The player.** Everything can be recognised on a phone, and nothing covers what the player still needs. A
  generated picture matches the book's own art.
- **The page says how to play.** The prompt says whether to tap or to drag, and what.
- **The picture does not give the answer away.** Crop a character out of a place that the player must send it to.
- **Pieces are real.** The page holds enough of them for the task and for a mistake.
- **A wrong answer says what to change.** The Wrong tab carries words for the player ("Count again."). A lone
  sad face teaches nothing.
- **A win shows what the player did.** The reward does not cover the last move. This is a real risk on drag
  pages: the template's own Correct and Wrong pictures sit over the middle of the page.
- **Room for translation.** Each text box holds a text half as long again. Nothing touches the buttons at the
  bottom right.
- **What only a script supplies** (lights, movement, counting) cannot be seen by an author. Say in your report
  what an author could break without knowing.

## 3. Collection and book

Make the book in the collection you were given. **Its Language 1 must be the language that you lay the book out in**, because Bloom
keeps a place for each language's text and draws the one that shows (`page-html.md`, "A place for each language"). John's collections
for this work are in `C:\Users\hatto\OneDrive\Documents\Bloom\`: `Games2027` for English, and `Games2027-es` for Spanish. They have his Pro
subscription, which the Game tool needs. Its code never goes into a repository or a test.

Several agents share these collections. Give your book its own folder, leave the books of others alone, list the books that you added
in your report, and never change the languages of a collection that another agent's Bloom has open. Bloom renames a book's folder after
its title in Language 1, so find the folder again after opening the book.

To make a collection of your own instead, write `<name>.bloomCollection` in a new folder while no Bloom has it
open (copy `makeCollectionXml` in `src/BloomE2E/fixtures/launchBloom.ts`), with
`<SubscriptionCode>Fake-Pro-009926-2146</SubscriptionCode>` and the `XMatterPack` that the book uses.

`openBook(httpPort, collectionFile, bookInstanceId)` in `bloomGame.mjs` opens the collection and the book. The id is
in the book's `meta.json`.

Bloom deletes every picture that no page uses when it opens a book, and every sound that no page or element
names. So copy new pictures in after the book is open, and put them on a page before it reopens.

## 4. Make the pages

Build in the running Bloom. Edit the `.htm` by hand (the `edit-bloom-book` skill) only for what the editor has no
way to do, and only with Bloom closed.

1. **Add.** `gameCli.mjs <httpPort> <spec.json> add` adds each page of the spec after `insertAfterPageId`, and writes its id
   into the spec. `templateIds` in `bloomGame.mjs` names the page types. The first `add` in a newly copied book
   can fail after two minutes with "Bloom did not add the page"; run it again. The page before it can be any page of the book.
2. **Fill.** `fill` can be repeated after any change to the spec. It fills Multiple Choice with Pictures and drag
   pages. For Multiple Choice with Text, Order Words and Custom Game, write your own steps from the helpers, as
   `bowlGameExample.mjs` does: `addItemWithRole`, `setPicture`, `setText`, `setRecording` and `putTargetOnGap` can each be run again.
3. **Place everything yourself**, by `layouts.md`. Template pages keep the template's coordinates whatever the book's page size.
4. **Set the settings and marks** with the Game tool's "Advanced" part, or by setting the attributes on the page in the
   editor (`page-html.md`).
5. **Repeat a finished page** with Duplicate Page (`duplicate` in `bowlGameExample.mjs`) when several pages differ only
   in words or numbers. The copy keeps every setting, so change its `goToPageWhenFinished` too.
6. **Link the menu last**, when the game pages have ids.

Done when the `.htm` on disk has every text, mark and setting that you planned, and `verify` prints
`unchanged after reopen: [ true ]`. The first `verify` of a new page can print `false` only because Bloom put the page's
classes in another order: run it again.

## 5. Play every page in both players

Play as a person does, with the real mouse. A click with no time between press and release has passed on a page
where every real click did nothing: use `clickCenter`, or `{ delay: g.kPressMs }`.

- **Bloom's Play tab.** `gameCli.mjs ... play` plays each page of the spec wrong and right, prints `OK` or `UNEXPECTED`, and
  saves screenshots. It plays Multiple Choice and drag pages only. For Order Words use `orderWords.mjs`, whose header shows how. Next ends
  play here, because the Play tab turns no pages.
- **bloom-player.** Follow `playing-and-tests.md`. Only here can you check links, where Next goes, the
  score, and that the player is kept on an unfinished page. A scripted page needs a player new enough to run it: see
  "Where scripts run" in `scripts.md`.

Done when each page has, in each player: a wrong answer, Try Again, a right answer, and every setting that the page
names tried (the last try, Show Answer, Play again, Next). For a script that judges, also try an answer
that is wrong in the way an ordinary check would call right, such as a wrong sum made of the right notes.

## 6. Look at every page

John requires this. Passing tests are not enough: Multiple Choice pages passed every test while their words were
white on white in one theme.

1. Save four screenshots of every page **in each player**: at the start, after a wrong answer, after a right answer,
   and finished. Take a level menu too. Keep them outside the repository.
2. Open them and look as a player would. Does anything overlap, get cut off, sit in the wrong place or cover what
   the player did? Can every word and button be read against what is behind it? Are the buttons that
   should show there, and only those?
3. Look at the score strip, the longest language of the book, and a phone-sized window, such as 740 x 360. Look in a light theme and a dark
   one when the page's colors come from the theme, and at the words on Next and Play again in either.
4. Answer the questions of `REVIEW.md` in writing. Then have an agent that did not build the pages answer them from
   the screenshots and the game's one-paragraph description. Whoever built a page reads it knowing what
   each piece is for.

Fix what fails, then play and look again. Done when that second reader finds nothing that matters, and your report
has one line per page that says what you saw.

## 7. Add tests

A new kind of page, or a new way of using a setting or mark, gets a test, by `playing-and-tests.md`. A game that only
repeats what a test book already covers needs none.

## 8. When Bloom or bloom-player lacks something

John: "If a game can't be implemented because something is missing in Bloom or Bloom Player, you have my permission
to add it and then just keep going, and then we will review those things later."

- Add it on the `games-2027` branches, never on `master` in either repository. Work on a branch of your own, and
  leave the merge to whoever gave you the work.
- Read what `docs/scripted-games/design.md` says about it. A part marked Proposal or Open is not decided: build the
  smallest thing that fits it, and say what you were unsure of. Prefer a setting or a mark to a script call.
- Code that plays a page goes in bloom-player's `src/shared/`, which Bloom's Play tab also uses. It must run in Chrome 54.
- A new attribute on the page div also needs an entry in `attrsToCopy` (`src/BloomExe/Book/HtmlDom.cs`), and a new mark or
  setting needs a Feature entry in `src/BloomExe/Book/BookStorage.cs`.
- A page that does not use it must play exactly as before, with a test that shows so.
- In bloom-player, only `feat:` and `fix:` commits publish a prerelease.

List each addition in your report under "Added for John to review": what was missing, what you added, where, and what
you were unsure of.

## 9. Report

End with a section "For the skills". This skill is revised after every game, from these reports. Give:

- each thing here that was wrong, with the file and sentence, and what is true;
- each thing you had to find out for yourself, written as an instruction to the next agent;
- which items of "Not yet verified" you settled, and how.

Then give the pages with what you saw on each, the screenshot folders, the books you added, what differs from the
game that was asked for and why, and what you did not check. Stop your Bloom with `launcherControl.mjs --shutdown`.

## Not yet verified

The first agent to meet one of these settles it and reports.

- **`fill`, `play` and `verify` on Multiple Choice pages, and the two scripted examples, against today's `games-2027`.** On
  22 December 2026 all four `gameCli.mjs` commands worked for a drag page in a Bloom built from `master`. Its other
  parts were not run.
- **`setText`, `copyTextToLanguage` and `putTargetOnGap`** in a running Bloom. Each is made from the steps of a build that worked, and was
  tried only on a page outside Bloom.
- **What a page with several rows in `data-game-tasks` looks like.** The money game has one row per page.
- **`playRecordingAtTaskStart`, `showResultScreens`, `showAnswerWhenTriesRunOut` and `judgesAnswers: false`** in a real book. Only
  unit tests cover them.
- **Scripts in Bloom Reader and Reading App Builder apps.** Chrome refuses to load a script's module from a `file://` address, so whether
  they run there depends on how the app opens the book.
- **Dragging with a finger** on a phone or tablet.
- **Pages for right-to-left languages.**
