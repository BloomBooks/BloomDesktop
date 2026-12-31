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

Work from a BloomDesktop worktree on the `games-2027` branch, because `master` has none of the page settings, marks,
Multiple Choice pages or scripts. The first setup of a new worktree takes over ten minutes. Start it now if you need it: steps 1 and 2 need no Bloom.

These files are beside this one, and each step says when to read them.

| File | What it holds |
|---|---|
| `page-html.md` | every attribute and class of a game page, what each setting really does, and puzzle pieces: a picture with a knob, and its name with a notch |
| `layouts.md` | layouts that worked, text sizes, crops, gaps in a sentence, a closing page |
| `scripts.md` | how to write a game script, and what Bloom offers it |
| `playing-and-tests.md` | how to get bloom-player and the published book, and how to write tests in both repositories |
| `REVIEW.md` | what to ask of the screenshots |
| `traps.md` | symptoms seen while driving Bloom, with their causes. Search it as soon as something odd happens |

## 1. Choose the pages

John Hatton's first principle: "A game without a script is better than a game with a script." Take the first
row that fits:

| The player | Page |
|---|---|
| chooses one answer or several, or true or false | Multiple Choice with Text, or with Pictures; Choose Word from Image; Choose Image from Word |
| drags each thing to its place | Drag Images to Targets, Drag Images to Words, Drag Sound to Word and the like |
| drags things that fit in any of several places | the same, with one id on all those places and on every piece that fits |
| puts words, syllables or letters in order | Order Words |
| puts a number of things in a place ("six beans in the bowl") | a drag page or Custom Game whose target has `data-target-holds` and `data-target-count` |
| drags with rules on what goes where, or sorts freely | the same, with `data-target-accepts` or `data-drop-anywhere` |
| moves a tool, such as a ruler, to find the answer | Multiple Choice, with a piece that has `data-drop-anywhere` and no target |
| makes an answer that must be worked out (a sum), types an answer, or plays in a way that none of these does | Custom Game with a script |

- **One task is one page.** The rows of `data-game-tasks` suit only tasks that differ in numbers which the page's
  words do not mention, because only a script can change a number in the page's words from task to task. So the
  Ethiopian Money Game has 18 pages for its 18 amounts.
- **Pages of one quiz or level** name the same `addScoreTo`.
- **Levels** are a menu page with a link to each level's first page. The last page of each level names the menu
  in `goToPageWhenFinished`.
- **Not built, so design around it:** a gap that moves with its sentence, shuffled pages, more than one Wrong screen,
  values shared between pages, and progress kept between sessions. When the game is no good without one, see step 8.

Done when you have a list of the pages in order, each with its page type, right answer, settings and words in
every language of the book.

## 2. Design each page for the people who meet it

**Do the players read yet?** A game about counting or first letters is for children who do not know what "Menu" means. Go through every word with
`assistant-skills/skills/games/few-words.md`: keep the words that the game teaches, and use pictures for those that run it.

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
- **A wrong answer says so in words**, which must be true whether or not another try is left, because the same screen shows after
  the last one: "Not correct.", never "Try again." The Try Again button says when there is a try. A lone sad face teaches nothing.
- **A win shows what the player did.** The reward does not cover the last move. This is a real risk on drag
  pages: the template's own Correct and Wrong pictures sit over the middle of the page.
- **Every word has been confirmed by a speaker of its language.** Never write new words in a language with no speaker to confirm
  them: leave them out, and list in your report what is needed.
- **Room for translation.** Each text box holds a text half as long again. Nothing touches the buttons at the bottom right.
- **What only a script supplies** (lights, movement, counting) cannot be seen by an author. Say in your report
  what an author could break without knowing.

**Never change or add a copyright, licence or credit** of a picture, sound or video that you were given. A picture that you cut from one carries its credit unchanged. A game that you write from nothing can need a new
picture: `genImage.mjs` makes one in the style of the book's art (`pictures.md`). A conversion of an existing game never does.

## 3. Start Bloom, and open the book

1. **Check the packages.** The version in `src/BloomBrowserUI/node_modules/bloom-player/package.json` must be the one in
   `src/BloomBrowserUI/pnpm-lock.yaml`. Starting Bloom does not install packages, so after a branch switch or a merge they can differ. When they do, see
   "The front end's packages are stale" in `traps.md`.
2. **Check that the collection's font is installed** (`DefaultLanguage1FontName` in its `.bloomCollection`). When it is not, Bloom shows a message and waits. Name an installed font that has the language's letters, and say so in your report,
   because the collection must go back to its own font before anyone publishes the book.
3. **Start Bloom** with the `run-bloom` skill, which passes `--dont-disturb`, so that Bloom opens no window over the developer's work. Allow it 110 seconds. It can start while you still plan or prepare pictures and sounds.
4. **Read `httpPort` from your own `launcherControl.mjs --status --json` before every script**, never write the number down, and stop your chain of commands when there is none (`PORT=$(...) || exit 1`).
   Never start a second script for the same Bloom while a first may still run.
   When a Bloom stops, another worktree's Bloom can have its port within seconds, and your script would then drive that one.
