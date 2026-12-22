# Traps when driving Bloom to make game pages

Match what you see to the bold words. Each of these cost an earlier agent a round of debugging in a
running Bloom; `bloomGame.mjs` already works around the ones marked (h).

## Starting Bloom, and opening a book

- **The front end's packages are stale**: Bloom's window never loads ("No Bloom main window ... after 90 s"), or the Play tab lacks what a newer
  bloom-player does. Shut Bloom down, then:

  ```bash
  rm -f src/BloomBrowserUI/node_modules/.pnpm-workspace-state-v1.json    # or pnpm can skip the install and still say OK
  pnpm -C src/BloomBrowserUI install --frozen-lockfile
  pnpm -C src/content install --frozen-lockfile
  pnpm -C src/BloomBrowserUI run bp-to-output
  ```
- **Bloom crashed while it shut down** (`Invoke or BeginInvoke cannot be called on a control` in `OpenSpecificCollection`): a script had asked for
  `workspace/openCollection` with the collection that was already open, and Bloom was stopped before it had reopened. After that request, wait for a new window
  (`openBook` with another collection does), or do not ask. To check that the pages were saved, stop Bloom and start it again.
- **A script drove another agent's Bloom**: its port was written down. Read it from your own launcher's status before every run.
- **The Edit tab shows, then every script hangs, and Bloom says nothing**: the book has an ActivePresenter widget page, and this Bloom was built without BloomDesktop PR 9431, as every release and `master` was on
  22 December 2026. Its page list runs a hidden copy of the widget, which fills memory until the page process dies. Use a Bloom from `games-2027`, or take the widget page out with Bloom closed
  (`dropWidgetPages.mjs` in `convert-activepresenter-game`).
- **Bloom's page stops answering for another reason**: watch the memory of its `msedgewebview2` processes. To see what the page is doing, connect to its CDP port and send `Debugger.enable` and
  `Debugger.pause`: the stack names the function. When the process dies, a Bloom that was started with `--dont-disturb` or `--e2e` opens no dialog: it
  prints a line that starts with `BLOOM_BROWSER_DIED` on standard error, writes the reason to its log, and ends with code 1. A Bloom that a person started shows an error and closes.
- **A Bloom that you started shows something on the developer's screen**: `--dont-disturb` does not stop the Auto Update dialog when the user settings folder is new, nor the green "Well, this is embarrassing" box for a failure
  before a collection is open. Find out why it started so, and do not start it again the same way.
- **Bloom stopped answering just as another Bloom closed**: a Bloom built from `master` or a release deletes the image cache that all of them share. `games-2027` gives each Bloom its own (PR 9437).
- **A Bloom that hangs may be waiting behind an assert dialog**: `dotnet-stack report -p <pid>` then shows `BloomAssertListener.Fail`.
- **Bloom shows a problem dialog after a call to an address that starts with `e2e/`**: only a Bloom that was started with `--e2e` has those. `openBook` needs none of them.
- **Bloom waits with a message about a font**: the collection's font is not installed (`SKILL.md`, step 3).
- **The toolbox is empty after Bloom started**: start Bloom again. Its log then names `isOrderWordsPage`, a fault of the Game tool that can come at any start.
- **Game tool shows "This feature requires a Bloom subscription tier of at least Pro"**: the
  collection has no code. Bloom holds the `.bloomCollection` open while the collection is open
  (`sed -i` fails with "Device or resource busy"), so `--quit-bloom`, edit, `--start`.
- **`workspace/openCollection` throws "Target page ... has been closed"**: Bloom replaces its
  window; connect again. (h)
- **After switching books, every jump was refused** (the log repeating "the edit tab was not in a
  state to save, so the jump was refused"), with the page frame on `about:blank` or still showing
  the other book's page. Going to the Collections tab and back brings the page. (h: `openBook`
  waits for a page of the new book and does this when none shows) It also happens when `openBook` is called for a book whose page already shows in the Edit tab: use `connect` then.
- **`%TEMP%\SIL\Bloom\Log.txt` mixes several Blooms**; check the collection path in each line.
- **"Timed out waiting for a launcher to appear"**: finished `go.sh` tabs collect in Orca, and after 14 the new ones got no shell. `orca terminal list --worktree current` shows them. Close your own
  finished and unconnected ones with `orca terminal close --terminal <handle>`, and start again. If it still times out, run
  `./go.sh --dont-disturb` in a background shell of your own: `launcherControl.mjs` finds it, and can shut it down.
