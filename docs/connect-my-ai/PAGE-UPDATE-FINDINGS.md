# Why Bloom's page layout update changed pages that nobody touched

Investigated on 24 December 2026, on copies. "Measured" means that a run showed it. "Read" means that it comes from the code and was not
run. "The update" is the page layout update, `BookProcessor.ProcessBook`, whichever way it is started.

## The answers

- **The book said that it was up to date because the number that says so did not change when Bloom did.** Bloom 6.5.101 updated "Pus Worpor
  Taako" on 9 October 2026 and recorded level 1. Seven hours later a commit changed how Bloom fits pictures, and left the level at 1.
  Every later update makes the change that this commit introduced. Nothing on the connect-my-AI branch, and nothing about John's computer,
  caused it.
- **The one pixel is deliberate, and the new values are the right ones.** Since BL-17009, Bloom makes a picture that fills its frame stick
  out one pixel on each side, which hides a thin white line. The Edit tab writes the same numbers when it shows the page.
- **The game page was broken before, by Bloom, and today's update repaired it.** The 6.5 update had placed the second and third pictures
  for a frame wider than their real one, so they were pushed to the right and cut off. John's book lost no cropping. The pictures did not take the
  first picture's values: three pictures of the same shape, in three frames of the same size, get the same numbers.
- **That mistake is still in Bloom.** On a game page like this one that has never been converted, today's update writes the wrong places the
  first time and corrects them the second time. So on such a page one update is not enough.
- **Once a book has settled, a second update leaves the pictures alone, but not every byte.** In 50 real books no picture moved between
  the first, second and third update. One book had text markup that grew at every update, and two had speech bubbles that changed size
  by a third of a pixel at every update.
- **Your standard can be met, with changes to Bloom.** Removing a page from 20 settled books and updating them whole left 305 of the other 308
  pages identical apart from page number and side. The other 3 are the two faults just named. To make an untouched page certain to
  stay untouched, Bloom needs an update that takes a list of pages. The Edit tab already saves one page without the others, so
  most of what that needs exists.

## 1. Why a book marked level 1 changed

**When the update last ran on this book.** The collection still has a BloomPUB that Bloom made on 9 October 2026 at 06:28. Its `index.htm` says
Bloom 6.5.101 and `pageLayoutUpdateLevel` 1, and its picture frames have the sizes that the book had this morning, including the three game
frames. `history.db` shows that 6.4.115 created the book, which has no such level, and the settings folders show 6.5.101
starting at 06:21. So 6.5.101 ran the update between 06:21 and 06:28 (measured from the files).

**What changed afterwards.** Commit `b4024cccbc`, "Stop white lines along the edges of full-page pictures (BL-17009)", is dated 9 October at 13:46. It
reached master on 13 October. It is not in Version6.5. Its message says "Pages fitted before this re-fit once when opened", so changing
old books was intended. The level stayed at 1.

**The test.** I ran the update on fresh copies of `run0` and compared the stored numbers.

| What ran the update | Result, compared with the book before |
| --- | --- |
| This branch's build | The 12 changes, and the cover picture, too |
| The installed alpha, 6.6.1837, run from a copy with its own settings | The same file as this branch's build, except for the version number |
| This branch's C# with the front end of the 6.5.106 beta | No picture moved by more than about a hundredth of a pixel |
| The same, on a copy put back to plain, unconverted pictures | All 13 of the book's old picture positions, digit for digit, including the two bad ones on the game page |

- **(i) Code that changed between versions:** yes. This is the whole cause.
- **(ii) This branch's changes:** no. The alpha has none of them, and gives the same file.
- **(iii) A developer build or an installed one:** no difference. The Windows display scale does matter, in a smaller way (question 4).
- **(iv) Chance:** no for the pictures. Five runs from the same unconverted copy gave the same positions. One label on a front or back page does
  come and go (question 4).

I could not run the 6.5 betas themselves safely. They have no `--user-settings-folder`, so they would have used John's settings. The table
therefore tests their front end, and not their C#. For the test I gave that front end 6.5's `zero-margin-ebook` theme under its newer name,
`edge-to-edge`.

**It is not only this book.** "The Innkeeper's Wife - mine" was saved by 6.5.105 at level 1. One update with this branch changed all 22 of
its pictures. Any book that 6.5 brought to level 1, with pictures that fill their frames, will change once in 6.6.

## 2. Why exactly one pixel on each side

