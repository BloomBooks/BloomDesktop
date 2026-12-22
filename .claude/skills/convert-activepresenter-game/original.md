# Reading and playing an ActivePresenter widget

## The files

The `iframe` of a widget page names the widget's folder, such as `activities/C_L Template 4_v1.02/index.html`. A book
can have several. In that folder, `rlprez.js` holds every slide, object, answer and action, and `resources/` holds the
pictures, sounds and videos (`res_<n>`) and a small picture of each slide (`thumb_<slide id>.jpg`).

- **`decoded.txt`** is the one to read first: slides in order, each object's text, and what each click, right answer
  and wrong answer does. Every export holds Timeout, Resume and Review pop-ups that most books never show: only what a
  slide's actions name is used.
- **`dump.txt`** adds each object's place (`rect=[left, top, width, height]` on a slide of 1280 x 720), its picture's
  `res_` number, `fh=1` when the slide shows the picture mirrored, `rotated=19` when it is turned (degrees clockwise), `opacity=90/255` when it is pale, and the question's raw data. Take the right answers from
  it, because `decoded.txt` can name the wrong object.

In a question's raw data, `e` holds: `a`, the tries; `m`, the points; `f`, flags, where 16 means shuffled; `v`, the
right answer (on a choice question, the right button; on a drop target, the pieces that belong there). On a drop
target, `dd` holds, counting from 0: item 5, how many pieces it takes (-1 for any number); item 7, whether it takes any
piece; item 8, the pieces it takes. Several targets whose `v` holds the same pieces are places that any of those pieces may fill. A hotspot question is `k=25`: `tl` is the most marks that the player can place, and its spots are `k=11`. A slide with
`lp` and `rd: true` is drawn at random from a pool. The tail of a speech bubble is item 1 of `a` in the shape's state: from the middle of the shape, in thousandths of half its width and height, with x turned round when `fh` is 1.

## Playing it

The comments in `playOriginal.mjs` explain each function of `openWidget`. `unscramble.md` has a script.

- Drop targets have names too, such as `Objetivo Para Soltar_5`, so `drag("Mayúscula", "Objetivo Para Soltar_5")` works. An object with several
  states can change its name when it is dropped.
- Several objects can have one name: places that all show "?", or equal pieces in ActivePresenter 9.1, which names a piece by its text. Tell them apart by their left edges in
  `objects()`. `drag` takes a point as the place to drop; for the piece, use `page.mouse`.
- Shuffled pieces lie in other places on each run, so find a piece by its words and never by its `rect`. Places to drop on never move.
- The toolbar of some widgets makes the slide smaller. For clicks by place, measure `.ap-slide`, and scale the numbers of the decoded files to it.
- Wait for a button by its name before each press. One that hides itself can come back only when a sound has ended.
- After each step wait about 2.5 seconds before the screenshot, because a slide fades its objects in.
- Close a pop-up with `dismiss("Try Again")`, not `click`: its button bounces while it appears, and the pop-up takes
  every click until it has faded. `dismiss` presses until no button of that name shows, so press a button that the next slide has too, such as "Next", once with `click`. The pop-up for an empty answer can have a button of its own.
- Play from the start at least once. A slide that you jump to can lack what earlier slides set, and a slide of a random
  pool cannot be jumped to: come to it with `playUntil`. For a pool of a few slides, try seeds 1 to 8 and note which question each opens with. Then each question can be the first, and several scripts can play at once.

For every question, save a screenshot of each of these, and write down what happened. Name the states that the players' tools also save as they do
(`1-start`, `2-wrong`, `3-try-again`, `4-last-wrong`, `5-right`), so that a loop can pair them.

- the question as it opens, with two different seeds: what is shuffled?
- the check button with nothing done: does it use a try?
- the check button with only some places filled: does that count as an answer?
- two pieces of the same kind, each in the other's place: is that right too?
- a second piece dropped on a place that already holds one: does it stack, or send the first back? In a sequence, do two pieces change places, or do the others move along?
- a wrong answer, and what Try Again leaves in place; where taps are judged at once, a second and a third wrong tap, whose marks can stay;
- the last wrong answer, when the tries are limited;
- the right answer, and where Continue goes;
- every other button: menu, X, restart, sound, video;
- the slide left alone for ten seconds: some go silent or dead when their time is over, which is a fault that the new page need not copy;
- the report after a perfect game. A score below 100 % means a question that no player can see or answer.

To see the original with the pages around it, open the downloaded book in bloom-player with `openBook` from
`make-bloom-game`'s `playerShots.mjs`.

## Pictures

- **A thing as the slide shows it:** `photograph(file, hidden)` of `openWidget` takes the slide at twice its size without the objects whose labels are in `hidden`: the buttons, the row to choose from, the words. Take one before and one after a step, and
  `node cutOutChange.mjs <before> <after> <new picture>` cuts out what changed, with its tilt, paleness and layers, and prints its place on the slide.
- **A mirrored picture:** `magick in.png -flop out.png`, and for a GIF `magick in.gif -coalesce -flop -layers optimize out.gif`.
- **A turned picture** was first stretched to its `rect` and then turned about its middle: `magick in.png -resize 429x298! -background none -rotate 19 +repage out.png`. Its new box has the same middle and is larger.

## Sounds

To learn the words of a recording, transcribe it on this machine and never through an outside service. `ffmpeg` has a `whisper` filter, which needs a model from https://huggingface.co/ggerganov/whisper.cpp:

```bash
ffmpeg -i in.wav -af "whisper=model=ggml-base.en.bin:language=en:queue=15:destination=-:format=text:use_gpu=false" -f null -
```

Correct the words by the pictures: three words in 34 sentences were wrong in a way that only the picture tells. It also invents words for sounds that are not speech.
