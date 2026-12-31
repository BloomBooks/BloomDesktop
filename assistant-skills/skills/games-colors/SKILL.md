---
name: games-colors
description: "Choose or change the colors of a game or quiz in a Bloom book: make a color theme that suits the book and let the person choose from pictures, use one of Bloom's game themes, fix poor contrast."
---

# The colors of a game

The colors come from the page's theme, its one class `game-theme-…`. When the person named colors, use those. When they asked for a mood ("night"), that comes first and
the book's colors second. **Say "color theme" to the person**, since "theme" alone can also mean the look of the whole book.

## 1. Measure the book's colors

`node <package>/tools/pictures/picture-colors.mjs "<book>"` gives the main colors of all the pictures. **You need not look at the pictures for this**, and do
not guess the values from one that you see. Then look at one picture, unless you have seen one in this chat, to learn what the colors belong to, such as the sky or
the main character's clothes: `page-pictures.mjs "<book>" --out <folder> --pages cover --scale 0.5`. If the pictures are only black, white and grey, keep to the
cover's color or to one of Bloom's themes.

## 2. Choose three colors

This is the advice for a theme made from scratch. A theme that must match something, such as an older game, sets as many of Bloom's colors as it needs: all are in `themeChecks` of `tools/lib/theme-contrast.mjs`, and the rest follow.

**Every color more than these makes the page noisy**, even when it is in the pictures too.

| Color | Its job | How to choose it |
| --- | --- | --- |
| **The theme color** | the header, the chosen answer, the buttons, the pieces to drag | a strong color that most of the pictures have, not one that is in only a few |
| **The page** | the background | very pale or quite deep: white, a very pale tint of the theme color, or a deep shade from the book. Never a middle tone, which is tiring as a whole page, nor pale sand or cream, which looks like old paper |
| **The words** | all words, and the circles beside them | a very dark shade of the theme color, or nearly black; white on a deep page |

- **Keep the hue from the book, and change how light it is.** A deep or very pale blue is still the sky of the book.
- **Let the pictures stand out**: no mostly green pieces on a green page.
- **Give the games of one book the same theme**, unless the person wants them to differ.
- **Choose the name last**, from the colors. Do not start from a name such as "Desert".

## 3. Let the person choose

1. Make three themes that differ clearly, each from another of the book's colors, and at least one with a deep page.
2. `node <package>/tools/pictures/try-themes.mjs "<book>" --page 10 --theme "<name>:<theme color>,<page>,<words>" --theme … --theme … --out <folder>` makes
   a picture of the page in each, and says which colors are too much alike. Correct those, and run it again.
3. Look at the picture of all three. Replace a theme that looks poor or does not seem to belong to the story.
4. Ask "Which color theme would you like for this game?", followed by the lines that try-themes.mjs printed, from `<!--choose-->` on, just as they are. The person
   clicks a picture. Write nothing about the pictures, and do not offer to choose. Then **end your turn**. Nothing in the book has changed yet, so do
   not lock it before they answer.

**Make one, without asking,** when they named the colors or said "just do it", when the theme is a small part of a bigger job, or when the book's other games have a theme that suits.

## 4. Put it in

**One of Bloom's own**: `blue-on-white` (the usual one), `red-on-white`, `white-and-orange-on-blue`, `arctic-dawn`, `cherry-blossom`, `coral-reef`, `garden-path`,
`pollinator`. Take the old class off the page, and `data-missing-game-theme` if it is there. A book with the look `legacy-5-6` can use only these.

**A new one**: the class `game-theme-night-sky` on the page, and one rule in `customBookStyles2.css` in the book's folder, after what is there (make the file if there is none):

```css
.bloom-page.game-theme-night-sky {
    --game-primary-color: <the theme color>;
    --game-secondary-color: <the page>;
    --game-text-color: <the words>;
}
```

The name is short, plain English, of a-z, 0-9 and hyphens, and not one of Bloom's. Write only such lines in the rule, with no comments and no `!important`, or the person cannot change it with the
pencil in the Game Tool. Everything follows these three. Set another only to make it differ: `--game-header-bg-color`, `--game-header-color`, `--game-page-bg-color`,
`--game-draggable-bg-color` and `--game-draggable-color` (a piece and its words), `--game-button-bg-color` and `--game-button-text-color` (an answer),
`--game-control-button-bg-color` and `--game-control-button-color` (Check, Try Again, Next).

**It is not finished until `node <package>/tools/pictures/check-theme.mjs "<book>"` finds nothing.** For a color without enough contrast it names one of the same hue that passes.

**Words and parts of your own follow the theme only when their style does.** Give such a style `color: var(--game-text-color) !important` in `userModifiedStyles`, and use the variables in a
script too. Words on a piece to drag need nothing. A picture that covers the page hides the theme's background: for stars, draw only the stars, on a transparent ground.

If the person did not choose from pictures, look at the page once. Tell them in a few words where the colors came from, and that they can change them in the Game Tool.