The code is `getBackgroundImageSizeWithBleed` in `src/BloomBrowserUI/bookEdit/js/canvasElementManager/backgroundImageBleed.ts` (read):

- `kBackgroundImageBleedPx` is 1. A picture that comes within 2 px of filling its frame (`kBackgroundImageFillTolerancePx`) is enlarged until it
  is one pixel past both edges.
- A 377.948 px frame gives 377.948 + 2 × 1 = 379.948 px. Centering gives (377.948 − 379.948) / 2 = −1 px.
- The scale is the same in both directions, so a wider picture grows by a little more than 2 px: 407.817 × 379.948 / 377.948 = 409.975.

It is not a border, a rounding error or a frame that differs off-screen. Chrome snaps a picture to whole pixels before it applies the Edit tab's
zoom, so a picture that fits exactly can stop short and show the white page. The frame clips the overhang, so nobody sees it.

`backgroundImageLacksBleed` in `CanvasElementBackgroundImageManager.ts` finds the older pictures each time a page loads, and fits them again.
That is why the change happens once, and why it does not matter who loads the page.

**The Edit tab agrees (measured).** I opened a copy of the old book in the Edit tab of a test Bloom and went to story page 1 and the game page. Both showed
the new numbers, and Bloom saved them. The pictures on the pages that I did not visit kept their old numbers.

## 3. What happened on the game page

**The old positions were wrong.** All three frames are 171.97 px wide. The second picture was stored 215.6 px wide starting at 14.1 px, and
the third 215.6 px wide starting at 50.0 px. Those would be centered in frames 243.9 and 315.7 px wide. "Before" in
`C:\ai-test\bloom-work\pics2\Pus Worpor Taako page 10 before and after.png` shows the result: the pictures sit to the right and are cut off.

**Where the wrong positions came from.** Running the 6.5 front end on unconverted pictures makes these exact numbers (measured). The reason, as
I read it: the three buttons share a row, and each is as wide as its content needs (`flex-grow: 1` in
`simple-dom-choice-activities.less`). Bloom converts each picture when it has loaded, and takes the old image out of the row. The row shifts,
and the next picture is fitted to a frame that is briefly too wide. The recorded frame size is right, so nothing later notices.

**Why the update repaired them.** The check for the missing pixel also catches a picture that is wider than its frame and starts inside
it. The repair is a side effect of BL-17009.

**Cropping is safe (measured).** Bloom stores the cropping of a picture in the `width`, `left` and `top` of the `img`. On this page no `img` had them, so
there was no cropping to lose. The place of the main picture in its frame is always worked out by Bloom, and a person cannot drag it (read:
`CanvasElementPointerInteractions.ts`). I then added cropping to three pictures of a copy, one of them badly placed. The update kept the same part
of each picture in view. All 22 pictures of the Innkeeper book kept theirs, too, to four decimal places. I did not test drag games with cropped
pictures.

**The mistake is in today's Bloom.** On the unconverted copy, this branch's first update wrote 13.1 px and 49.0 px. The second wrote −1 px for
both. The Edit tab makes the same mistake on its first visit. So a book fresh from 6.4 or older can be marked level 1 while such a page is wrong.

## 4. Is the update stable?

Three updates in a row of 50 real books (1,016 pages, saved by Bloom 4.5 to 6.6) from `books/_originals`. I also ran two shipped sample books and
five templates, including the Games template.

**Second update compared with the first**

| What differed | How much |
| --- | --- |
| Position or size of a picture | none |
| Height of a speech bubble's text box, by a third of a pixel | 4 pages: "The Wind and the Sun" 3, 5, 6; "18b Bananas" 10 |
| The drawn outline of a bubble, by 3 to 7 px | 2 pages: "18b Bananas" 10 and 12 |
| Text markup (one more nested `<em>`) | 1 page: "Orden de los libros en la Biblioteca Bloom" 1 |
| `direction: ltr` added to picture frames, which changes nothing that a reader sees | 582 numbered pages in 45 books |
| Empty text boxes or empty paragraphs added or removed on front and back pages | 5 pages in 3 books |
| Order of attributes or classes, and empty credit attributes on front and back pages | every book |

**Third update compared with the second**

- The same bubble boxes went back by a third of a pixel (4 pages). They never settle.
- The same text gained another `<em>`. It went on through the seventh update. `<strong><em></em></strong>` at the start of the paragraph is
  probably written as `<em/>`, which a browser reads as an opening tag. I did not trace it.
