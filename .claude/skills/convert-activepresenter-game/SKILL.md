---
name: convert-activepresenter-game
description: Convert a Bloom Library book whose games are ActivePresenter widgets into a Bloom book with native Bloom game pages that play the same. Use when asked to convert, replace or rebuild an ActivePresenter, HTML5 widget or "books with widgets" activity as Bloom games, to decode or play an original widget, or to plan or compare such a conversion.
argument-hint: "the book's Bloom Library link or id"
---

# Convert an ActivePresenter game

You are given one book from https://bloomlibrary.org/activities/books-with-widgets. You produce a Bloom book in
which each widget page is replaced by native Bloom game pages. A player who knew the original finds the same
questions, answers, pictures, sounds and number of tries, in Bloom's Play tab and in bloom-player.

Read the `make-bloom-game` skill's `SKILL.md` first. It covers building, playing, looking at and testing the pages.
This skill gives only what a conversion adds. Twenty books are converted, in 10 to 83 minutes each.

| Beside this file | Read it |
|---|---|
| `books.md`: what is known about each of the 247 books, and which to convert next | first. Search it for your book's id |
| `converted.md`: the books converted so far, what each used and taught, and where the time went | first, for a book like yours |
| `original.md`: how to read a widget's files, and how to play it | in step 2 |
| `mapping.md`: which Bloom page and setting each ActivePresenter question becomes, and what is lost | in step 3 |
| `languages.md`: books with sign language, books written from right to left, and words in more than one language | in step 3, when your book is one of these |
| `unscramble.md`: a whole conversion of one question | when a step here is not clear |

**Is your book one of a kind that has its own tools?** Then they do most of steps 2, 3 and 5:
- **`tap-picture-game/`**: a word shows, and the player taps its picture in a row under a scene.
- **`signed-stories/`**: the 16 stories in PNG Sign Language of the shelf of Aunty's Eyes.

`converted.md` tells how to use each. For another series, compare the code of all its books before you build the first.

## Offer pictures for words that the players cannot read

Many of these games are for children who do not read yet, and still say "Menu", "Level 2" or "You got 4 out of 5". Keep the words in the conversion. In your
report, list those that a child must read to get on, with the picture that you would use for each
(`assistant-skills/skills/games/few-words.md`), and offer to replace them.

## Licences, copyrights and credits stay as they are

John: "Just keep everything faithful to the originals, don't change any copyrights, licences, or credits. Even if a material were All Rights Reserved, that's still fine. We are working for the publishers to make sure
their books can be converted to the new system." So:

- **No book stops for its licence**, whatever it says: `nd`, All Rights Reserved, none, `ask` or `custom`.
- **Use the original's own pictures, sounds and videos.** Never make a new picture to take the place of one. A picture that you only copy stays the original's file, byte for byte.
- **Change no copyright, licence or credit, and add none**: not on the book, not on its credits page, not inside a picture file, not in `data-copyright`, `data-creator` or `data-license`. A widget's picture that states no
  credit stays without one, also when the same picture has one elsewhere in the book.
- **A picture cut from an original picture that has a credit carries that credit unchanged.** ImageMagick keeps it in most cuts. When it is gone, `copyPictureCredit.mjs <original JPEG> <cut-out> <new file>` puts it back; it reads only
  a JPEG, so report a cut-out of a PNG that lost its credit. A button or a letter that you draw with code gets none.
- **What Bloom writes when it makes a book from another stays as Bloom wrote it**, such as the line "This book is an adaptation of the original" and the empty copyright.
- **Bloom does not upload a book whose copyright is empty.** When someone asks for the upload, open the copyright dialog and choose "Continue to use the same copyright and license as the original book".
- **Nothing in a conversion uploads or shares a book.** That is for the publishers.

Steps 1 to 3 need no Bloom. Let what is slow run beside them: the setup of a new worktree, the start of Bloom, and the making of the pictures and sounds, as soon as you know which you need.

## 1. Get the book

```bash
node .claude/skills/convert-activepresenter-game/fetchBook.mjs <book id> <new folder outside any repository>
```

