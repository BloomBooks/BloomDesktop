# Worked example: "6: Unscramble the Sentence"

https://bloomlibrary.org/book/yIIwnVLnbE, SIL-PNG Education for Life, CC0, English, Device16x9Landscape. It was converted on 22 December 2026 into the
collection Games2027, and plays as the original does in both players.

## What decoding showed

One widget, `activities/C_L Template 4_v1.02`, made with ActivePresenter 9.3. It has three slides:

- **#882, start:** START goes to the next slide; two arrows ask bloom-player to turn the page; the title and the template's logo.
- **#813, the question:** one Sequence question with `e={"m": 1, "s": -2, "f": 17, "a": 2}`, which is one point, shuffled, two tries. Its
  labels, in the order of the data, which is the right order: `The`, `children`, `are`, `playing`, `with`, `their`, `dog.`
- **#883, end:** a credit for the template, and the two arrows.

A right answer plays `res_139` and shows "Correct". A wrong one plays `res_143` and shows "Incorrect" with Try Again, or, when the tries
are used up, with Continue. Both Continue buttons go to slide #883.

## What playing showed

It was played with two seeds. This is the heart of the script:

```js
import { openWidget } from "file:///<worktree>/.claude/skills/convert-activepresenter-game/playOriginal.mjs";
const w = await openWidget("<book>/activities/C_L Template 4_v1.02", { seed: 7 });
const look = async (name) => {
    await w.page.waitForTimeout(2500); // the slide fades its objects in
    await w.page.screenshot({ path: `shots/${name}.png` });
};
await look("start");
await w.click("START");
await look("question");
await w.click("READY"); // with nothing moved
await look("first-wrong");
await w.dismiss("Try Again");
await w.drag("children", "The"); // onto the tile whose place it should take
await look("moved");
console.log(await w.heard());
await w.close();
```

- The instruction is spoken when the question opens. (`res_10093.m4a` played with no click.)
- The words start in another order with another seed.
- READY with nothing moved is a wrong answer and uses a try.
- A dragged word goes in where it is dropped, and the words between move along. It is not a swap.
- Try Again takes the pop-up away and leaves the words where they are.
- The second wrong answer says the same as the first, with Continue. The right order is never shown.
- The X at the top right goes back to the start slide at once, with no question.
- The question slide has no arrows, and bloom-player shows none and ignores the arrow key. So the player cannot leave before the
  answer is right, the tries are used up, or they press X.
- In bloom-player, the widget's own arrow on the start slide turned to the book's title page.

## The plan

This conversion was made before John's rule that licences, copyrights and credits stay as they are. Today page 1 would stay in the book, the template's credit would not move, and the photograph would stay without a credit, as in the widget.

### Slides to pages

| Original | New book |
|---|---|
| Front cover | kept |
| Page 1, "The activity on the next page is based on a 'Click & Learn' template..." | left out. It tells an author about ActivePresenter, which the new book does not use |
| Widget, slide #882 (START) | no page. The cover has the same title, and bloom-player turns the pages |
| Widget, slide #813 (the question) | one **Order Words** page, Device16x9Landscape |
| Widget, slide #883 (the template's credit) | its words go in the acknowledgments on the credits page, with "Click & Learn" and the address |
| Title page, credits, back matter | kept. The cover still pictures the old game |

### The Order Words page

Settings: `{"allowTriesPerTask":2,"tryAgainKeepsPlayersWork":true,"offerShowAnswer":false,"keepPlayerOnPageUntilFinished":true}`. It needs no marks and
no script. The two tries mean that the player can always finish. There is one question, so it needs no `addScoreTo`.

| On the page | Content | Place on 672 x 378 |
|---|---|---|
| Title bar | "Put the words in the correct order.", with its recording | the template's |
| Picture | `res_10067_c_6.jpg` (800 x 494), named `children and dog.jpg` | left 80, top 46, width 360, height 222 |
| Sentence | "The children are playing with their dog.", in `GameDragSmallCenter-style` | left 80, top 276, width 360: two rows of words, clear of the buttons |
| Correct tab | the template's flowers | left 486, top 52, 140 x 134 |
| | "Correct" in bold, and "Congratulations, your answer is correct.", in `GameTextSmallCenter-style` | left 452, top 198, 208 x 110 |
| Wrong tab | the template's sad face | left 500, top 60, 112 x 112 |
| | "Incorrect" in bold, and "Sorry, your answer is not correct." | the same as on the Correct tab |

The original's own places, times 0.525, would leave no column for the Correct and Wrong words, so the picture went to the left. The template's two
rectangles on those tabs were deleted. The theme is `game-theme-blue-on-white`. The photograph has the credit of the cover's, which is the same picture.

Sounds, as `.mp3` in the book's `audio` folder: `res_139.m4a` (2.5 s) for `data-correct-sound`, `res_143.m4a` (3.0 s) for `data-wrong-sound`, and
`res_10093.m4a` (2.3 s), which speaks the instruction, as the recording of the title bar. An unscripted game page plays the recordings of
its text when it opens, and leaves out the sentence, which would give the answer away.

### Differences

| The original | The new book | Why |
|---|---|---|
| A start screen and an end screen | none; the template's credit is on the credits page | simpler |
| X goes back to the start at any time | Play again, on the finished page only | Bloom has no button that restarts an unfinished page |
| A pop-up over a faded page | words and a picture beside the sentence | Bloom's Correct and Wrong screens |
| READY, Try Again, Continue as words | a check mark, an arrow, and Next | decided by John: Bloom's own buttons |
| After the last try, "Incorrect" and Continue | the same Wrong screen, with Next, Play again and the player's arrows | decided by John: one Wrong screen |
| Yellow tiles, all one width, always four and three | tiles in the theme's color, as wide as their words | how Order Words draws them |
| The photograph is centered | it is left of center | room for the Correct and Wrong words |
| Dark blue frame, green "Correct", orange "Incorrect" | the theme's blue | the nearest Bloom theme |
| The words can start in the right order, by chance | they never do | how Order Words shuffles |
| The words are fixed in English | text boxes that can be translated | better on purpose |
| Education for Life's branding, and its page about ActivePresenter | gone | the branding comes from its subscription; the page is about the old widget |

The first version of this table missed six differences, which an agent that had not built the book found in the pairs of screenshots.

### Missing in Bloom

Nothing that this game needs.
