# What the three plans showed about `design.md`

Three agents each planned one real game against `design.md` alone, without `requirements.md`:

- `currency.md`: the Ethiopian Money Game (Amharic, with English as the second language)
- `suma.md`: Luis Reyes's "Actividad de suma de números hasta de cuatro cifras"
- `mayor-menor.md`: Luis Reyes's "Juego divertido de Matemática: Mayor que, menor que e igual que"

`design.md` is left as the plans tested it. Every change below is a proposal for it.

## How the plans were checked

I checked a sample of each plan's claims against the decoded data and against `design.md`. All the
claims in the sample held:

- **Currency:** the 18 make-an-amount targets of Levels 2 to 4, and the three count-the-pile
  questions (piles of 70, 55 and 190 with their options), against `Ethiopian Money Game.summary.txt`.
  `Intl.NumberFormat("am")` writes 1350 as "1,350", as the plan says.
- **Suma:** the try limits (3 on the drag questions, 6 on the typed ones, 1 on true or false, 5 on
  the pyramids). Slide 12's tiles are 8, 9, 2, 1 and the distractor 6. The game has no `playAudio`
  action at all. `es-SV` writes "4,763" and `es` writes "4763".
- **Mayor-menor:** the try limits are 2, 1, 1, 2, 3, 3, 3, 3, 3, 2 on slides 2 to 11. Only slides 6 to
  10 have a video. Only slides 3 and 6 to 11 play a result sound. The data has nine mirrored
  pictures (`"fh": 1`).

The plans also correct the surveys, and through them `requirements.md`, in four places:

- In the mayor-menor game only five of the ten questions have a signed video. The survey's "a LESSA
  video on each" holds only for slides 6 to 9.
- The mayor-menor game mirrors some crocodile pictures. Slide 3's tiles are therefore "<", ">" and
  "=", and slide 11's row is ">, <, =, >, <". The survey has ">, >, =, >, >".
- The suma game plays no sound. The mayor-menor game plays none on slides 2, 4 and 5. So
  `requirements.md`'s line "One set of Correct and Incorrect pop-ups with sounds serves every
  question" is true of the text and the pictures, but not of the sounds.
- In the suma game the letters "UM C D U" are part of the instruction sentence. The table has no
  column headings.

## Does the design support each game as written?

**The currency game: mostly.** The design carries both kinds of task: make an amount, with rows of
targets and the pocket as the script's own settings, and count the pile, with each pile's pictures
as elements that belong to a row. It also carries the Amharic sentence with the amount in the
middle, the badge, the shuffled targets, the two tries, Try Again that keeps the table, and the
second language. A slot in each language's text puts the amount where that language needs it.
Five things a player would see come out differently:

- After the second wrong answer the player reads "Try again" where the author wrote "Incorrect".
- Check with no option chosen counts as a wrong try. The original shows "Incomplete" and uses no
  try.
- Amounts are written "1,350" where the book writes "1350".
- There is no level menu, and nothing takes the player back to one after a level.
- The Check button shows before the player has dismissed the opening sentence.

**The suma game: every question plays; the quiz around the questions does not.** All 14 questions
play with their real values, tries, result screens and signed clips. They take seven game pages that
add to one score, because the design gives a page one script and the author put the explanations and
the kinds of question in a set order. The design cannot reproduce:

- the report with its percentage and 80% pass mark
- "Revisar Curso", the review of the answers
- the button that restarts the quiz
- "Incompleto"
- the rule that a player cannot skip a question

The result screens would also play sounds that this game does not have. The plan had to describe
the blanks of the addition pyramids as percentages of a picture. And the sums that the scripts draw
show as empty boxes on the Edit tab and in a PDF.

**The mayor-menor game: every question plays, with more strain than in suma; the quiz around them
does not.** The ten questions take seven game pages. The design has nowhere to keep a drag
question's key ("this target takes this tile"), so the plan uses the attributes of Bloom's own drag
games (`data-draggable-id`, `data-target-of`), which `design.md` never mentions. On the page that
holds the four word puzzles, the script cannot tell which tiles belong to the current row, because
`startGame` is not given the row's elements. The plan resorts to reading which elements are
visible. The report, review, restart, "Incompleto" and the rule against skipping are lost here as
in suma. Three questions need silent result screens.