Rename the book's folder to what it is, such as `original of Unscramble`. This is **the original**. Never change it. Read its credits page and title page, so that you can see later that the new book still names everybody.

Done when you have the original, complete, in a folder of its own.

## 2. Find out what the original does

Decode it **and** play it, by `original.md`. Decoding shows what the author set, and playing shows what the player gets: the plan of the first book was made by decoding alone, and guessed wrongly what an empty Check does.

```bash
D=.claude/skills/convert-activepresenter-game/decoders      # the widget folder is <original>/activities/<name>
py -I -B         $D/tojson.py "<widget folder>/rlprez.js" rlprez.json
py -I -B         $D/decode.py rlprez.json "<widget folder>/rlprez.js" decoded.txt
py -I -B -X utf8 $D/dump.py rlprez.json dump.txt
py -I -B         $D/qprops.py rlprez.json "<part of an object's name>" "<slide name>" 1500    # one object whole, when you need it
node .claude/skills/convert-activepresenter-game/playOriginal.mjs "<widget folder>" <output folder>
```

Then play every question with a short script of your own that imports `openWidget` from the last file, and save a screenshot of each state in the list of `original.md`.

Done when, for every slide, you can say from your own screenshots what the player sees, what counts as right, how many
tries there are, what each sound is for and where the player goes next.

## 3. Write the plan

Write it as a file outside the repository, with these parts:

1. **Slides to pages.** One row for each slide and question: the slide's id, what it is, the Bloom page type, its
   settings, marks or script, and its pictures, sounds and videos by their `res_` numbers. A slide that only says START, or names the
   template, needs no page when the book's own pages say the same.
2. **Words**, in each language of the book, copied from the original with its errors listed. Fix an error only when it is certain: the same author writes it correctly elsewhere, or no reader could mean it. Where the page needs words that the
   original lacks, do not write them yourself: list them, for a speaker of the language. When words are only spoken, transcribe them on this machine, and say that somebody must listen once (`original.md`, "Sounds").
3. **Differences.** Everything that will not be the same, each with its reason: decided by John, not built yet, or
   simpler on purpose.
4. **What is missing in Bloom**, and for each whether you will add it (`make-bloom-game`, step 8) or leave it out.

An older plan in `docs/scripted-games/plans/` (`books.md` says which books have one) is good only for the facts of its section 1, and only when playing confirms them.

Done when every slide and every action in `decoded.txt` that a player can reach is in the plan, as a page, a setting or
a difference.

## 4. Make the new book

1. **Choose the collection.** Its Language 1 must be the book's own language, because in another collection Bloom gives every text box that you fill the wrong language, and shows the book's own boxes empty.
   Use John's collection for that language when he has one (`make-bloom-game`, step 3). A regional tag makes no difference to this choice: a book in `es-SV` goes into his `es` collection. When he has none, make one, by `languages.md`.
2. **Make the book**, with a running Bloom:

   ```bash
   node .claude/skills/convert-activepresenter-game/makeDerivative.mjs <httpPort> \
     "<.bloomCollection file>" "<folder of the original>"
   ```

   It copies the original into the collection, and makes the new book there. Keep the folder and id that it prints: Bloom can rename the copied original after its title, and the two then look alike. Of several books, make all the new
   ones now, and do the next step for all at once.
3. **Shut Bloom down once, and do in the new book's folder what needs it closed:**
   - `node .claude/skills/convert-activepresenter-game/dropWidgetPages.mjs "<new book's folder>"` takes the widget pages out, and mends the links between the book's own pages, which Bloom breaks. It prints
     the id of the page before each widget page, which is where the first game page goes. In a Bloom from `master` or a release, a widget page can freeze the editor within half a minute, so never open the original there.
   - `node .claude/skills/convert-activepresenter-game/keepCredits.mjs "<new book's folder>" "<folder of the original>" --write` puts the acknowledgments back, which Bloom emptied. It lists every credit and picture that is not the original's.
   - Give the book the collection's language tag. While the book says `es-SV` and the collection `es`, Bloom shows none of the book's text: change every `lang="es-SV"` to `lang="es"` in the `.htm`, and say so in your report.
   - Add the text styles that your pages need, if the game styles do not serve (`layouts.md`, "A style of the book's own").
