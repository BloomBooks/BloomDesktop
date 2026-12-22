# The books converted so far

The converted books are in John's collections, or in `Games2027-es-2` for Actividad de suma. `mapping.md` says what each proved.

| Book | Id | Features it used | What it taught |
|---|---|---|---|
| Ethiopian Money Game | ZVv1PUGcT5 | Menu with links; Multiple Choice with Text (3 pages); Custom Game with `makeAnAmount.js` (18 pages); `data-target-holds`, `data-target-accepts`; every setting except `shuffleOptions` | One amount is one page, because only a script can change a number in a sentence. It was converted without playing the original, so nobody noticed that Level 1 shuffles its answers. It was laid out in Amharic only, so its English words sit in the wrong place. |
| 6: Unscramble the Sentence | yIIwnVLnbE | Order Words; tries; result sounds; a recorded title bar | The template's 30 pt words run off the page. Check the published book, because its recordings can be missing. |
| 04 - Cat and Dog and the Hats | rtOOF9ET1T | Custom Game with pictures, and with words into gaps; Multiple Choice with Text, and as True/False; `data-target-accepts`; pieces with no target; 1 and 3 tries; `shuffleOptions`; one `addScoreTo` over five pages; no script | Game pages are blank for a language that the widget lacked. Slides of a random pool must be reached by playing. |
| Mayúsculas y minúsculas | eY3pGsdxXV | 17 pages, no script, in Spanish with sign language videos: Match Word with Image; drag pages; four with `data-target-holds` and `data-target-count`; four with places that share an id; Order Words of syllables; `shuffleOptions`; one score over 17 pages; sounds `none` | The first by an agent with no earlier knowledge. All its pages were rebuilt three times, for tiles that were too low and words off center: look at one page of each kind first. Two hidden questions made a perfect game score 89 % in the original. |
| Actividad de suma de números hasta de cuatro cifras | YWNw1poRVE | Ten game pages with 14 questions, in Spanish with sign language videos: Custom Game with three scripts (`example-sumWithTiles.js`, and two with typed answers); several rows in `data-game-tasks`; `prepareDraggables`; true or false; tries of 1, 3, 5 and 6; one score that counts tasks | The first with scripts written for it and with typed answers. Its widget froze Bloom's Edit tab every time. Its videos need Chrome. |
| Mayor que, menor que e igual que | M3Xtl85XIP | Ten pages, no script, in Spanish with sign language videos: signs into the cells of a picture; letters into the places of a word; words to pictures; True/False that shuffles; Order Words with a comma and labels of two words; tries of 1, 2 and 3; one score of 10; a closing page whose button starts the score again | By an agent new to the work. The widget ended Bloom's page process twice. Videos were stretched in their files, and one picture was mirrored on its slide. The book's language tag was not the collection's. |
| Measure the Object | Dj9xlsCT7H | Four Multiple Choice pages with a ruler that moves freely (`data-drop-anywhere`); two tries; `shuffleOptions`; one score; a closing page with a restart button | The ruler and the objects must keep one scale: check each length on the finished page. The ruler stays in sight with the result only in a book that was published by a Bloom with BloomDesktop PR 9426. |

Two books were stopped before anything was built: Market Game, for its licence, and Las vocales, for its size (`books.md`).

## Where the time went

Minutes, from the clock times in the reports, and for Measure the Object from the times of its files. Steps overlapped, so read them as rough. The Ethiopian Money Game was not timed.

| | Unscramble | Cat and Dog | Mayúsculas | Actividad de suma | Mayor que | Measure |
|---|---|---|---|---|---|---|
| Game pages | 1 | 5 | 17 | 10, with three scripts | 10 | 4 |
| Decoding and playing the original, planning | 1 | 7 | 9 | 10 | 6 | about 8 |
| Making the new book, and trouble with Bloom | 5 | 4, with pictures and sounds | under 1 | 8, a frozen editor | 14, a crashed editor | under 1 |
| Building the pages | 7 | 8 | 5, then three rebuilds of 3 to 4 | 14 | 2 | about 2 |
| Playing, looking, fixing, comparing, reporting | 7 | 15 | 40 | 24 | about 30 | about 15 |
| **Whole conversion** | **17** | **32** | **about an hour** | **52** | **about 52** | **about 25** |

The setup of a new worktree took 12 to 16 minutes more, beside the first steps.

What cost the most, and what to do about it:

1. **Fixing the look after all the pages were built.** Text sizes, tile heights and centering were wrong on every page of a kind at once. Finish and play one page of each kind in both players, then build the rest.
2. **Bloom not working before the building began**: stale packages, a first page that was never added, a widget that froze or crashed the editor. Check the packages before the first start, and take the widget pages out at once.
3. **Faults found only while playing or by the second reader**: a picture over the places to type in, videos that would not play or were stretched, recordings missing from the published book. When something does not answer, search `make-bloom-game`'s `traps.md` first.
