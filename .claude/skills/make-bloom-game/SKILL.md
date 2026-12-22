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
Multiple Choice pages or scripts. Start Bloom with the `run-bloom` skill.

**Read `httpPort` from your own `launcherControl.mjs --status --json` before every script**, and never write a number down. When a Bloom stops, another
worktree's Bloom can have its port within seconds, and your script would then drive that one.

Before the first start, and after a branch switch, check that the version in `src/BloomBrowserUI/node_modules/bloom-player/package.json`
is the one in `src/BloomBrowserUI/pnpm-lock.yaml`. Starting Bloom does not install packages. When they differ, do what `traps.md` says under
"The front end's packages are stale". The first setup of a new worktree takes over ten minutes; steps 1 and 2 need no Bloom.

| Beside this file | Read it |
|---|---|
| `page-html.md`: every attribute and class of a game page, and what each setting really does | before you build |
| `example-pages.mjs`: a list of pages for the builder | in step 4 |
| `layouts.md`: layouts that worked, text sizes, crops, gaps in a sentence | when you place things, in step 4 |
| `scripts.md`: a complete script, what it exports, what `host` offers, how to design its page | when step 1 says that a page needs a script |
| `playing-and-tests.md`: bloom-player, `playerShots.mjs`, tests in both repos | at step 5 |
| `REVIEW.md`: what to ask of the screenshots | at step 6 |
| `traps.md`: symptoms seen while driving Bloom, with their causes | as soon as Bloom does something odd |
| `pictures.md`: generating a picture and recording its licence | when the game lacks a picture |

The tools, each explained at its top:

| Tool | What it does |
|---|---|
| `buildPages.mjs` | makes the pages in a running Bloom from a list, and makes them again when the list changes |
| `playTabShots.mjs` | plays every unscripted page wrong and right in Bloom's Play tab, with screenshots |
| `playerShots.mjs` | the same in bloom-player. `example-playMoneyGame.mjs` shows how to play scripted pages with it |
| `languagePlaces.mjs` | finds words that are out of place in a language of the book, and can put them right |
| `bloomGame.mjs` | the helpers for a running Bloom that the others use, for a script of your own |
| `gameCli.mjs` | `verify` reopens the book and compares its pages. Its `add`, `fill` and `play` do less than the tools above |

`example-sumWithTiles.js` is a script with several tasks on a page, which adds pieces; `scripts.md` explains it.
`bowlGameExample.mjs` and `mouseBedExample.mjs` build scripted pages of two books that the skill does not hold: copy their steps.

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
  words do not mention, because only a script can change a number in the page's words from task to task. So the
  Ethiopian Money Game has 18 pages for its 18 amounts.
- **Pages of one quiz or level** name the same `addScoreTo`.
- **Levels** are a menu page with a link to each level's first page. The last page of each level names the menu
  in `goToPageWhenFinished`.
- **Not built, so design around it:** without a script, a number inside a sentence that changes; a gap that moves with its sentence, shuffled pages, more than
  one Wrong screen, values shared between pages, and progress kept between sessions. When the game is no good
  without one, see step 8.
- **Typed answers** need a script that puts an `input` on the page (`scripts.md`, "Typed answers"). That works in bloom-player. In Bloom's Play tab nothing can be typed yet; a fix is being made.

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
- **A wrong answer says so in words.** The Wrong tab carries words for the player. They must be true whether or not another try is left,
  because the same screen shows after the last one: "Not correct.", never "Try again." A lone sad face teaches nothing.
- **A win shows what the player did.** The reward does not cover the last move. This is a real risk on drag
  pages: the template's own Correct and Wrong pictures sit over the middle of the page.
- **Every word has been confirmed by a speaker of its language.** Never write new words in a language with no speaker to confirm them: leave them out, and list in your report what is needed.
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

To make a collection for another language, write `<name>/<name>.bloomCollection` in a new folder under `Documents\Bloom`, as `makeCollectionXml` in
`src/BloomE2E/fixtures/launchBloom.ts` does: `Language1Name`, `Language1Iso639Code` and `DefaultLanguage1FontName`, the same for 2 and 3, `XMatterPack`
`Traditional`, and `SubscriptionCode` `Fake-Pro-009926-2146`. A book with sign language also needs `SignLanguageName` and `SignLanguageIso639Code`.
To change the language in a copy of a collection that Bloom has opened, change its `<Languages>` list too: Bloom reads that list, and then ignores `Language1Iso639Code`.