5. **Open your own collection before anything else.** Bloom starts with the collection that was last open on the machine, which can be another agent's. The tools
   here open yours first. In a script of your own, call `openBook(httpPort, collectionFile, bookInstanceId)`. The id is in the book's `meta.json`.

**The collection.** Make the book in the one you were given. Its Language 1 must be the language that you lay the book out in, because Bloom
keeps a place for each language's text and draws the one that shows (`page-html.md`, "A place for each language"). John's collections
for this work are in `C:\Users\hatto\OneDrive\Documents\Bloom\`: `Games2027` for English, and `Games2027-es` for Spanish. They have his Pro
subscription, which the Game tool needs. Its code never goes into a repository or a test.

**Several agents share these collections.** Give your book its own folder, leave the books of others alone, list the books that you added
in your report, and never change the languages of a collection that another agent's Bloom has open. Bloom renames a book's folder after
its title in Language 1, so find the folder again after opening the book.

**A collection for another language.** Write `<name>/<name>.bloomCollection` in a new folder under `Documents\Bloom`, as `makeCollectionXml` in
`src/BloomE2E/fixtures/launchBloom.ts` does: `Language1Name`, `Language1Iso639Code` and `DefaultLanguage1FontName`, the same for 2 and 3, `XMatterPack`
`Traditional`, and `SubscriptionCode` `Fake-Pro-009926-2146`. A book with sign language also needs `SignLanguageName` and `SignLanguageIso639Code`.
To change the language in a copy of a collection that Bloom has opened, change its `<Languages>` list too: Bloom reads that list, and then ignores
`Language1Iso639Code`.

## 4. Build one page of each kind, then the rest

1. **Write the list of pages**, starting from a copy of `example-pages.mjs`. Name a plain page of the book in `insertAfterPageId`, because Bloom opens and saves it after every page that it builds. Take the places from `layouts.md`, and the settings and marks from `page-html.md`. Keep the list
   with your screenshots, outside the repository: it is the source of the pages, and every later change is a change to it.
2. **Build the first page of each kind:** `node buildPages.mjs <httpPort> <list> [<page name> ...]`. It adds and fills the pages in the running Bloom, at about 10 seconds a page, copies
   the pictures, sounds and videos in, and says what is missing from the saved book. Run it again with a page's name to make that page again. Its top explains every key of the list.
3. **Play and look at those pages** in the Play tab (steps 5 and 6), and correct the list. The published book comes later, when all pages are built. One conversion built 17 pages first and then rebuilt them all three
   times, for tiles that were too low and words that were off center.
4. **Build the rest.**
5. **Make the other pages last**, because they link to the game pages: a story, teaching, a menu, closing words. `buildCanvasPages.mjs <httpPort> <list>` makes them from a list of their own (`layouts.md`, "An ordinary page").
6. **Do by hand what the lists cannot say**, with the helpers for a running Bloom in `bloomGame.mjs`, such as a target over a gap in a sentence (`putTargetOnGap`).
7. **Check every language.** `languagePlaces.mjs` lists the words of a saved book that are out of place in one of its languages, and can put them right.

Text styles of the book's own come from `addTextStyles.mjs`, with Bloom closed, before the first build. Bloom deletes every picture that no page uses when it opens a book, and every sound that no page or element
names. So copy a file in after the book is open, and put it on a page before the book reopens. Edit the `.htm` by hand (the `edit-bloom-book` skill) only for
what the editor has no way to do, and only with Bloom closed.

**A page with a script:** read `scripts.md`. Copy the example that is nearest to your game:

| Script | What it shows |
|---|---|
| `example-typedAnswers.js` | words and numbers that the player types. It serves any page as it is |
| `example-tapToHear.js` | words and sentences that speak when tapped, a word to uncover, and nothing to judge. It serves any page as it is |
| `example-tapTheAnswer.js` | a question whose answers are judged at the first tap, with a wrong answer that shows for a while. It serves any such page as it is |
| `example-tapPictureOfWord.js` | read a word and tap its picture, which appears in a scene: each tap judged at once with no Check button, and a page that fills up from task to task. It serves any such page as it is |
| `example-sumWithTiles.js` | several tasks on a page, and pieces that the script adds |
| `example-fillTheBowl.js`, on pages built by `bowlGameExample.mjs` | counting pieces one by one, with sounds |
| `example-findMouseABed.js`, on a page built by `mouseBedExample.mjs` | judging each drop with no Check button, and an answer of its own for each wrong place |

Done when a build of the whole list prints `ok` for every page and misses nothing in the saved book, and no words are out of place.

## 5. Play every page in both players

- **Bloom's Play tab.** `playTabShots.mjs` plays every page that has no script: wrong up to the last try, then right. It saves a screenshot of each state. Here Next ends
  play, and the score starts at 0 / 0 on every page.
- **bloom-player.** `playerShots.mjs` does the same there, and saves its screenshots under the same names. `publishBook.mjs` publishes the book and unzips it, and `playing-and-tests.md` says how to get the player. Only here can
  you check links, where Next goes, the score over several pages, and that the player is kept on an unfinished page.
- **Pages with a script, and the walk from the first page to the last**, need a script of your own. Start from `example-playMoneyGame.mjs`. Play as a person does, with the real mouse
  and keys. A click with no time between press and release has passed on a page where every real click did nothing: use `press`, or `clickCenter` in Bloom.

Done when each page has, in each player: a wrong answer, Try Again, a right answer, and every setting that the page
names tried (the last try, Show Answer, Play again, Next). For a script that judges, also try an answer
that is wrong in the way an ordinary check would call right, such as a wrong sum made of the right notes.

## 6. Look at every page

John requires this. Passing tests are not enough: Multiple Choice pages passed every test while their words were
white on white in one theme.

1. Open the screenshots of every page in each player: at the start, after a wrong answer, after the last one, and after a right one. Take the menu and the closing page too.
2. Look as a player would. Does anything overlap, get cut off, sit in the wrong place or cover what
   the player did? Can every word and button be read against what is behind it? Are the buttons that
   should show there, and only those? Are people in the pictures and videos in their right shape?
3. Look at the score strip, the longest language of the book, and a phone-sized window, such as 740 x 360. Look in a light theme and a dark
   one when the page's colors come from the theme, and at the words on Next and Play again in either.
4. Answer the questions of `REVIEW.md` in writing. Then have an agent that did not build the pages answer them from
   the screenshots and the game's one-paragraph description, because whoever built a page knows what each piece is for. In every conversion so far, that agent found something.
5. Fix what fails, then play and look at the changed pages again, from a newly published book.

Done when that second reader finds nothing that matters, and your report has one line per page that says what you saw.

## 7. Add tests

A new kind of page, or a new way of using a setting or mark, gets a test, by `playing-and-tests.md`. A game that only
repeats what a test book already covers needs none.

## 8. When Bloom or bloom-player lacks something

John: "If a game can't be implemented because something is missing in Bloom or Bloom Player, you have my permission
to add it and then just keep going, and then we will review those things later."

- Add it on the `games-2027` branches, never on `master` in either repository. Work on a branch of your own, and
  leave the merge to whoever gave you the work.
- For a fault in Bloom, look first whether somebody has it already: `gh pr list --state all --search "<words>"`, the tracker, and the comments of the tests in `src/BloomE2E/tests`.
- Read what `docs/scripted-games/design.md` says about it. A part marked Proposal or Open is not decided: build the
  smallest thing that fits it, and say what you were unsure of. Prefer a setting or a mark to a script call.
- Code that plays a page goes in bloom-player's `src/shared/`, which Bloom's Play tab also uses. It must run in Chrome 54.
- A new attribute on the page div also needs an entry in `attrsToCopy` (`src/BloomExe/Book/HtmlDom.cs`), and a new mark or
  setting needs a Feature entry in `src/BloomExe/Book/BookStorage.cs`.
- A page that does not use it must play exactly as before, with a test that shows so.
- In bloom-player, only `feat:` and `fix:` commits publish a prerelease.

## 9. Report

1. The pages, with what you saw on each, the screenshot folders, and the books you added.
2. What differs from the game that was asked for, and why. Words that a speaker must confirm. What you did not check.
3. "Added for John to review": each addition of step 8, with what was missing, what you added, where, and what you were unsure of.
4. "For the skills", from which this skill is revised after every game: each thing here that was wrong, with the file and sentence, and what is true; each thing
   you had to find out for yourself, written as an instruction to the next agent; and which items of "Not yet verified" you settled, and how.

Stop your Bloom with `launcherControl.mjs --shutdown`.

## Files that the tools use

You need these only when you write or repair a tool.

| File | What it is |
|---|---|
| `playGamePage.mjs` | plays one page wrong and right. Both players' tools use it |
| `orderWords.mjs` | the moves of an Order Words page |
| `bookServer.mjs` | the web server and the browser for bloom-player and for original widgets |
| `gameCli.mjs`, with `example-spec.json` and `example-drag-spec.json` | an older builder. Its `verify` is still the only tool that reopens a book and compares its pages, for pages that it built |

## Not yet verified

The first agent to meet one of these settles it and reports.

**Nobody has run these in a live Bloom.** Each is made from a script that worked there, and was tried only outside Bloom:

- **`buildCanvasPages.mjs`** as a whole, and `bubble`, `plain` and `look` of an item. (`addCanvasPage`, `fillCanvasPage` and recordings in two languages worked in several books.)
- **`publishBook.mjs`.** Its command line is the one that every conversion used.
- **`<strong>`, `<em>` and `<u>` in a text of a list**, and the second click of `gameTab` when the first is lost.
- **`copyTextToLanguage`**, and the older builder's `verify` against today's `games-2027`.

**Nobody has tried these at all in a real book:** `showAnswerWhenTriesRunOut`; scripts in Bloom Reader and in apps made with Reading App Builder, where a script's module may not load from a `file://` address; dragging with a finger, and typing
with a phone's keyboard; whether the sounds are heard as they should be.
