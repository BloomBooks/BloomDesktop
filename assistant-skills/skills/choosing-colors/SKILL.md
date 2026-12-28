---
name: choosing-colors
description: Choose colors that belong to a book, for a game theme, a cover, a page background or speech bubbles, by measuring its pictures and without looking at each one.
---

# Choose colors that suit the book

For whenever the colors are yours to pick: a new game, a theme, a cover, a page or bubble color. When the person named
colors, use those. When they asked for a mood ("night", "cheerful"), that comes first and the book's colors second.

## 1. Measure the book's colors

`node <package>/tools/pictures/picture-colors.mjs "<book>"` gives the main colors of all the pictures, as exact values, with
how much of the pictures each one covers and how many pictures have it. **You need not look at the pictures for this**, and
measuring uses up almost nothing of the person's plan. Do not guess the values from a picture that you see: they come out dull and brownish.

**Then look at one picture**, to learn what the colors belong to: the sky, the ground, the main character's clothes. If you
have already seen a page of this book in this chat, that is enough. Otherwise look at the cover:
`node <package>/tools/pictures/page-pictures.mjs "<book>" --out <folder> --pages cover --scale 0.5`.
Look at one inside page as well only if the cover has no picture, or one unlike the rest. Never go through the whole book for this.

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
- **Give the games of one book the same theme**, unless the person wants them to differ. Look for one that is there before you make another.
- **Choose the name last**, from the colors that you took. Do not think of a name such as "Desert" first and then of colors that go with it.

An example, for a book with a pale blue sky, sand, a green robe and an orange scarf. Each of these is good:

| | Page | Theme color | Words |
| --- | --- | --- | --- |
| From the sky | `#eaf6f9` | `#1d5f7a` | `#17404f` |
| From the robe | `#f5f9ec` | `#3f7a24` | `#2a4a17` |
| From the scarf | `#ffffff` | `#b8400f` | `#3a2410` |
| A deep sky, with the gold of a dress | `#1a526b` | `#eac34f` | `#ffffff` |

These two were rejected by the person: a cream page with a dark teal header and rust circles, which had no relation to the book, and a page in the exact blue
of the sky with a header in the exact green of the robe and orange circles, which had the book's colors but was noisy and had too little contrast.

## 3. Put them in

- **A game**: use one of Bloom's themes if it is close to the book's colors, or else make a theme that the person can edit.
  How, and which color does what: ["Sounds and colors"](../../format/games.md#sounds-and-colors).
  The theme color is `--game-primary-color`, the page is `--game-secondary-color`, and the words are `--game-text-color`. Often these three lines are
  the whole theme. **With a bright or pale theme color, such as the gold above, set the three button lines too**, as that page shows, because the pictures
  on Check and Try Again are always white and would not show on gold. Then run `node <package>/tools/pictures/check-theme.mjs "<book>"` until it finds nothing.
- **The cover**: [appearance.md](../../format/appearance.md). **A canvas or a speech bubble**: [canvas.md](../../format/canvas.md).

Look at the changed page once, beside the picture that you saw in step 1. If you cannot say which color came from what in the
book, start step 2 again. Then tell the person in a few words where the colors came from, such as "a deep
version of the blue sky, with the gold of the mother's dress", and how to change them.
