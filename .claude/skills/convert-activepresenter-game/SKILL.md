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
This skill gives only what a conversion adds. The conversions so far took between 17 and 83 minutes each.

| Beside this file | Read it |
|---|---|
| `books.md`: what is known about each of the 247 books, and which to convert next | in step 1. Search it for your book's id |
| `mapping.md`: which Bloom page and setting each ActivePresenter question becomes, and what is lost | in step 3 |
| `unscramble.md`: a whole conversion of one question, with its script for playing the original, its plan and its differences | when a step here is not clear |
| `converted.md`: the books converted so far, what each used and taught, and where the time went | before you start, for a book like yours |

## Licences, copyrights and credits stay as they are

John: "Just keep everything faithful to the originals, don't change any copyrights, licences, or credits. Even if a material were All Rights Reserved, that's still fine. We are working for the publishers to make sure
their books can be converted to the new system." So:

- **No book stops for its licence**, whatever it says: `nd`, All Rights Reserved, none, `ask` or `custom`.
- **Use the original's own pictures, sounds and videos.** Never make a new picture to take the place of one.
- **Change no copyright, licence or credit, and add none**: not on the book, not on its credits page, not inside a picture file, not in `data-copyright`, `data-creator` or `data-license`. A widget's picture that states no
  credit stays without one, also when the same picture has one elsewhere in the book.
- **A picture cut from an original picture that has a credit carries that credit unchanged.** ImageMagick keeps it in most cuts. When it is gone, `copyPictureCredit.mjs <original JPEG> <cut-out> <new file>` puts it back; it reads only a JPEG, so report a cut-out of a PNG that lost its credit. A button
  or a letter that you draw with code gets none.
- **What Bloom writes when it makes a book from another stays as Bloom wrote it**, such as the line "This book is an adaptation of the original". Leave the new book's copyright as Bloom left it.
- **Nothing in a conversion uploads or shares a book.** That is for the publishers.

Steps 1 to 3 need no Bloom. Let what is slow run beside them: the setup of a new worktree, the start of Bloom, and the making of the pictures and sounds, as soon as you know which you need.

## 1. Get the book

1. **Download it**, in a new empty folder outside any repository:

   ```bash
   node ~/.claude/skills/bloom-services/tools.mjs book https://bloomlibrary.org/book/<id>
   ```

   Give it several minutes for a book of many small files. It refuses a book over 300 MB. John lifted that limit for conversions, so fetch a larger one with
   `node .claude/skills/convert-activepresenter-game/fetchLargeBook.mjs <id> <new folder>`. The book arrives in `./.book/<title>/`, a hidden
   folder, with every widget complete. Copy it out under a name that says what it is, such as `original of Unscramble`. This is **the original**. Never change it.
2. **Read its credits page and title page whole**, so that you can see later that the new book still names everybody.

Done when you have the original, complete, in a folder of its own.

## 2. Find out what the original does

Decode it **and** play it. Decoding shows what the author set, and playing shows what the player gets. The currency
game's plan was made by decoding alone. It could not say whether the answers are shuffled, and it guessed wrongly that
CHECK with nothing chosen uses no try.

### Decode

The `iframe` of a widget page names the widget's folder, such as `activities/C_L Template 4_v1.02/index.html`. A book
can have several. In that folder, `rlprez.js` holds every slide, object, answer and action, and `resources/` holds the
pictures, sounds and videos (`res_<n>`) and a small picture of each slide (`thumb_<slide id>.jpg`).

```bash
D=.claude/skills/convert-activepresenter-game/decoders
py -I -B         $D/tojson.py "<widget folder>/rlprez.js" rlprez.json
py -I -B         $D/decode.py rlprez.json "<widget folder>/rlprez.js" decoded.txt
py -I -B -X utf8 $D/dump.py rlprez.json dump.txt
py -I -B         $D/qprops.py rlprez.json "<part of an object's name>" "<slide name>" 1500    # one object whole, when you need it
```

- **`decoded.txt`** is the one to read first: slides in order, each object's text, and what each click, right answer
  and wrong answer does. Every export holds Timeout, Resume and Review pop-ups that most books never show: only what a
  slide's actions name is used.
