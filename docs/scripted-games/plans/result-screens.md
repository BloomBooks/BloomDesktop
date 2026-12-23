# Result screens: on every page, or a page of their own

John answered the fourth question of the form of four questions ("does Bloom keep the result
screens and the settings the same on every page of a score, or does Duplicate Page copy them once
and the author keeps them in step?") with: "Discuss this first. You might need to make me a mock
up so that I can even see what you're talking about, but it occurs to me that we should consider
whether a results screen is a new page in Bloom." This file works that idea through beside the
other courses. The sketches are in `result-screens-mockups.html`. Nothing here is decided.
Written 19 December 2026.

The example throughout is "Las vocales" by FUDIPES (`match-audio-and-word.md`), which under the
design is 29 game pages: 25 vowel questions as Multiple Choice with Pictures pages, two Drag Images
to Targets pages, one Order Words page and one Drag Sound to Word page (`findings-2.md`). The task
treats them as one score; in the original each vowel's widget and the review had their own report,
so they could as well be six scores, and nothing below depends on which. Every one of the 29 has
the same Correct screen (the emoji raising both hands, `res_10266.gif`, and the word "Correcto")
and the same Wrong screen (the face `res_10265.svg` and "Incorrecto").

## 1. How the Correct and Wrong tabs work today

Read in this worktree (BloomDesktop, branch `games-from-ai`) and in bloom-player at
`D:\bloom-player-BloomBooks` (commit a509628, 10 December 2026).

- **They are elements of the game page itself.** A result element is an ordinary canvas element of
  the page with the class `drag-item-correct` or `drag-item-wrong`. The Games template's pages carry
  four: on the Correct side a theme-colored rectangle and the gif `smiling-flowers.gif`, on the
  Wrong side a rectangle and `sad-face.gif` (`src/content/templates/template books/Games/Games.html`,
  lines 378 to 457 for the first page type). The template's result screens have no text.
- **The tabs are states of one page, not other pages.** Bloom puts one of the classes
  `drag-activity-start`, `-correct`, `-wrong`, `-play` on the element that holds the page, and
  `Games2027.less` decides what shows: result elements are `display: none` (lines 38 to 41) except
  under `drag-activity-correct` or `-wrong` (lines 42 to 48), where they come in front of the
  targets. In the Correct and Wrong tabs the other canvas elements are still drawn but take no
  clicks (lines 73 to 82), and the pieces are hidden (lines 52 to 57). So the Correct tab is the
  game page with extra elements on top.
- **What an author puts on them.** Anything a canvas element can be: a picture, a gif, text, a
  video, a rectangle. On the Correct or Wrong tab the Game tool shows `CorrectWrongControls`, and
  whatever the author adds there gets the tab's class (`GameTool.tsx`, lines 1489 to 1515,
  `classToAddToItems`). The tab also sets the page's result sound, `data-correct-sound` or
  `data-wrong-sound`.
- **How bloom-player shows them, and for how long.** On Check, `performCheck` compares the
  positions and calls `showCorrectOrWrongItems` (`src/shared/dragActivityRuntime.ts`, lines 890 to
  902 and 1048 to 1081). That sets `drag-activity-correct` or `-wrong` on the page's parent
  (`classSetter`, lines 917 to 927), plays the result sound, then plays any video and recorded text
  among the result elements. In Play both classes are present with `drag-activity-play`, and the
  pieces that sit on targets stay visible (`Games2027.less`, lines 63 to 68), so the player sees the
  result over their own answer. There is no timer. The Correct screen stays until the page is
  left; the Wrong screen stays until Try Again (`performTryAgain`, lines 904 to 915, which removes
  the classes and puts the pieces back) or Show Answer (`showCorrect`, line 686, which sets
  `drag-activity-solution`). Multiple Choice on this branch uses the same classes and the same
  `showCorrectOrWrongItems` (`multipleChoiceRuntime.ts`, lines 114 to 141 and 292 to 310).
- **The buttons belong to the game page.** Check, Try Again and Show Answer are fixed
  `page-content` buttons of each game page, not canvas elements (`Games.html`, lines 571 to 588),
  and `prepareActivity` listens to them on that page (`dragActivityRuntime.ts`, lines 236 to 261).
  CSS shows Check in play, hides it after an answer, and shows Try Again and Show Answer only under
  `drag-activity-wrong` (`Games2027.less`, lines 152 to 158 and 226 to 257). Their work is on the game
  page: Try Again moves its pieces back, Show Answer moves them onto its targets. A game page today
  has no Next button; the player turns the page.
