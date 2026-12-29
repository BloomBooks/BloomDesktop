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
| a variable that counts rounds with other words each time | a page for each round, with one `score` |
| a counter, a clock, or several moves that depend on each other | `script`: the skill [games-scripted](../games-scripted/SKILL.md) |

4. Add the page to `plan.json`, in its place among the others, as [plan.md](plan.md) says. The pictures and sounds are in `resources/` of the activity's folder, by the names in the rules. `slide-<number>.png` in the work folder is what stands
   behind the things that move: use it as `background` if it is there.
5. Build with `--plan`.

If the rules are longer than about two pages for one slide, or the slide draws its questions from a table of numbers, tell the person what it will cost before you go on, and that leaving out this one slide is possible too.