- **`dump.txt`** adds each object's place (`rect=[left, top, width, height]` on a slide of 1280 x 720), its picture's
  `res_` number, `fh=1` when the slide shows the picture mirrored, `rotated=19` when it is turned (degrees clockwise), `opacity=90/255` when it is pale, and the question's raw data. Take the right answers from it, because `decoded.txt` can name the
  wrong object.

In a question's raw data, `e` holds: `a`, the tries; `m`, the points; `f`, flags, where 16 means shuffled; `v`, the
right answer (on a choice question, the right button; on a drop target, the pieces that belong there). On a drop
target, `dd` holds, counting from 0: item 5, how many pieces it takes (-1 for any number); item 7, whether it takes any
piece; item 8, the pieces it takes. A hotspot question is `k=25`: `tl` is the most marks that the player can place, and its spots are `k=11`. Several targets whose `v` holds the same pieces are places that any of those pieces may fill. A slide with
`lp` and `rd: true` is drawn at random from a pool.

### Play

```bash
node .claude/skills/convert-activepresenter-game/playOriginal.mjs "<widget folder>" <output folder>
```

This saves the first screen and prints the names of the objects on it. Then write a short script that imports its
`openWidget`, as `unscramble.md` does. The comments in the file explain each function. In particular:

- Drop targets have names too, such as `Objetivo Para Soltar_5`, so `drag("Mayúscula", "Objetivo Para Soltar_5")` works. An object with several
  states can change its name when it is dropped.
- Several objects can have one name: places that all show "?", or equal pieces in ActivePresenter 9.1, which names a piece by its text. Tell them apart by their left edges in
  `objects()`. `drag` takes a point as the place to drop; for the piece, use `page.mouse`.
- The toolbar of some widgets makes the slide smaller. For clicks by place, measure `.ap-slide`, and scale the numbers of the decoded files to it.
- Wait for a button by its name before each press. One that hides itself can come back only when a sound has ended.
- After each step wait about 2.5 seconds before the screenshot, because a slide fades its objects in.
- Close a pop-up with `dismiss("Try Again")`, not `click`: its button bounces while it appears, and the pop-up takes
  every click until it has faded. The pop-up for an empty answer can have a button of its own, such as "Continuar".
- For a pool of a few slides, try seeds 1 to 8 and note which question each opens with. Then each question can be the first, and several scripts can play at once.
- Play from the start at least once. A slide that you jump to can lack what earlier slides set, and a slide of a random
  pool cannot be jumped to: come to it with `playUntil`.

For every question, save a screenshot of each of these, and write down what happened. Name the states that the players' tools also save as they do
(`1-start`, `2-wrong`, `3-try-again`, `4-last-wrong`, `5-right`), so that a loop can pair them in step 6.

- the question as it opens, with two different seeds: what is shuffled?
- the check button with nothing done: does it use a try?
- the check button with only some places filled: does that count as an answer?
- two pieces of the same kind, each in the other's place: is that right too?
- a second piece dropped on a place that already holds one: does it stack, or send the first back? In a sequence, do two pieces change places, or do the others move along?
- a wrong answer, and what Try Again leaves in place;
- the last wrong answer, when the tries are limited;
- the right answer, and where Continue goes;
- every other button: menu, X, restart, sound, video;
- the slide left alone for ten seconds: some go silent or dead when their time is over, which is a fault that the new page need not copy;
- the report after a perfect game. A score below 100 % means a question that no player can see or answer.

Done when, for every slide, you can say from your own screenshots what the player sees, what counts as right, how many
tries there are, what each sound is for and where the player goes next.

## 3. Write the plan

Write it as a file outside the repository, with these parts:

1. **Slides to pages.** One row for each slide and question: the slide's id, what it is, the Bloom page type, its
   settings, marks or script, and its pictures and sounds, by `mapping.md`. A slide that only says START, or names the
   template, needs no page when the book's own pages say the same.
2. **Words**, in each language of the book, copied from the original with its errors listed. When words are only spoken, transcribe them on this machine and never through an outside service: `ffmpeg` has a `whisper` filter,
   which needs a model from https://huggingface.co/ggerganov/whisper.cpp. Somebody must then listen once, so say so in your report. A widget often has fewer
   languages than its book. Where the page needs words that the original lacks, such as an instruction, do not write them yourself: list them in
   the plan and your report, for a speaker of the language to supply or confirm.
3. **Differences.** Everything that will not be the same, each with its reason: decided by John, not built yet, or
   simpler on purpose.