- **Narration.** bloom-player does not read result elements when the page opens
  (`dragActivityRuntime.ts`, lines 537 to 542); it plays their recordings after the result sound.
- **Translators.** A text result element is a translation group like any other, so a translator
  meets "Correcto" on every game page, on the Correct tab, and records it there for each page.

## 2. Can a book keep a page that the reader does not turn to?

`requirements.md` lists this under "To check before building". The answer today is no, in both
programs.

- **bloom-player makes every page a slide.** It takes every element with the class `bloom-page`
  (`src/bloom-player-core.tsx`, line 934) and pushes each one into the pages that the reader turns
  through (lines 976 to 1044). The one exception is the host's option `skipActivities`
  (`bloom-player-controls.tsx`, line 1188, from the URL parameter), which leaves out every activity
  page, that is every page with `bloom-interactive-page` and the older quiz kinds (`isActivityPage`,
  lines 962 to 970, which the comment says must agree with `HtmlDom.HasActivityPages` in Bloom). It
  is all or nothing and chosen by the host, not by the book.
- **Bloom removes a page from a publication; it does not keep one out of sight.** The Translation
  Instructions page of the Special template carries `bloom-noreader bloom-nonprinting screen-only`
  (`src/content/templates/template books/Special/Special.pug`, line 20). `bloom-noreader` makes
  `Book.RemoveNonPublishablePages` delete the page from the BloomPub (`src/BloomExe/Book/Book.cs`,
  lines 6237 to 6248); `bloom-nonprinting` makes the PDF leave it out (`Book.cs`, lines 4706 to
  4709) and so does the ePUB (`src/BloomExe/Publish/Epub/EpubMaker.cs`, lines 1660 to 1661). The
  page exists only in the editor.
- **Game pages print.** The feature `Game` (pages of the Game tool, not widgets) is published to
  BloomPub and PDF and removed from ePUB and video
  (`src/BloomExe/SubscriptionAndFeatures/FeatureRegistry.cs`, lines 145 to 164). In a PDF a game
  page shows its Start state, so its result elements do not print.
- **Shared data across pages exists for text.** Bloom keeps every element with the same `data-book`
  key and language the same across the book, through the book's data div (`BookData.cs`, the
  gathering at line 1477 and the writing at lines 412 to 436). I did not check whether it works for
  a key that a canvas element of a game page invents (design §4.19 has this as "To check").

So a result page needs new code in both programs: bloom-player must keep a page out of the slides
and still have it; Bloom must say so on the page and leave it out of the PDF without deleting it
from the BloomPub.

## 3. The courses

### a. As today: each game page has its own; Duplicate Page copies them once

- **Author.** Sets up the Correct and Wrong tabs on the first page; every later page made with
  Duplicate Page has a copy. To change the Wrong screen later (another picture, a word, a sign
  video), the author opens each game page's Wrong tab and makes the change again: 29 times in "Las
  vocales". Pages added from the Games template instead of duplicated come with the template's
  flowers and sad face, and the author must notice and replace them.
- **Translator.** Translates "Correcto" and "Incorrecto" on every page, 29 times each, on tabs
  that the translator must know to open; records each with the Talking Book tool 29 times. A
  version in another sign language replaces a result video 29 times.
- **Player.** Sees the screens as today, over their answer.
- **Books that exist today.** Unchanged.
- **To build.** Nothing.

### b. Each page keeps its own, and Bloom copies an edit to every page of the score (design §4.19)

- **Author.** Changes the Wrong tab on any page of the score; on leaving the page, Bloom copies that
  tab's elements and the result sound to the other pages of the score. The Game tool would say so
  ("This Wrong screen is shared by the 29 pages of the score las-vocales").
- **Translator.** Translates on one page, and Bloom copies the translation to the others. Each
  page still carries its copy, so a translator paging through sees "Correcto" already translated.
- **Player.** As today.
- **Books that exist today.** Unchanged until an author edits a result tab on a page that names a
  score; a book whose pages name no score is never touched.
- **To build.** In Bloom only: on leaving a game page whose result tab changed, find the other
  pages of its score in the book and replace their result elements and sounds. bloom-player:
  nothing.