## Changes to the design that the plans needed, most important first

1. **An answer that is not finished yet.** Needed by all three games: currency (count the pile),
   suma and mayor-menor. Today §3.2 and §4.4 count every press of Check as right or wrong, so an
   empty answer uses a try. On the mayor-menor questions that allow one try, an early press ends
   the question. *Recommendation:* `isPlayersAnswerRight` may answer that the answer is not
   finished. Bloom then shows the author's message for it, laid out like the Correct and Wrong
   screens, with a button that takes it away. No try is used. A script can also use this to ignore
   Check on an empty table, as the Thai and PNG builds do.

2. **A report for a score shared by several pages.** Needed by suma and mayor-menor. §4.13 has no
   report, and no `host` function reads the shared score, so not even a script on a report page can
   show it. The plans also found that §4.13 does not say what the total counts:
   - whether "out of 14" means every task on the pages of the score, or only the tasks played
   - what a skipped page counts for
   - what playing one page again does to the total

   *Recommendation:* a report that Bloom fills for a named score. It shows tasks right out of all
   the tasks on the pages of that score, the points, the percentage, and passed or not against a
   pass mark that the author sets. It has a button that clears the score and starts the quiz again.
   Playing a page again replaces that page's share of the total. The review stays on the list of
   things the model does not cover. The plans found that each script's `showRightAnswer` would
   serve one.

3. **Keeping the player on a game page until it is finished.** Needed by suma and mayor-menor.
   Following §1.2's advice to split a quiz into pages turns every page boundary into a place where
   the player can skip a question, which the author made impossible. *Recommendation:* a page
   setting under which bloom-player does not turn away from the page until the page is finished.
   It is off by default.

4. **Give `startGame` the row's elements, and let a value list element ids.** Needed by
   mayor-menor and suma (the pyramids). *Recommendation:* `startGame` also receives the ids from
   the row's `showElements`. A value kind holds a list of element ids, or pairs of them for a drag
   key. Also say how Bloom hides the other rows' elements.

5. **Where a drag question's key lives.** Needed by mayor-menor, and suma's drag pages work out
   their keys from the sum. *Recommendation:* the design adopts Bloom's drag attributes
   (`data-draggable-id` on a tile, `data-target-of` on its target) for scripted pages. It also says
   that Bloom's own drag-game code stays off a page with `data-game-script`.

6. **A different screen when the tries run out.** Needed by currency: every currency book shows
   "Try again" and then "Incorrect". The Reyes games use the same text with a different button,
   which the design already does. *Recommendation:* elements on the Wrong tab can be marked to
   show only when the tries are used up, or only while tries remain.

7. **Result sounds: where they come from, and none.** Needed by suma (no sound anywhere),
   mayor-menor (none on three questions) and currency (the sound of a button press). §4.5 and §4.6
   say "its sound" without naming the source. *Recommendation:* the result screens use
   `data-correct-sound` and `data-wrong-sound`, and a value on each attribute means silence. The
   plans did not need a per-row sound once each question with its own sound has its own page.

8. **The words on Bloom's buttons.** Needed by all three. The authors wrote "Enviar", "ACEPTAR",
   "Continuar" and "Volver a intentarlo", and in Amharic "ይፈትሹ" and "ቀጥሎ". The design does not say
   where the labels come from, and Bloom may have no Amharic for them. *Recommendation:* see
   question 4 below.

9. **Going to a chosen page.** Needed by currency: the level menu, and the return to it after a
   level. The `host` has only `goToNextPage` and `goToContentsPage`, the contents page is not
   defined, and §4.11's Next always turns to the next page. *Recommendation:* `host.goToPage(pageId)`
   and a page setting for where the Next of a finished page goes.

10. **Digit grouping.** Needed by currency (all 15 books write "1350") and suma (whose commas
    appear only with the tag `es-SV`, not `es`). *Recommendation:* the slot says whether to group,
    with `data-game-grouping` "none" or following the language, and `host.writeNumber` takes the
    same choice. The design should also say that the exact language tag decides the separators.

