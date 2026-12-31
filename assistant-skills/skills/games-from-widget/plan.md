# The plan of new game pages

`convert-widget.mjs --plan plan.json --write` makes pages from this. The tool writes one for ActivePresenter. For anything else you write it, after you have read the game's own `index.html` and scripts and played it once.

```json
{
    "from": [1280, 720],
    "pages": [
        {
            "name": "colors", "kind": "choose",
            "settings": { "allowTriesPerTask": 2, "tryAgainKeepsPlayersWork": true, "offerShowAnswer": false },
            "sounds": { "right": "right.mp3", "wrong": "none" },
            "items": [
                { "text": "What color is the sky?", "box": [40, 30, 1200, 60], "look": { "size": 40, "bold": true }, "sound": "question.mp3" },
                { "image": "sky.png", "box": [760, 140, 460, 340] },
                { "text": "Blue", "box": [60, 160, 500, 60], "answer": true },
                { "text": "Red", "box": [60, 250, 500, 60], "answer": false }
            ]
        }
    ]
}
```

- **Places** are left, top, width and height on a screen of the size `from`, best that of the old game. The tool fits it to the book's page.
- **`"buttons"`** of a page is the box of the old game's Submit or Check button. Bloom's buttons come there, or as near as they cover nothing. Without it they stand at the lower right.
- **Files** are named from the folder of the plan, or with their whole path. The tool copies them into the book, and turns sounds into `.mp3`. Never name a file that is only in `activities/`, once it is in the book.
- **`score`** beside `from`, any word, gives all pages one score.

| `kind` | What the reader does | Items that it needs |
| --- | --- | --- |
| `choose` | picks answers | `answer: true` or `false` on texts or images. `"mode": "multiple"` when all right ones must be picked. `"showsMarkers": false` takes the circles away |
| `drag` | drags pieces to places | `piece: "<id>"` on a text or image, and `{ "place": "<id>", "box": … }`. Pieces with one id are alike. A piece without a place is a wrong one. For a place: `holds` (a number or `"any"`), `count`, `accepts: ["<id>"]`, `isOutlined: true` for a dashed edge |
| `order` | puts the words of a sentence in order | `{ "order": "The dog is big.", "box": … }`, with no-break spaces inside words that stay together |
| `type` | types | `{ "rectangle": "#ffffff", "role": "answer", "value": "colour\|color", "box": … }` for each box |
| `tap` | taps places in a picture | the image with `role: "picture"`, a rectangle with `role: "place"` on each right place, and `"tasks": [{ "values": { "marks": 2 } }]` |
| `page` | looks and listens | anything. `goTo: "<name of a page>"` makes an item a button |
| `script` | plays by rules of your own | `script`, the name of your `.js` file beside the plan, `tasks`, and `role` and `value` on the items: the skill [games-scripted](../games-scripted/SKILL.md) |

Any item can have these:

- `text`: words, or a list of lines. In a line, `["What comes ", { "text": "next", "color": "#ff0000" }, "?"]` marks some of them. `look`: `size` in the pixels of `from`, `color`, `bold`, `italic`, `align`, `font`.
- `fill`, the color of its box, and `line`, that of its edge. On words, which stand in the middle of their `box`, `fill` can be a list of colors from top to bottom, and `lineWidth` and `corner` (the radius) go with them. **Give a plain box behind one text to the words in this way, and leave it out of `background`**: it then grows with a translation, and the person can change its color.
- `sound`: words are spoken when the page opens, and a picture or a piece when it is touched.
- `shows: "right"` or `"wrong"`: only after such an answer. Without `results` in the page, Bloom's smiling and sad faces show.
- `crop: [left, top, width, height]` of an image, in parts of 1; `video` in place of `image`.
- `"card": true` on an image shows it as Bloom's card, in the colors of the theme, also outside of a drawer; `false` keeps it plain in a drawer.
- `"attention": "gentle-pulse"` on the one thing that the reader must tap to start or go on. The other ways are in the skill [games](../games/SKILL.md). A start button pulses by itself, unless you say `false`.
- `"start": true`, or `role: "play"`, uses Bloom’s round Start button. Prefer it to the original artwork. Omit `text` for the triangle. Supply `text` only when the label conveys more than Start.
- `{ "drawer": "row", "box": … }` is a strip that scrolls, for more things than fit. Things with `in: "row"` stand in it, in the order of the plan. Make it 64 higher than they are, and put its places outside of it. `options` has what the skill
  [games-drag](../games-drag/SKILL.md) says of drawers, such as `{ "background": "none" }` on a strip of the background. The tool sees by itself whether the pictures need cards. Readers can tap a thing in it and drag it out.

Settings are those in "Settings of a game page" of the skill [games](../games/SKILL.md). `background` is a picture behind everything. `colors` of a page (`button`, `buttonText`, `piece`, `pieceText`, `place`, `words`, `box` for the page and messages, `card`, `cardLine`) makes a color theme for the book, one for all pages that look alike. The tool measures the scene for the color of Check, Next and a start button. The words then
need no `color`, and the pieces no `fill`. `next: "<name>"` says where Next goes. Every word that a reader reads must be a `text`, never part of a picture, or nobody can translate it.
The tool writes each page's `id` into the plan. Leave it there, so that the page is replaced when you build again.
