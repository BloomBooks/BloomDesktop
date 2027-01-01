# Game Media: other images in each round

A **Game Media** page holds the things that the rounds of a game take from, such as fruits or animals. Readers never see it. Each row is one thing, with up to three
cells: an image, a text and a video. Any cell can stay empty. A game can have several such pages, each with a name, and each level uses one of them or none.

**Use it when the rounds differ in their images**: count bananas, then lions, with one page and no change to the script. The person can then add a row, or choose what a round shows, in Bloom.

**Only the image reaches the game so far.** The text, its recording, the video and the sound of the image stay on the page. For a game that must show or play those, such as
"choose the word for this sign", make a page for each question: the skill [games-quiz](../games-quiz/SKILL.md). Say so to the person, and offer to fill the rows anyway only if they want that.

## How a round shows the image

Bloom puts it in place of the image of every element with a `data-repeat` that names a value of the round, such as `data-repeat="howMany"` ([scores.md](scores.md)). The
script does nothing for it. The stars of a score keep their own image. A game without such an element shows no Game Media: to show one image in each round, give every
round a value that is 1.

The image on the page itself still shows in the Edit tab and on paper, and where a level uses no Game Media.

## In the file

Add the page with `node <package>/tools/pages/add-page.mjs "<book>" "Game Media" --write`, beside the pages of the game, and give it the `data-game` of its game. Do not
give it `data-activity`. Keep its class `bloom-hide-in-player`, which hides it from readers. Its name is the text in `.game-media-name-field`.

Each row is three `.bloom-cell` in a row, for the image, the text and the video, and no more or fewer. Copy a whole row for another. The first cell of each has
`data-game-media-id`, a new GUID for every row, by which a round names it: never change one, and never copy one. Write the number of rows in `data-row-heights` of the table, such as `90px,90px,90px,90px`.

- **Image**: the `src` of the `img` in the first cell. Keep the element with `bloom-backgroundImage` around it.
- **Text**: a box in the book's language in the `bloom-translationGroup`, as on any page.
- **Video**: as in [format/pages.md](../../format/pages.md). A sign is recorded best by the person, with the Sign Language Tool.
- **A sound of an image**: `data-sound` on that element with `bloom-backgroundImage`.

In the record of the game ([game-record.md](game-record.md)):

```json
"levels":[{"id":"<level id>","mediaPage":"<id of the Game Media page>",
"rounds":[{"id":"<round id>","values":{"howMany":3},"media":"<data-game-media-id>"},{"id":"<round id>","values":{"howMany":5}}]}]
```

- `mediaPage` is the page that the level uses. Without it, the level shows the image of its page.
- `media` is the row for that round. Without it, the round takes any row that has an image. Those that no round names come first, each once.

## In Bloom

The person chooses both in **Levels and Rounds...** in the Game Tool: **Game Media** on the line of a level, and then the row for each round, or **Any**. The menu is there only when the game has a Game Media page.

## Watch for

- **The words of the question.** "How many are there?" suits every image. "How many apples are there?" does not, nor does its recording. Do not put the name of the thing into a sentence, because other languages change the words around it: [translating.md](../games/translating.md).
- **For people who sign**, a video is the word. Ask whether the question itself should be signed: that is a video on the page of the game, not in Game Media.
- **Copying to another book.** In Bloom, Copy Game takes all the pages, and Copy Page brings the Game Media pages that the rounds use. When you copy a page in the files, copy those too, and correct `mediaPage`.
- Play a level to its end and look at each round: the validator finds a name that leads nowhere, but not an image that is too wide or too pale.