- `data-after-content`, a label on front and back pages, came or went in 20 books. Bloom fetches its translation and does not wait
  for it before it captures the page.
- Every other numbered page was identical, byte for byte.

**Two things that this test could not show, from "Pus Worpor Taako":**

- **The update and the Edit tab disagree about the cover picture.** The update makes it 198.2 px wide and the Edit tab 194.2 px. The
  Edit tab adds padding under the title a second after the page opens, and fits the picture again (BL-17504). The update captures the
  page before that. So the next visit in the Edit tab changes the cover by 4 px.
- **The Windows display scale changes the numbers.** I settled the book at 150% and updated it at 100%, 125% and 200%. The game pictures
  moved by up to 0.7 px, other pictures by up to about 0.03 px, and eight pages got a different `min-width`. A book that two people share would
  change back and forth.

## 5. What the level promises

**Who sets it (read).**

| Value | Set by |
| --- | --- |
| 1 | `ProcessBook`, when every page succeeded; `BookStarter`, for a new book from one of our own templates |
| −1 | A new page size, a new theme or margins in Book Settings, a spreadsheet import |
| 1, when it was higher | Any full save, by a Bloom that does not know the higher level |

**What it promises.** At some time, some Bloom with this level number ran the update on every page. It does not say which Bloom, or that running it again
would change nothing.

**What it misses:**

- a change to how the editing code fits things, such as BL-17009;
- a change to the CSS that sizes the frames. For example, `198ed67708`, `accef21780` and `d7abb542c4` changed margins of themes on master in November and December;
- a change made by the C# that runs before the pages, which has levels of its own;
- a file that a program changed;
- another display scale.

**Should a change to the results raise it?** Yes. The comment on `kPageLayoutUpdateLevel` says so: "BUMP THIS whenever a change to the editing
JavaScript means existing books need to be put through it again". It has been 1 since 25 September, when it was introduced. BL-17009 changed the numbers
of nearly every full picture without raising it. As a result, a page that nobody opens keeps its white line, in the published book too. BL-17504 changed covers.

Raising the level does not stop the change. It makes the book honest, and moves the change to a moment when Bloom says that it is updating the book.

`reference-books-survive-a-visit.spec.ts` (since 7 December) now fails when a visit rewrites a settled book. Its instructions
for an intended change are to store the books again. They do not mention the level.

## 6. What an update of chosen pages would take

**What happens around the pages today (read, and measured where it says so):**

| Step in `ProcessBook` | Can it change other pages or files? |
| --- | --- |
| Shrinking large images | Yes: any image file in the folder |
| `BringBookUpToDate` | Yes: it runs the migrations, builds the front and back pages anew, gathers shared text, renumbers, and copies style sheets. Then it saves |
| The loop over the pages | Only the page itself, plus shared text (titles, credits) and the book's own styles |
| `Save` | It writes the whole file, and can rename the folder after the title |

**The step before the pages matters as much as the pages.** Selecting a book in the Collection tab runs `EnsureUpToDate`, with no page
processed. For 20 books from older Blooms, that alone rewrote every numbered page (measured). For a book that this Bloom has settled, it changes
nothing except front and back pages.

**So chosen pages can be updated alone only in a book that is already up to date.** In such a book, `Book.SaveForPageChanged` does what we need: it copies the
file and replaces one page. The Edit tab uses it. In my Edit tab test the pages that I had not visited stayed the same, except that
blank lines were added at the end of two of them.

**The change** (estimates):

| File | What | Lines |
| --- | --- | --- |
| `BookProcessor.cs` | Take a list of page ids. Refuse unless the book is up to date. Skip the image shrinking and `BringBookUpToDate`. Process those pages. Save each with `SaveForPageChanged`. Fail, and say why, if shared text or styles changed, because those affect other pages | 60 to 80 |
| `ProcessBookCommand.cs` | A `--pages` option, for one book only, and its result | 25 |
| `ExternalApi.cs` | The same list in `external/process-book` | 25 |
| `BookStorage.cs` | Stop `ReplacePage` adding blank lines, so that the rest is identical | 5 to 10 |
| `connect-my-ai/tools/bloom/bloom.mjs` | Pass the pages through | 20 |
| C# tests | Other pages identical; refuses a book that is behind; refuses changed titles | about 120 |

"Up to date" needs a stronger test than level 1, or this book would have passed it. Raising the level (recommendation 2) gives that.

**Edits that need no update at all:**