4. **What is missing in Bloom**, and for each whether you will add it (`make-bloom-game`, step 8) or leave it out.

`books.md` says which books have an older plan in `docs/scripted-games/plans/`. Take only the facts of its section 1
from it, and check them by playing: its pages are older than two of John's decisions, and some of its guesses about the
original were wrong.

Done when every slide and every action in `decoded.txt` that a player can reach is in the plan, as a page, a setting or
a difference.

## 4. Make the new book

1. **Choose the collection.** Its Language 1 must be the book's own language, because in another collection Bloom gives every text box that you fill the wrong language, and shows the book's own boxes empty.
   Use John's collection for that language when he has one (`make-bloom-game`, step 3). A regional tag makes no difference to this choice: a book in `es-SV` goes into his `es` collection. When he has none, make one, with
   the book's exact tag. The book's other languages can be Language 2 or 3.
   - *To add a language* while no Bloom has the collection open: in the `.bloomCollection` file, copy the block
     `<Language L2="true">` as `<Language L3="true">` with the new name and code, and fill in `Language3Name` and
     `Language3Iso639Code`. As Language 3 it leaves the title pages of the collection's other books alone.
   - *A new collection* can start from the book's own `collectionFiles/book.uploadCollectionSettings`, which has the right languages, sign language, front matter and font. In that copy, give a new
     `CollectionId`, set `BrandingProjectName` to `Default` and `IsSourceCollection` to `False`, add the test `SubscriptionCode`, and take out `DefaultBookTags`, `Administrators` and `BulkPublishBloomPubSettings`.
2. **Make the book**, with a running Bloom:

   ```bash
   node .claude/skills/convert-activepresenter-game/makeDerivative.mjs <httpPort> \
     "<.bloomCollection file>" "<folder of the original>"
   ```

   It opens the collection, copies the original into it, and makes the new book there, with an id of its own, the original in its lineage, and the original's copyright on its credits page. Keep
   the folder and id that it prints: Bloom can rename the copied original after its title, and the two then look alike. The new book's pages have new ids, and can be in
   another order.
3. **Shut Bloom down once, and do in the new book's folder what needs it closed:**
   - **Take the widget pages out, and mend the links between the book's own pages.** Bloom gives the pages of the new book new ids and leaves a menu's links with the old ones, so the menu is dead. This command does both. It prints
     the id of the page before each widget page, which is where the first game page goes, and each link that still goes to no page. Follow every link in bloom-player in step 5.

     ```bash
     node .claude/skills/convert-activepresenter-game/dropWidgetPages.mjs "<new book's folder>"
     ```

     In a Bloom from `master` or a release, a widget page can freeze the editor within half a minute, so there do this at once, and never open the original in the Edit tab. A Bloom from
     `games-2027` with BloomDesktop PR 9431 can show both.
   - **Give the book the collection's language tag.** While the book says `es-SV` and the collection `es`, Bloom shows none of the book's text. Change every `lang="es-SV"` to `lang="es"` in the `.htm`, before the book
     is opened for the first time, and say so in your report.
4. **Start Bloom, and read the title page and the credits page.** Is every person of the original there, in the language that shows? The credits can be tagged with the sign language, and a shorter copy with another
   one. When Bloom's sentence about the adaptation names no title, leave it and report it.

Done when the new book opens in Bloom without its widget pages, and names everybody that the original named, with its copyright and licence unchanged.

## 5. Build and play it

Follow `make-bloom-game` from its step 4, in the new book. A conversion adds:

- **Pictures.** Copy them from the original, never from the new book. Name each for what it shows. When a question shows a picture of the story, use the story's file: it
  is larger than the widget's copy, and has its credit. Mirror a picture that the slide mirrors: `magick in.png -flop out.png`, and for a GIF
  `magick in.gif -coalesce -flop -layers optimize out.gif`. A turned picture was first stretched to its `rect` and then turned about its middle:
  `magick in.png -resize 429x298! -background none -rotate 19 +repage out.png`. Its new box has the same middle and is larger.
- **Sounds.** Turn `.m4a` into `.mp3` for the book's `audio` folder: `ffmpeg -i res_139.m4a correct.mp3`. A recorded
  instruction goes on the text box that shows its words (`page-html.md`, "A recording on a text box"). The new book inherits the original's publishing settings, which can drop
  recordings, so look for them in the published book (`playing-and-tests.md`, "Get the book").