- **Bloom did not start in 60 seconds, and the next scripts failed or went on with old pages**: allow 110 seconds, and stop when the status gives no port.

## Adding, moving and deleting pages

- **A page added right after a canvas page or other ordinary page never came**, with no message: wait two seconds after going to that page, and add it then.
- **A page came in landscape in a portrait book**: it was added by its label. Add it by its template id, which names the orientation.
- **A page was not deleted**: right after another page was deleted, Bloom answers `deletePage`
  and keeps the page. (h: `deletePage` repeats it)
- **`pageList/pageMoved` answered OK and the page stayed put**, right after the copies were made.
  Check `pageList/pages` and move again (`build` in `bowlGameExample.mjs`).
- **`addPage` answered 200 and added nothing**, on the first add after a newly copied book was
  opened: Bloom runs its page layout update on such a book, and `MergeCurrentPageThenSave`
  silently declines while it runs. `addGamePage` waits up to 2 minutes for the page list and
  then throws. The page builder prints nothing while it waits, so give the first run in a new book three minutes. Then run it again: it goes on from where it stopped.
- **`pageList/pageMoved`** takes `newIndex` one more than the target index in `pageList/pages`.
- **`editView/jumpToPage` answers 503** right after a page was deleted: ask again. `goToPage` does. (h)

## The Game tool and its tabs

- **The Game tool's tabs do not answer on a page that was just moved**: run the step again.
- **Clicks on choices time out with "comical canvas intercepts pointer events"** on the Start tab.
  Use `force: true`; the Game tool finds the corner check from the click's position. (h)
- **The Game tool's controls are missing though the Start/Correct/Wrong/Play tabs show**: the
  toolbox is closed, or another tool's section (often Talking Book) is the expanded one. A closed
  toolbox sits at x = window width - 1, so `boundingBox()` alone looks open. (h: `showGameTool`)
- **The "One answer" radio's label "is outside of the viewport"**: click the radio itself. (h)
- **Toolbox shows only "Try it out!" and its toggle is disabled**: the page is on the Play tab.
  Jumping to the page that is already showing reloads it, and it goes back to Play a moment later.
  Leave every page on Start, and do not jump to the page already showing. (h)
- **An "English" chip with a gear shows over a choice** after typing the prompt: the header box's
  editing control, not page content. Take screenshots after leaving and returning to the page.

## Filling a page

- **`EBUSY` when a picture is copied into the book**: OneDrive or Bloom has the file. Run the builder again before the next step, or the page keeps its old places.
- **The page builder shows nothing through `| tail`** when a time limit ends it: write its output to a file. The pages that it had finished are whole.
- **A click on a box to type in, or on a rectangle, does nothing**: a picture lies over it, because the palette puts a new rectangle behind everything. Give it `inFront: true` in the
  list, or move it to the end of the canvas.
- **A page that was built again keeps an old text style**: the title bar and the sentence stay from the build before, so a `style` that you took out of the list stays too. Name the style that you want.
- **A line or thin box comes out 28 pixels high**: Bloom makes no canvas element lower. For a line, use a picture that is clear below its top edge.
- **The prompt keeps the template's text** after typing: a canvas element was selected, so the
  click on the header only selected the header's element. (h: `typePrompt` clicks until the box
  has the focus and checks the text)
- **The last box typed before leaving the page lost its text**: Bloom drops an edit made less
  than about two seconds before the page is left. Wait 2.5 s, then check the `.htm` for every
  text and retype what is missing (`typeAll` in the examples).
- **Typing into a column of boxes made copies of them**: the selected element's context controls
  (Duplicate among them) appear over the middle of the box right under it once the mouse is
  there, and its rotate handle sits over the box right above it. Type boxes bottom first;
  `typeIntoBox` clicks a point of the box that nothing covers. Count the canvas elements before and
  after typing.