Bloom starts with the collection that was last open on the machine, which can be another agent's. The tools here open yours first, by
`openBook(httpPort, collectionFile, bookInstanceId)` in `bloomGame.mjs`. In a script of your own, call it before anything else. The id is in the book's `meta.json`.

Bloom deletes every picture that no page uses when it opens a book, and every sound that no page or element
names. So copy new pictures in after the book is open, and put them on a page before it reopens.

## 4. Make the pages

Build in the running Bloom. Edit the `.htm` by hand (the `edit-bloom-book` skill) only for what the editor has no
way to do, and only with Bloom closed.

1. **Write the list of pages**, starting from a copy of `example-pages.mjs`, with the places by `layouts.md`. The top of `buildPages.mjs` explains every key. Keep it with your
   screenshots, outside the repository: it is the source of the pages, and every later change is a change to it.
2. **Build.** `node buildPages.mjs <httpPort> <list>` adds and fills all the pages, at about 10 seconds a page, and says what is missing from the saved book. Run it again with a page's
   name to make that page again. The first page in a newly copied book can fail after two minutes with "Bloom did not add the page": run it again.
3. **Look at the first page of each kind before you build the rest.** The third converter built 17 pages and then rebuilt them all three times, for tiles that were
   too low and words that were off center.
4. **Do by hand what the list cannot say**, with the helpers in `bloomGame.mjs`: a target over a gap in a sentence (`putTargetOnGap`), and ordinary pages.
5. **Link the menu last**, when the game pages have ids (they are in `<list>.ids.json`).
6. **Check every language.** Run `languagePlaces.mjs` on the book's `.htm`.

Done when a build of the whole list prints `ok` for every page and misses nothing in the saved book, and `languagePlaces.mjs` finds nothing.

## 5. Play every page in both players

Play as a person does, with the real mouse. A click with no time between press and release has passed on a page
where every real click did nothing: use `clickCenter`, or `{ delay: g.kPressMs }`.

- **Bloom's Play tab.** `playTabShots.mjs` plays every page that has no script. Next ends play here, because the Play tab turns no pages, and the score
  starts at 0 / 0 on every page.
- **bloom-player.** Follow `playing-and-tests.md`. Only here can you check links, where Next goes, the
  score, and that the player is kept on an unfinished page. A scripted page needs a player new enough to run it: see
  "Where scripts run" in `scripts.md`.

Done when each page has, in each player: a wrong answer, Try Again, a right answer, and every setting that the page
names tried (the last try, Show Answer, Play again, Next). For a script that judges, also try an answer
that is wrong in the way an ordinary check would call right, such as a wrong sum made of the right notes.

## 6. Look at every page

John requires this. Passing tests are not enough: Multiple Choice pages passed every test while their words were
white on white in one theme.

1. Have screenshots of every page **in each player**: at the start, after a wrong answer, after the last one, and after a right answer. The two playing
   tools save them under the same names. Take a level menu too. Keep them outside the repository.
2. Open them and look as a player would. Does anything overlap, get cut off, sit in the wrong place or cover what
   the player did? Can every word and button be read against what is behind it? Are the buttons that
   should show there, and only those?
3. Look at the score strip, the longest language of the book, and a phone-sized window, such as 740 x 360. Look in a light theme and a dark
   one when the page's colors come from the theme, and at the words on Next and Play again in either.
4. Answer the questions of `REVIEW.md` in writing. Then have an agent that did not build the pages answer them from
   the screenshots and the game's one-paragraph description. Whoever built a page reads it knowing what
   each piece is for. Every page that you change because of it is played and looked at again, from a new `.bloompub`.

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

- **`buildPages.mjs` and `playTabShots.mjs` in a running Bloom.** Each is made from a script that built or played 17 pages there. As they are now, the part of
  the builder that fills a page was tried on template pages outside Bloom, and those pages then played right in bloom-player. The part that
  drops items from the palette was not run. If one fails, repair it and report the change: do not write another.
- **`gameCli.mjs verify` on Multiple Choice pages**, and the two scripted examples, against today's `games-2027`.
- **`copyTextToLanguage` and `putTargetOnGap`** in a running Bloom. Each is made from the steps of a build that worked, and was
  tried only on a page outside Bloom.
- **`playRecordingAtTaskStart`, `showResultScreens`, `showAnswerWhenTriesRunOut` and `judgesAnswers: false`** in a real book. Only
  unit tests cover them.
- **Scripts in Bloom Reader and Reading App Builder apps.** Chrome refuses to load a script's module from a `file://` address, so whether
  they run there depends on how the app opens the book.
- **Dragging with a finger** on a phone or tablet.
- **Pages for right-to-left languages.**
