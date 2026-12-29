# The colors of a game

The colors come from the page's theme, its one class `game-theme-…`. The person can choose another theme in the Theme menu of the
Game Tool. A page with a script shows that menu only when `data-game-script-uses` lists `theme`.

**Which colors?** Ones that suit the book. A tool measures the colors of its pictures, so do not guess them: [choosing-colors](../skills/choosing-colors/SKILL.md).

**Take a theme of Bloom's own when one fits**: `blue-on-white` (the usual one), `red-on-white`, `white-and-orange-on-blue`,
`arctic-dawn` (white on dark blue, with pink), `cherry-blossom`, `coral-reef` (white on teal), `garden-path`, `pollinator`. Take the old class off, and the attribute `data-missing-game-theme` if the page has it.

**Otherwise make a theme for the game.** The person can then change its colors with the pencil beside the Theme menu. Put one rule in
`customBookStyles2.css` in the book folder, after what is there (make the file if there is none), and the class
`game-theme-night-sky` on the page:

```css
.bloom-page.game-theme-night-sky {
    --game-primary-color: <the theme color>;
    --game-secondary-color: <the page>;
}
```

- **The name** is short, plain English, of a-z, 0-9 and hyphens. The menu shows this one as "Night Sky". Do not use the name of one of Bloom's themes.
- **In the rule**, write only lines like these: no comments, no braces and no `!important`, or the pencil cannot change it.
- **A book with the look `legacy-5-6`** does not use this file, so take one of Bloom's themes there.

Always set the first two variables. The others follow them, so set one only to make it differ:

| Variable | What it colors | What follows it |
| --- | --- | --- |
| `--game-primary-color` | nothing by itself | `--game-text-color` (words on the page, and the page number), `--game-header-bg-color`, `--game-draggable-bg-color` (pieces to drag, and through it `--game-draggable-target-outline-color`), `--game-button-text-color` and `--game-button-outline-color` (answers to choose), `--game-control-button-bg-color` (Check, Try Again, Show Answer, Next, Play again), `--game-button-correct-bg-color` (a right answer) |
| `--game-secondary-color` | nothing by itself | `--game-page-bg-color`, `--game-header-color` (words in the header), `--game-draggable-color` (words on a piece), `--game-button-bg-color`, `--game-button-correct-color` (words on a right answer), `--game-control-button-color` (the pictures on Check, Try Again and Show Answer, and the words on Next and Play again) |

**A theme is not finished until `node <package>/tools/pictures/check-theme.mjs "<book>"` finds nothing.** Run it after you make or change
a theme. It checks the contrast that Bloom's own Game Theme Editor checks: 4.5 to 1 for small words (the page number and the words beside
a checkbox), and 3 to 1 for the other words, and for the header, answers, buttons at the bottom, pieces and targets against the page. For a color that fails, it names one of the same
hue that passes. It does not look at pictures. A pale primary color needs no more lines than a dark one: the buttons at the bottom are then pale, with what is on them in the secondary color.

**Words follow the theme only when their style does.** Bloom's own styles do: `GameHeader-style`, `GameText…-style` and
`GameAnswer-style`. Words in any other style are black on every theme. So give a style of your own its color from the theme:
`.MoonTitle-style { color: var(--game-text-color) !important; }` in `userModifiedStyles`. Leave the color out of a style for words on a piece
to drag (`draggable-text`): they take the right one by themselves. Do the same for each part that you color with CSS, also
in a script: `background-color: var(--game-button-bg-color)`. Do not write a fixed color for these, because the Theme menu could not change it.
**A fixed color is right only where a theme cannot reach**, such as inside a picture, also an SVG file.

**A picture that covers the page hides the theme's background.** For a sky with stars, draw only the stars, on a transparent ground, and let the
theme color the sky.

## See also

[games.md](games.md), the skill [fonts-and-styles](../skills/fonts-and-styles/SKILL.md).
