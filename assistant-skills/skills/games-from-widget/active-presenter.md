# What the tool leaves to you in an ActivePresenter activity

Read this only when `convert-widget.mjs` printed a line in capitals. It converts by itself: dragging to places, choosing one or several answers, true or false, putting in order, typing, tapping places in a picture, slides with a video or
words that speak, and the game in which a word shows and the reader taps its picture. What is left is a slide on which the author made rules from variables, such as a sum of money, a menu or a counter.

1. **Read the file `rules-<slide>.txt`** that the line names. It lists every object with its place, words and picture, and says in words what happens when it is tapped or something is dropped on it, and on which variable that depends.
2. **Play the slide once** if the rules do not make it clear: `play-page.mjs "<book>" --page <number of the old page> --out <folder> --steps "slide 813; list; shot start; tap …; shot after"`.
3. **Find the simplest page that plays the same**:

| The rules are | The new page |
| --- | --- |
| a tap on the right thing, and nothing to remember | `choose`, with `showsMarkers: false` and the setting `showCheckButton: false` |
| things that must make an amount or a number | `drag`, when every piece counts the same: `holds: "any"` and `count`. With notes or coins of different values, `script` |
| a menu whose buttons go to slides | no script: a `page` with items that have `goTo` |
| a variable that counts rounds with different inputs each time | one page with rounds: the section below |
| a counter, a clock, or several moves that depend on each other | `script`: the skill [games-scripted](../games-scripted/SKILL.md) |

4. If the tool says that slides PLAY BY THE SAME RULES, read the next section. Otherwise go on.
5. Add the page to `plan.json`, in its place among the others, as [plan.md](plan.md) says. The pictures and sounds are in `resources/` of the activity's folder, by the names in the rules. `slide-<number>.png` in the work folder is what stands
   behind the things that move: use it as `background` if it is there.
6. Build with `--plan`.

## Slides that are rounds of one game

An activity of 56 sums can be 56 slides that differ in two numbers. It is one game, and a page of Bloom plays all its rounds.

1. **Find what each round needs.** The table `same-rules-<slide>.txt` has a line for each slide and a column for each thing that differs. Leave out what the script can work out: with "3 x 5 =" and the answer 15, the values are 3 and 5.
2. **Look for a line that does not fit**, such as an answer that is not the product. It may be meant, or a mistake of the author. Tell the person, and do not change it silently. A slide outside the group may be nearly the same: compare its rules.
3. **Look for levels.** A column with the same value for some slides, such as the name of a score, often says which slides belong together. Make a page for each level, all with one script and with their own rounds, so that the menu and the scores stay as they are.
4. **Write one script** that takes the values of a round, and describes them for the person: [games-scripted](../games-scripted/SKILL.md) and its [rounds.md](../games-scripted/rounds.md).
5. **Keep the draw.** If the original shuffles its questions, set `"shuffleTasks": true`. If it draws 10 of 16, add `"stopAfterTasks": 10`.

**Rounds that differ in words to translate, recordings or pictures are pages of their own**, because the person changes those on a page.

When estimating a custom activity, count the distinct interactions to build and check. A table of questions can feed one interaction.
