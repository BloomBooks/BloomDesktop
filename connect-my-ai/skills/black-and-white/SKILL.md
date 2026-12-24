---
name: black-and-white
description: Make a black and white version of a color Bloom book that looks good from an ordinary printer or a copier. Use when the person asks for black and white, grayscale, line art or cheap-to-print versions of their Bloom books.
---

# A black and white version of a color book

The original stays as it is. Make a new book with `tools/copy-book/copy-book.mjs`, and work on that. Read
[../../core/working-safely.md](../../core/working-safely.md) first.

**Offer to have the pictures redrawn first.** Bloom's AI Image Editor has the style "Black & White for Printing" (Change
Style), which gives ink drawings that print best. You cannot run it, and it costs a little for each picture. So make the
copy with its pictures still in color, guide the person to the editor, and do the rest of this page around it:
[../../core/pictures-and-sound.md](../../core/pictures-and-sound.md). When they asked for pictures that are *redrawn*, a
conversion is not what they asked for. Convert, as below, when they have no account for the editor and do not want one, or
when the drawings have dark outlines and free is what matters.

An ordinary conversion to gray turns bright colors into a dark mud that swallows ink, and a hard cut to pure black and
white breaks thin lines. `to-gray.mjs` takes the brightest of red, green and blue instead, so strong colors go nearly
white and ink lines stay dark. It keeps each picture's shape and credit.

## 1. Choose the books, if the person leaves it to you

`page-pictures.mjs "<collection>" --out <folder>` shows some pages of every book. **Drawings with dark outlines work
best.** Pale paintings come out faint, and dark paintings and photos eat ink. Those need the AI Image Editor.

## 2. Find the setting for each book

```
node <package>/skills/black-and-white/to-gray.mjs "<book>" --out <work folder>/try1
node <package>/skills/black-and-white/to-gray.mjs "<book>" --out <work folder>/try2 --mix 35
```

Open `compare.html` in each folder. Things without an outline, such as faces and clothes, vanish at `--mix 0`. Raise it
until people are whole again: the four books that we converted needed 0, 0, 35 and 70. Use one setting for all the
pictures of a book, or it looks patched together. Show the person one picture of each kind in two settings, and let them
choose.

## 3. Make the copy gray

```
node <package>/tools/copy-book/copy-book.mjs "<book>" --name "<title> - black and white" --write
node <package>/skills/black-and-white/to-gray.mjs "<the copy>" --write --mix 35
```

Then change by your own program what is not a picture:

- **The cover's color** to white: `cover-background-color` in `appearance.json`, or the `coverColor` rule in the head
  when there is no such file ([../../format/appearance.md](../../format/appearance.md)).
- **Page and box colors** in `appearance.json`, `customBookStyles.css` and `customBookStyles2.css`. One book had a
  near-black frame around every page from there.
- **Bubbles and boxes over pictures**: the color in `data-bubble` and the `fill` in the drawing, both.
- **Light text on a colored ground**, which vanishes when the ground turns white: styles, and `<span style="color: …">`.

Colors of a story can matter: "the red ball", or a page where the reader matches colors. Look for them, and tell the
person which pages.

Title and page size stay. If the book is phone-shaped and is to be printed, say so, and offer the paper size as a second
step ([../big-book/SKILL.md](../big-book/SKILL.md)). Logos on the front and back pages stay in color, since Bloom puts
them there.

## Done when

- `check-credits.mjs "<book>" "<the copy>"` finds every credit, and the comparison of the two shows no change to text
  and recordings.
- You looked at every page of the finished copy (`bloom.mjs finish`, then `page-pictures.mjs`), and at faces in full
  size.
- The person has printed one page. A screen flatters gray, and paper decides.