- **Costs.** Bloom writes 28 pages for one edit, so undo, Team Collection check-out of pages and
  the history of the book see 28 changes the author did not make by hand. Two pages of one score
  that were deliberately different (a picture of the right animal on each) cannot stay so. A
  result element that depends on the page (§4.22, a response to one wrong choice) must not be
  copied, so Bloom must tell those apart. A page that leaves the score keeps its last copy.

### c. A result screen is a page of the book (John's idea)

The result screens live on a page of their own, which the reader never turns to. A game page that
uses it shows that page's Correct or Wrong elements when the answer is checked.

**c1. One result page with Correct and Wrong tabs.** One page type, "Result page" (or one each,
"Correct page" and "Wrong page"; see below), added from the Games template like any game page.
It has only the tabs Correct and Wrong, edited with the same controls as a game page's tabs
today, and the result sounds. A single page holding both is the smaller change: the Game tool's
Correct and Wrong tabs already exist, and one page carries both sounds. Two pages would let a book
mix one Wrong page with two Correct pages, which nobody has asked for.

**Shown over the game page, or in its place.**

- *Over the game page* (as today). In Play, Bloom draws the result page's Correct or Wrong elements
  over the game page, where they sit on the result page (both pages have the book's page size), and
  the player still sees their answer under them. The game page's Try Again and Show Answer work as
  today because the player never leaves the page. bloom-player change: when Check reports a result,
  copy the elements of the result page into the game page's canvas while the result shows, and take
  them away on Try Again, Show Answer or leaving the page. Positions are page positions; a result
  page laid out for a game page whose canvas is the full page fits any game page of the book.
- *In place of the game page.* bloom-player shows the result page instead, as if turning to it,
  and Try Again turns back. Simpler in bloom-player, but the player no longer sees what they
  answered, the Wrong screen cannot point at the wrong choice, and Try Again and Show Answer must
  move from the game page to the result page and act on another page. ActivePresenter's feedback
  layers, which the surveyed authors used, lie over the slide. I would not offer this one.

**How a game page says which result page it uses.** An attribute on the game page,
`data-game-result-page="<page id>"`, set by the Game tool. With none, Bloom looks, in order:

1. at the game page's own result elements: if it has any, it uses them, as every game page of a
   book that exists today does;
2. at the result page of its score: the result page whose `addScoreTo` is the page's;
3. at the book's result page, if the book has exactly one;
4. otherwise at Bloom's built-in screens (the template's flowers and sad face, drawn by Bloom).

When an author adds a game page to a book that has a result page, Bloom leaves the template's
result elements off the new page, so rule 2 or 3 applies. The game page's Correct and Wrong tabs
then show the result page's elements, greyed, with "From the result page (page 41). Go there. Give
this page its own." In the editor's Play tab the editor holds only the current page (design §1.1),
so Bloom fetches the result page's elements from the book, as it does for shared data.

**Elements that depend on the wrong answer given (§4.22).** `data-game-shows-for` names a choice or
piece of one game page, so such elements stay on that game page's own Wrong tab. A game page may
have both: Bloom shows the result page's Wrong elements and, on top, the game page's own elements
for the answer given. Rule 1 above then reads "own result elements that are not marked
`data-game-shows-for`".

**Where Try Again, Show Answer and Next live.** On the game page, as today, because they act on its
pieces and its tasks. The result page carries no buttons.

**The score at the end.** John put off a report because it would need a fifth tab. A page of its
own avoids that, but it should not be the result page: the result page is shown over every answer,
while the score is shown once. Proposed instead: a page type "Score page", an ordinary page in the
reading order, placed after the last game page of its score, with slots (§2.4) that bloom-player
fills with the score's tasks right, tasks played and points (`readScore`, §3.3) and a Play again
button for the score (§4.11). The player reaches it by turning the page, as they reached
ActivePresenter's report slide. In the editor and the PDF its slots show placeholders. This is
cheaper than a tab, but it is a report, which John decided against for the first version; it is
here only because the idea makes it cheap.

**Marked as not in the reading order.** The page carries a class, `bloom-game-result-page`, which:
in bloom-player keeps it out of the slides, the page numbers and the page count; in the PDF and
ePUB leaves it out, as `bloom-nonprinting` does; in the BloomPub keeps it. In the editor's page
list it shows with a mark ("Result page, not read") and can sit anywhere; Bloom does not number it.