4. **Start Bloom, and look at every page of the book's own.** Is every person that the original names on the title page and credits page, in the language that shows? The newer layout and the collection's font can cut off captions: give them more
   room by the three equal percentages of the page's split, with Bloom closed.

Done when the new book opens in Bloom without its widget pages, and names everybody that the original named.

## 5. Build and play it

Follow `make-bloom-game` from its step 4, in the new book. A conversion adds:

- **Pictures.** Copy them from the original, never from the new book, and name each for what it shows. When a question shows a picture of the story, use the story's file, which is larger. When a slide mirrors, turns, dims or covers its
  pictures, or a scene fills up step by step, do not rebuild it: photograph the slide before and after the step, and let `cutOutChange.mjs` cut out what changed (`original.md`, "Pictures").
- **Puzzle pieces.** Where the original has a picture on a wooden card with a knob, and its name on a tile with a notch, use Bloom's own puzzle pieces and keep the words as text: `puzzlePieces` in the list
  (`make-bloom-game`'s `page-html.md`, "Puzzle pieces"). Copy only the picture on the card, and leave out the original's card, tile and outline of the empty place. Never make the names plain rectangles.
- **Sounds.** Turn `.m4a` into `.mp3` for the book's `audio` folder: `ffmpeg -i res_139.m4a correct.mp3`. A recorded
  instruction goes on the text box that shows its words (`page-html.md`, "A recording on a text box"). The new book inherits the original's publishing settings, which can drop
  recordings, so look for them in the published book.
- **Places.** Multiply a slide's numbers by 0.525 for a Device16x9Landscape page. Then move what collides with the title
  bar at the top or the buttons at the bottom right. Things that the player measures or compares keep one scale.
- **Words** become text boxes in **every** language of the book (`languages.md`).
- **The end slide**, when it says something or restarts the game, becomes an ordinary page (`layouts.md`, "An ordinary page").
- **The book's own pages** stay, also a page about "Click & Learn" or ActivePresenter, which is part of the credits. Rewrite only `summary` in `meta.json` where it names the widget, with Bloom closed. Report a cover that pictures the old game.

Done when `make-bloom-game`'s steps 4 to 6 are done for every new page, and the published book has been played with each
language chosen in the player's language menu.

## 6. Compare it with the original

1. Put the original's screenshot of each state beside bloom-player's, both from after the last build:
   `magick montage -label '%t' original-wrong.png bloom-wrong.png -tile 2x -geometry 900x+4+4 compare-wrong.png`
2. Play both with the same moves, one question after another. Compare the whole set of choices of each question, one by one: two slides that look alike can differ in one.
3. Write every difference in one table: what the original does, what the Bloom book does, and why. Go through the
   question and its words; the answers and their order; what is right; tries; what Try Again keeps; what shows and sounds
   after each answer; colors, pale things, bold and underlined words; the shape of pictures and videos, and what covers them; the end, and where the player goes next.
4. Check the credits again, with the command of step 4 and without `--write`.

A difference with no reason is a fault: fix it.

Done when an agent that built neither has looked at the pairs and found no difference that is missing from the table.

## 7. Report

Report as `make-bloom-game`'s step 9 says, and add the comparison table with its pairs of screenshots, the minutes that each step took, and which
settings, marks, page types and script calls the book used in which player. The lead then adds the book to `converted.md`, and marks what it proved in `mapping.md`.

## Not yet verified

Nobody has run these in a live Bloom. Each is made from scripts that worked there, and gave the same page lists as those scripts:

- **`tap-picture-game/dressGamePages.mjs`**, and a book built from the lists of `tap-picture-game/` and `signed-stories/` by `buildCanvasPages.mjs`.

Nobody has done these at all: a widget in more than one language; a drop-down list; a stopwatch; pages drawn at random from a pool; the four books that are not from ActivePresenter, which nothing here fits.
