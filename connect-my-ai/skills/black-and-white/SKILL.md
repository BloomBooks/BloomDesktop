---
name: black-and-white
description: Make a black and white version of a color Bloom book that looks good from an ordinary printer or a copier. Use when the person asks for black and white, grayscale, line art or cheap-to-print versions of their Bloom books.
---

# A black and white version of a color book

The original stays as it is. Make a new book with `tools/copy-book/copy-book.mjs`, and work on that. Read
[../../core/working-safely.md](../../core/working-safely.md) first.

**There are two ways, and the person chooses before you make anything.** Bloom's AI Image Editor can redraw the pictures: its
style "Black & White for Printing" gives ink drawings, which print best, and you run it yourself. The person pays for it, a
cent or two for each picture. Or you only take the color out, which is free and prints less well. So get the price of this
book (`estimate-pictures`, step 3 below), and send one message with both ways, the price, and the one that you would take. For
a phone-shaped book, add that you will make it for A4 paper unless they want another. If the editor cannot be used, say why.

## Redraw the pictures

Read "Bloom's AI Image Editor" in [../../core/pictures-and-sound.md](../../core/pictures-and-sound.md) first. It has the
rule about the cost.

1. **Copy the book, with its pictures in color**, because color is what the editor draws from. If the pictures of a copy are
   gray already, put the color files back first.
   `node <package>/tools/copy-book/copy-book.mjs "<book>" --name "<title> - black and white" --write`
2. **Settle the page size before any picture is made**, because each is made at the size of its place on the page, and
   pictures made for a phone are too small for paper. So change a phone-shaped copy to its paper first
   ([../big-book/SKILL.md](../big-book/SKILL.md)).
3. `bloom.mjs finish "<the copy>"`, then
   `bloom.mjs estimate-pictures "<the copy>" --tool change_style --set styleId=print-black-and-white`.
4. **Make one picture first**, with `make-pictures`, the same options and `--picture <file>`. Look at the old and the new
   one: is everyone there, with their skin tone, hands and faces? Lettering in a picture is easily spoiled.
   If a second try with `--set "extraInstructions=<what to keep or change>"` is wrong too, show the person both the drawing
   and a gray version, and let them choose.
5. Make them all with the same command, without `--picture`. The first one is made again, which costs a cent. Look at all
   of them. Run one that came out wrong again, with extra instructions.
6. `use-pictures "<the copy>" <result id>...`, one result for each picture. Then do "What is not a picture", below.

When Bloom says that its editor works only in the window, make the copy, guide the person to Change Style in the editor,
and do the rest around it.

## Convert the pictures to gray

An ordinary conversion to gray turns bright colors into a dark mud that swallows ink, and a hard cut to pure black and
white breaks thin lines. `to-gray.mjs` takes the brightest of red, green and blue instead, so strong colors go nearly
white and ink lines stay dark. It keeps each picture's shape and credit.

### 1. Choose the books, if the person leaves it to you

`page-pictures.mjs "<collection>" --out <folder>` shows some pages of every book. **Drawings with dark outlines work
best.** Pale paintings come out faint, and dark paintings and photos eat ink. Those need the AI Image Editor.

### 2. Find the setting for each book

```
node <package>/skills/black-and-white/to-gray.mjs "<book>" --out <work folder>/try1
node <package>/skills/black-and-white/to-gray.mjs "<book>" --out <work folder>/try2 --mix 35
```

Open `compare.html` in each folder. Things without an outline, such as faces and clothes, vanish at `--mix 0`. Raise it
until people are whole again: the four books that we converted needed 0, 0, 35 and 70. Use one setting for all the
pictures of a book, or it looks patched together.

### 3. Make the copy gray

```
node <package>/tools/copy-book/copy-book.mjs "<book>" --name "<title> - black and white" --write
node <package>/skills/black-and-white/to-gray.mjs "<the copy>" --write --mix 35
```

## What is not a picture

Change this by your own program, whichever way you took:

- **The cover's color** to white: `cover-background-color` in `appearance.json`, or the `coverColor` rule in the head
  when there is no such file ([../../format/appearance.md](../../format/appearance.md)).
- **Page and box colors** in `appearance.json`, `customBookStyles.css` and `customBookStyles2.css`. One book had a
  near-black frame around every page from there.
- **Bubbles and boxes over pictures**: the color in `data-bubble` and the `fill` in the drawing, both.
- **Light text on a colored ground**, which vanishes when the ground turns white: styles, and `<span style="color: …">`.

Colors of a story can matter: "the red ball", or a page where the reader matches colors. Look for them, and tell the
person which pages.

The title stays, and the page size stays unless the person wants another. Logos on the front and back pages stay in
color, since Bloom puts them there.

## Done when

- `check-credits.mjs "<book>" "<the copy>"` finds every credit, and the comparison of the two shows no change to text
  and recordings.
- You looked at every page of the finished copy (`bloom.mjs finish`, then `page-pictures.mjs`), and at faces in full
  size.
- The person has printed one page. A screen flatters gray, and paper decides.