- **Videos.** See "Signing videos", below.
- **Places.** Multiply a slide's numbers by 0.525 for a Device16x9Landscape page. Then move what collides with the title
  bar at the top or the buttons at the bottom right. Things that the player measures or compares keep one scale.
- **Words** become text boxes in **every** language of the book. bloom-player shows nothing where the reader's language
  has no text, so a game page is blank for a language that the widget lacked. Give that language the widget's words and
  places with `copyTextToLanguage`, and report it. Fix an original's error only when it is certain: the same
  author writes it correctly elsewhere in this or another book, or it is a slip that no reader could mean, such as "contact use at". List each fix, and list the errors that you left.
- **The end slide**, when it says something or restarts the game, becomes an ordinary page (`layouts.md`, "An ordinary page").
- **The book's own pages** stay. Look at each one in the new book too: its newer layout and the collection's font can cut off a caption. To give the caption more
  room, change the three equal percentages of the page's split, with Bloom closed. Keep a page about "Click & Learn" or ActivePresenter too, because it is part of the credits; say in your report that it is there.
- **Text about the widget.** Rewrite `summary` in `meta.json`, with Bloom closed. Report a cover that pictures the old game.
- **The credits page.** Bloom empties this version's acknowledgments when it makes the new book. Put the original's own words back, unchanged, in the language that they had, and write nothing of your own there.

### Signing videos

What five books with sign language taught (Mayúsculas, Actividad de suma, Mayor que, Figuras, Las vocales):

- **They start by themselves** when the page opens, one after another, where the original waits for its play button. List it once as a difference. bloom-player shows its own buttons on the video when it stops, over the signer.
- **The shape.** A slide can squeeze a video that is stretched in its file, and Bloom shows the file's shape, so the signer comes out too wide. Compare each file (`ffprobe`) with its `rect` in `dump.txt`, and encode it again in the
  slide's shape: `ffmpeg -i in.mp4 -vf "scale=728:540,setsar=1" out.mp4`.
- **Room.** Give the video its own column, about 300 x 169 on a landscape page, and keep the answers and the result words clear of it. On a phone the hands and the face must still be readable.
- **The right clip.** Write the `res_` number of each question's video in the plan, name the file for what it signs, and compare the first picture of each clip with the original's slide. You cannot check the signs: ask in your report
  for a signer to look at the book once.
- **A white start** of 2 seconds is part of some clips, and no fault of the page.
- **Hands that show a sign** are never redrawn, and never mirrored unless the slide mirrors them.
- **A gray shape behind a video** on an old page of the book is the class `bloom-noVideoSelected`, left on its container although it has a video. Take it off with Bloom closed.
- **The collection** needs `SignLanguageName` and `SignLanguageIso639Code`. A signer's credit can be tagged with the sign language.
- **Size.** The videos make nearly all of the published file, and publishing copies the whole book. Look at the free space on the disk first, and delete your copies afterwards.

Done when `make-bloom-game`'s steps 4 to 6 are done for every new page, and the published book has been played with each
language chosen in the player's language menu.

## 6. Compare it with the original

1. Put the original's screenshot of each state beside bloom-player's:

   ```bash
   magick montage -label '%t' original-wrong.png bloom-wrong.png -tile 2x -geometry 900x+4+4 compare-wrong.png
   ```

2. Play both with the same moves, one question after another.
3. Write every difference in one table: what the original does, what the Bloom book does, and why. Go through the
   question and its words; the answers and their order; what is right; tries; what Try Again keeps; what shows and sounds
   after each answer; colors, pale things, bold and underlined words; the shape of pictures and videos, and what covers them; the end, and where the player goes next.

A difference with no reason is a fault: fix it.

Done when an agent that built neither has looked at the pairs and found no difference that is missing from the table.

## 7. Report

Report as `make-bloom-game`'s step 9 says, and add the comparison table with its pairs of screenshots, the minutes that each step took, and which
settings, marks, page types and script calls the book used in which player. The lead then adds the book to `converted.md`, and marks what it proved in `mapping.md`.

## Not yet verified

- **A widget in more than one language.**
- **Books by other tools.** Four of the 247 are not from ActivePresenter, and nothing here fits them.