- **The Delete key or Ctrl+Shift+[ did nothing** to a selected picture: a click on a picture
  leaves the keyboard focus outside the page's frame. `frame.evaluate(() => window.focus())` first.
- **Delete removed a different element**: the click had not yet selected the one meant, so the
  key deleted the element selected before. Wait for `data-bloom-active="true"` on it first.
- **A box that was just dropped never takes the focus** when clicked: click another element
  (the bowl) first.
- **`typeIntoBox` times out on a box whose first words are bold**: the new text comes out all bold, with a zero-width space left in the box. Use
  `setText`, which replaces the words without typing.

## Playing

- **The signing video's Play and Replay buttons do nothing on the Correct and Wrong screens**, in both players: a fault of `Games.less`, for which a fix was being written on 22 December 2026. Not in your page.
- **A right sentence in a right-to-left book is called wrong on an Order Words page in the Play tab**: a fault of the Play tab, right in bloom-player (`convert-activepresenter-game`, `languages.md`).
- **A sound is logged under the name of the one before it**: at `play()`, `currentSrc` still names the old one. Read `src`.
- **A tap on a piece moved it back**: bloom-player before 2.23.0-games-2027.8.
- **A Play result vanishes, or Play reverts to Start, right after a tab click**: the Game tool had
  not set the page up yet. Wait until the page's parent has a `drag-activity-*` class. (h:
  `goToPage`)
- **Check does nothing, or a drag misses**: the point is below the window (a portrait page at
  150% is taller than the screen). (h: `zoom`, and `clickCenter` scrolls the button into view)
- **A dragged piece sits a few pixels off its target's box**: the target's dashed border makes it
  bigger; compare centres. (h)
- **`locator.click()` on Try Again fails "element is not visible" though it shows**. Click with
  the mouse at the button's box centre. (h: `clickCenter`) Try Again exists only on the Wrong
  screen; leave the Correct screen with the Start tab.
- **A game script's `Audio` and `play()` belong to the toolbox frame**: Bloom imports the script
  from there. To watch what plays, wrap `HTMLMediaElement.prototype.play` in the toolbox frame;
  after the first request a sound comes from the cache, so network requests undercount.
- **While a result shows, words jump to the top of their tiles, or a piece that was dropped anywhere is gone**: the book carries old styles. Open it in a Bloom from today's `games-2027`, and publish it again.
- **The title bar is white for a moment after the reader changes the language** in bloom-player: a rare fault of the player. Wait 4 seconds before the screenshot.

## Saving and comparing

- **A heading turned into a black box in bloom-player**: when Bloom saved the page, the `<linearGradient>` of a text with two background colors lost its id. Opening and leaving the page is enough. It is BL-17215, fixed on
  `master` on 22 December 2026 and on its way to `games-2027`. In a Bloom without the fix, put the page's original drawing back with Bloom closed, and do not open the page again. In a Bloom with it, opening the page and leaving it should
  repair it.
- **A dialog about an assert in `FontFileFinder` appears while `createArtifacts` runs**: the command lacked `--e2e` (`playing-and-tests.md`, "Get the book"). The book has `<strong>` inside a style that is already bold, such as
  in a title, so the browser computes a font weight of 900, and Bloom expects 400 or 700. The mark is harmless: leave the book as it is.
- **A page attribute vanished on save**: Bloom keeps only the page-div attributes listed in
  `attrsToCopy` in `HtmlDom.cs`. Add a new one there (needs a Bloom restart).
- **The Talking Book tool wraps text in `audio-sentence` spans** on pages where it is the open
  tool, so search the `.htm` for `>text<`, not `<p>text</p>`.
- After the first reopen, Bloom rewrites the canvas's `data-title` tooltip once (`&#xA;` becomes
  `&amp;#xA;`); it is stable after that. `verify` ignores title attributes.
- **`verify` prints `unchanged after reopen: [ false ]` and the first difference is only the order of
  the page's classes**: Bloom writes a new page's classes in another order the first time the book
  reopens. Run `verify` again; the second run must print `true`.
- **`verify` or another command fails at once with "Target page, context or browser has been
  closed"**: Bloom was still replacing its window after the command before it. Run it again.
- **`validateBloomBook.mjs` (edit-bloom-book) fails a game page that Bloom made**: it reports the
  copy of a piece inside a target ("must be a direct child of .bloom-canvas-element") and rectangles.
  Run it before and after your edit and look only at what is new.