11. **Holding back Check until the game is ready.** Needed by currency: the sentence pop-up with
    OK opens each task. *Recommendation:* the script may ask Bloom to show the Check button later,
    with a `host` function that shows it, under a page setting that says the script will do so.

12. **How a script finds page elements.** Needed by all three. Every plan used `data-game-role`,
    which only §5's example shows. *Recommendation:* define it in §2 as the way a script finds an
    element of the page, and say that the author sets it as the AI does, by editing the page.

13. **Resume.** Needed by suma and mayor-menor. §4.12 saves no tries for a task that was half
    played, so leaving and coming back gives the player fresh tries. Which page the book reopens at
    is not designed. *Recommendation:* save the tries used on the current task.

14. **Result screens shared by pages.** Needed by suma and mayor-menor: the same Correct and Wrong
    content is copied onto seven pages. *Recommendation:* pages that name the same `addScoreTo` may
    take their result screens from one of them. Alternatively, they could take them from a page
    with the class `bloom-game-data-page`.

15. **Smaller gaps:**
    - Allow a row with no values (mayor-menor's drag rows differ only in elements and tries).
    - Say whether a script may import another file of the book (two mayor-menor scripts share
      video-button code).
    - Video:
      - whether a video that no row names starts at all
      - whether Bloom pauses the video when a result shows or the task stops
      - what controls the video has; both Reyes plans built play, pause and replay into their
        scripts
    - Typed answers: say whether `doesTypedNumberMatch` reads "8," as 8, and offer an exact
      comparison against a list for authors who refused "08".
    - Slots:
      - fill several slots from one list (the five options of a currency question)
      - warn when a language's text lacks a slot
      - say whether a script may hide a text box that holds a slot
    - Say whether a new play of a finished page shuffles again.
    - Let a page show no score: the currency books keep none.
    - Say whether "+" and "=" drawn by a script count as words that a script may not hold.

16. **What a script draws is invisible outside Play.** Needed by suma. Its vertical sums are drawn
    by the scripts, so the Edit tab, the thumbnails and a PDF show empty boxes. This works against
    "What a game page must be" in the make-bloom-game skill. No plan proposed a fix. Two ways out:
    the author places the grid's cells as elements, or Bloom fills the cells from the row the way it
    fills slots.

## Behaviors that no plan could support

| Behavior | Game | Why |
|---|---|---|
| The report: right out of total, score, percentage, passed or not at 80% | suma, mayor-menor | §4.13 has no report, and no `host` function reads a shared score |
| "Revisar Curso": every question again with the right answers shown | suma, mayor-menor | no review |
| A button that restarts the whole quiz | suma, mayor-menor | no restart of pages or of a shared score |
| "Incompleto" / "Incomplete", which uses no try | all three | §4.4 has only right and wrong |
| No skipping a question; no going back to an answered one | suma, mayor-menor | §4.14 lets the reader turn any page |
| The author's own words on the submit, try again and continue buttons | all three | Bloom's buttons, and the design does not say whose words they show |
| "Incorrect" after the last try, different from "Try again" | currency | one Wrong screen |
| A level menu, and returning to it after a level | currency | the plan used Bloom's link-to-page buttons, outside the design; no return |
| "Quit this game?" from the in-game menu | currency | no quit; the player turns the page |
| A click sound when a pop-up's button is pressed | currency | Bloom's buttons have no sound |
| The sentence pop-up whose OK must come before Check | currency | Bloom shows Check at the start of every task |
| Amounts written without digit grouping ("1350") | currency | §2.4 always groups |
| Silent result screens | suma, mayor-menor | §4.3 falls back to Bloom's default sounds |
| Resume that keeps the tries used and half-done answers | suma, mayor-menor | §4.12 restarts a half-played task with its tries back |
| A blank screen with its own Next between tasks | currency | §4.10 goes straight on; the plan recommends not reproducing this |
| Choosing the language on a screen inside the game | currency | the player's language comes from the book, and how the player picks it is not designed |

The plans drop the copying errors that the surveys list as errors rather than reproduce them: the
wrong symbols, the missing spaces in the Amharic sentence, the English "Incomplete" and resume text,
and the debug panel.

## Questions for John

1. **When a player presses Check on an answer that is not finished, what happens?**
   - (a) The script may answer "not finished". Bloom shows the author's message for it and counts
     no try. *Recommended:* all three authors built this.
   - (b) Bloom ignores the press, and the script answers as today. This is what the Thai and PNG
     currency builds do.
   - (c) It counts as a wrong try. This is the design as it stands.

2. **Does the first version have a report for a quiz that spans several pages?**
   - (a) Bloom fills a report for a named score: right out of total, the percentage, and passed or
     not against an author's pass mark, with a button that starts the quiz again. *Recommended:*
     both Reyes games have one, and without it the score across pages has nowhere to show.
   - (b) `host` gets a function that reads a shared score, and authors script their own report page.
   - (c) No report in the first version. It stays on the list.

3. **May an author keep the player on a game page until it is finished?**
   - (a) Yes, as a page setting that is off by default. *Recommended:* a quiz split into pages is
     otherwise easy to skip through, which the author ruled out.
   - (b) No: the reader can always turn the page.

4. **Whose words are on the Check, Try Again, Show Answer and Next buttons?**
   - (a) Bloom's, translated into the reader's interface language.
   - (b) Bloom's by default, and a page may give its own words in each language, as text boxes it
     holds. *Recommended:* the authors chose their own words, and Bloom may have no Amharic.

5. **Can a game send the player to a chosen page, such as a level menu?**
   - (a) Yes: `host.goToPage(pageId)`, and a page setting for where the Next of a finished page
     goes. *Recommended:* the currency books are built around a level menu.
   - (b) No: levels are pages in book order, and the reader turns pages.

6. **What does Try Again do when a page does not say?** All three games keep the player's work,
   as do the bean game and every currency book.
   - (a) Keep the player's work. *Recommended.*
   - (b) A fresh start.

7. **Can the Wrong screen differ when the tries have run out?**
   - (a) Yes: elements on the Wrong tab can be marked to show only then, or only while tries
     remain. *Recommended.*
   - (b) No: one Wrong screen, with Next in place of Try Again.

8. **Is a quiz of several kinds of question several pages, or one?**
   - (a) Several pages, each with one script, adding to one score, with result screens and settings
     shared between them. *Recommended:* this keeps each script simple, and questions 2 and 3 above
     remove the problems the plans hit.
   - (b) One page whose rows can each name a different script.

## Additions for the requirements file's table "What authors built on purpose that the model does not cover yet"

| What the author built | Where it was found | Where it stands |
|---|---|---|
| Different words and pictures after the last wrong try ("Incorrect") from after an earlier one ("Try again") | The currency games | Not in the model |
| A level menu, and a return to it after each level | The currency games | Not in the model: a game cannot go to a chosen page |
| A question that opens with a sentence to read and dismiss before the player can answer | The currency games | Not in the model: Bloom shows Check at once |
| Amounts written without digit grouping | The currency games (all 15) | Not in the model: slots always group |
| The author's own words on the buttons ("Enviar", "Continuar", "Volver a intentarlo"; "ይፈትሹ", "ቀጥሎ") | Luis Reyes's games; the currency games | Not in the model |
| Questions with no result sound beside questions with one, and games with no sound at all | Luis Reyes's games | Not in the model: Bloom plays its default sounds |
| No going back to a question already answered | Luis Reyes's games | Not in the model |
| Resume that keeps the tries used and the answers of a half-done question | Luis Reyes's games | Not in the model: a half-played task starts again with its tries back |
| A drag question whose key is "this target takes this tile", for several targets | Luis Reyes's games | Not in the model: no value holds a list of element ids |
| A sound on pressing a pop-up's button | The currency games | Not in the model |
| A choice of language inside the game | The currency games | Partly: every word is in the book's languages, and how the player picks one is not designed |

The row "A message when the player submits with nothing answered" already in the table should name
the currency games as well. The plans also confirm that the message uses no try.