- **Removing a page.** Measured on 21 settled books. Bloom changes only the numbers and sides, in C#, when the book is next selected.
- From the code, not measured: moving a page, copying a page within the same book, changing alt text, tags or recordings, and changing text in an
  ordinary box. Whether new text still fits is worth checking, but that is a question and not a change.

**Edits that need it:** panes, page size, theme or margins; a picture of another shape; a page from another book; text in a bubble; the
title, because the cover picture shares its space.

## 7. What an AI should do meanwhile

The rule for the guide:

1. **Do not finish a book after an edit that needs no update.** For a removed page, a moved page or plain text, change the file, check the change,
   and stop. Do not set `pageLayoutUpdateLevel` to −1 either, because that makes Bloom update the whole book later.
2. **When the update is needed, bring the book to rest first.** Save a snapshot. Run `finish` twice, and take the result as the "before". Then make the
   edit, run `finish`, and compare. Expect 0.5 to 0.7 seconds a page for each run. Two runs are needed because of the game page mistake.
3. **Do that first step on a copy, and tell the person about it if it changes the look.** "Bloom had not updated this book since October, and
   doing so moves the pictures on these pages." Those changes are Bloom's, and the person should not have to find them inside the AI's.
4. **Never take `pageLayoutUpdateLevel` 1 as proof** that an update will change nothing.
5. **Do not report** differences under 1 px, `direction: ltr`, `data-after-content` or attribute order as changes to the book.

**What this cannot make safe:** the first update of an old book changes every page, whatever the AI does. Without a change to Bloom, the AI can
separate those changes from its own, but cannot avoid them. The two faults that never settle also stay.

## What I recommend changing in Bloom, in order

1. **Make one update enough.** Before `captureContentForExternalProcessing` in `bloomEditing.ts` captures the page, give the title its padding, then fit
   again each main picture that does not match its frame (`refitBackgroundImage` exists). About 20 lines in 1 file, and 60 of tests. I tried it in a scratch
   copy of the built front end. The game page was right after the first update, the cover matched the Edit tab, and a second update moved nothing. The
   Edit tab's own first visit needs the same repair after a conversion: about 10 more lines in `CanvasElementBackgroundImageManager.ts`.
2. **Raise `kPageLayoutUpdateLevel` to 2, after 1.** About 5 lines in `BookStorage.cs`, and the shipped sample books must be brought to
   the new level. Every book from 6.5 then gets one whole update, announced, when it is next edited or published. Also have the reference book test say when to
   raise the level: about 10 lines in 1 file.
3. **Ignore differences too small to see.** Leave a picture alone when its frame changed by 1 px or less, and allow half a pixel in
   `backgroundImageLacksBleed`. About 5 lines in 2 files, and 40 of tests. In the scratch copy this stopped content pictures moving at 100% and 125%.
4. **Update only chosen pages** (question 6). About 135 to 160 lines in 5 files, and 120 of tests. This is what meets your standard for the edits that do need
   an update.
5. **Remove the noise.** Set `direction` when a picture is converted, and do not save `data-after-content`. About 5 lines in 2 files, and 20
   of tests.
6. **Fix the two faults that never settle.** The growing `<em>` changes a person's text at every update, so it deserves its own card. The bubble height is in
   `adjustSizeOfContainingCanvasElementToMatchContent`, which mixes whole and fractional pixels. I did not work out either fix, so I give no size.

## What I could not determine

- Whether a person or Bloom itself started the update on 9 October. Bloom keeps no record of it, and that day's log is gone.
- What the 6.5 betas do when run whole, for the reason given in question 1.
- Whether other kinds of game page have the first-update mistake. I saw it only on the page with three pictures to choose from. Any page whose frames take
  their size from their content could have it.
- How visible the 3 to 7 px move of the bubble outlines in "18b Bananas" is. I compared numbers, not pictures.
- The effect of fonts. Every run was on this computer.

## The evidence

Everything is in `D:/connect-my-ai-poc/update-question/`: `runs/` has each book's `.htm` after each run (`r0` is before) with the console output,
`scripts/` the scripts, and `scripts/trial-fix.diff` the change tried for recommendations 1 and 3.
I deleted the test copies of Bloom. To run it again, put a Bloom's `output/Debug/AnyCPU`, `output/browser` and `DistFiles` in `apps/<app>/`.

    bash scripts/run.sh <app> <collection folder> <name> <times>
    py scripts/geo.py runs/<name>/r1                  # picture frames and positions
    py scripts/compact.py runs/<name> r1 r2           # what differs between two runs
