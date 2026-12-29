---
name: choosing-colors
description: Choose colors that belong to a book, for a game theme, a cover, a page background or speech bubbles, by measuring its pictures and without looking at each one.
---

# Choose colors that suit the book

For whenever the colors are yours to pick: a new game, a theme, a cover, a page or bubble color. When the person named
colors, use those. When they asked for a mood ("night", "cheerful"), that comes first and the book's colors second.

## 1. Measure the book's colors

`node <package>/tools/pictures/picture-colors.mjs "<book>"` gives the main colors of all the pictures, as exact values, with
how much of the pictures each one covers and how many pictures have it. **You need not look at the pictures for this.**
Do not guess the values from a picture that you see: they come out dull and brownish.

**Then look at one picture**, to learn what the colors belong to: the sky, the ground, the main character's clothes. If you
have seen a page of this book in this chat, that is enough. Otherwise look at the cover, or at one inside page if the cover has no picture:
`node <package>/tools/pictures/page-pictures.mjs "<book>" --out <folder> --pages cover --scale 0.5`. Never go through the whole book for this.

**If the pictures have no colors**, only black, white and grey, keep to the cover's color (`cover-background-color` in
`appearance.json`) if it has one, or to one of Bloom's own themes. Do not bring many colors into a book that has none.

## 2. Choose three colors

Aim for a calm page that somebody would say belongs to this book. **Every color more than these three makes the page noisy**, even when it is in
the pictures too. Each has one job:

| Color | Its job | How to choose it |
| --- | --- | --- |
| **The theme color** | the header, the answer that the reader chose, the buttons, the pieces to drag | one strong color that most of the pictures have, such as the sky, or the main character's clothes. Not one that is in only a few |
| **The page** | the background | very pale or quite deep: white, a very pale tint of the theme color, or a deep shade from the book. Never a middle tone: a sky blue is lovely in a picture and tiring as a whole page. Pale sand or cream looks like old paper |
| **The words** | all words on the page, and the shape that goes with them | a very dark shade of the theme color, or nearly black; white on a deep page |

- **Keep the hue from the book, and change how light it is.** A deep or a very pale sky blue is still the sky of the book, and a middle tone rarely
  gives enough contrast with anything.
- **What the reader taps has one color for its shape and its words**, such as the circle of a quiz and the answer beside it. That holds the two together.
  Bloom does this by itself, so do not set `--game-checkbox-outline-color`.
- **The answer that the reader chose takes the theme color**, the one of the header. A color that is nowhere else on the page looks like a mistake there.
- **Do not tell right from wrong by color alone**, since some readers cannot see the difference.
- **Let the pictures stand out.** If the pieces of a game are mostly green, do not put them on a green page.
- **Give the games of one book the same theme**, unless the person wants them to differ.
- **Choose the name last**, from the colors that you took. Do not think of a name such as "Desert" first and then of colors that go with it.

For example, a book about fishing may have a grey-green sea, a red boat and yellow nets. Any of these would be good. Work out the exact values from
your own book's colors:

- **From the sea**: a nearly white page with a breath of green, a deep sea green as the theme color, and words in a darker green still.
- **From the boat**: a white page, a deep red as the theme color, and words in a very dark brown.
- **A deep sea, with the yellow of the nets**: a deep green page, the yellow as the theme color, and white words.

## 3. For a game: let the person choose

**When the person left the colors open, make three themes and let them pick.**

1. Make three that differ clearly, each from another of the book's colors, and at least one with a deep page. Not three shades of one idea.
2. `node <package>/tools/pictures/try-themes.mjs "<book>" --page 10 --theme "<name>:<theme color>,<page>,<words>" --theme … --theme … --out <folder>`
   makes one picture of the page in all three, beside a page of the story, and says which colors are too much alike. Correct those, and run it again.
3. Look at the picture. Replace a theme that looks poor or does not seem to belong to the story.
4. Ask "Which color theme would you like for this game?", followed by the lines that try-themes.mjs printed, from `<!--choose-->` on, just as they are.
   The person sees the pictures and clicks one. Write nothing about the pictures, and do not offer to choose for them. Then **end your turn**.
   Nothing in the book has changed yet, so do not lock it before they answer. Then put in only that theme.

**Make one, without asking,** when the person named the colors, or said "just do it" or the like; when the theme is a small part of a bigger job, such as a new
game; or when the book's other games have a theme already that suits.

## 4. Put them in

- **A game**: how to write the theme, and which color does what: [game-colors.md](../../format/game-colors.md). **You need no other page of
  instructions for a theme.** The theme color is `--game-primary-color`, the page is `--game-secondary-color`, and the words are `--game-text-color`. Often
  these three lines are the whole theme. Then run `node <package>/tools/pictures/check-theme.mjs "<book>"` until it finds nothing.
- **The cover**: the skill [book-theme-and-colors](../book-theme-and-colors/SKILL.md). **A canvas or a speech bubble**: the skill [picture-bubbles-and-buttons](../picture-bubbles-and-buttons/SKILL.md).

If you did not show the person themes, look at the changed page once. Can you say which color came from what in the book? Then tell the person where
the colors came from, in a few words, and how to change them.