**On paper.** The result page does not print. The game pages print in their Start state, as today.
A teacher who prints the book loses nothing that a printed game had.

- **Author.** Changes the Wrong screen once, on the result page. Adds a game page and gets the
  book's results with no work. Makes one page different by giving it its own (the link on its
  Wrong tab).
- **Translator.** Translates "Correcto" and "Incorrecto" once, on a page they reach by paging
  through the book like any other; records each once. A sign-language version replaces one video.
- **Player.** Sees the same screens, over their answer.
- **Books that exist today.** Unchanged: their game pages have their own result elements (rule 1).
  An author who wants a result page adds one and, per page, clears the page's own elements, or uses
  a command "Use the result page on all game pages" that clears them on every page that has the
  template's elements or the same elements as the result page.
- **Older bloom-player.** A player in use today would show the result page as an ordinary page in
  the reading order, with nothing visible on it (its elements are `drag-item-correct` and
  `drag-item-wrong`, hidden outside a result state), and game pages that use it would show no
  result screen. Under §9 of the design (decided: an old player lets the reader look at the book
  and shows a message on the game pages), the result page needs the same message text box, and
  the game pages' message covers the missing screens.
- **To build.** Bloom: the page type in the Games template; the class and its handling in the page
  list, page numbering, PDF and ePUB; the rule for which result page a game page uses; showing the
  result page's elements greyed on a game page's tabs; fetching them for the editor's Play tab; a
  feature entry (§9.3). bloom-player: keep pages with the class out of the slides and the page
  numbers; copy the result page's elements onto the game page while a result shows. Both programs
  share `dragActivityRuntime.ts`, so the copying is written once.

### d. Other courses that the reading suggests

**d1. Result screens on a page of shared data.** The design already proposes pages of shared data
for things (§2.5), and `cat-and-dog-hats.md` §6.5 suggested result screens there. It is c with a
general page instead of a page type: the same new code in bloom-player and Bloom, but the author
finds the result screens among words and pictures on a data page, and the Game tool's Correct and
Wrong tabs cannot be reused on it. No better than c.

**d2. Keep each page's copy and tie the text with `data-book`.** Result text boxes carry one
`data-book` key ("gameCorrectWord"), so Bloom keeps the text the same on every page, as it does for
the title. The translator translates once. Pictures, videos, sounds and layout are still per page,
so changing the Wrong picture is still 29 edits. Little to build if `data-book` works on canvas
elements of game pages (not checked). It helps the translator and not the author.

**d3. Result screens without words, chosen once for the book.** The Games template's own result
screens are a picture and a sound, with no text. If the Game tool offered a book-level choice of
result pictures and sounds (beside its theme chooser, `ThemeChooser` in `GameTool.tsx`, line 1393),
stored once for the book, nothing would need translating or keeping in step. It would not carry
"Correcto" or a sign video, which "Las vocales" has; those would still need a or c. It could be the
fourth rule of c: Bloom's built-in screens, chosen per book.

## 4. Recommendation

Course c1, shown over the game page: one result page with Correct and Wrong tabs, which the
book's game pages use unless they have their own, kept out of the reading order and off paper;
elements for a particular wrong answer stay on their game page; the buttons stay on the game page.
It is the only course in which an author changes a screen once and a translator translates and
records it once, and it leaves every existing book as it is. The score page is a separate,
ordinary page, offered only if John wants a report after all.

What would change it:

- If keeping a page out of bloom-player's slides is harder than it looks (the page chooser, page
  numbers, `pagesToGroupForAnalytics`, the swiper's indexes and `goToPage` all assume one slide per
  page), course b gets the same author and translator result with no bloom-player change, at the
  cost of Bloom rewriting pages behind the author.
- If most books keep the template's word-free screens, the problem is small, and d3 (a book-level
  choice) or even a covers them.
- If John wants old Bloom Readers to show result screens on new books, only a and b do that,
  because only they keep the elements on the game page.

## 5. What I did not check

- Whether copying another page's canvas elements into a game page while a result shows works with
  bloom-player's scaling, comical bubbles and videos.
- Whether `data-book` keeps a canvas element's text in step across pages (d2).
- How Team Collections treat a change that Bloom makes to 28 pages at once (b).
- What Duplicate Page does with a video element's file: copies it or shares it.
- How many books on Bloom Library change the template's result screens at all.
