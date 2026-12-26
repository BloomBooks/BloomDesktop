# Looking at pages

A book can be valid and complete and still look wrong. So look at pages yourself, and show the person before and after.

```
node <package>/tools/pictures/page-pictures.mjs "<book>" --out <folder>                              the whole book on sheets
node <package>/tools/pictures/page-pictures.mjs "<book>" --out <folder> --pages 4,7,cover            single pages, full size
node <package>/tools/pictures/page-pictures.mjs "<book>" --out <folder> --before "<collection>@1"    pairs, at the same scale
node <package>/tools/pictures/check-fit.mjs "<collection>" --before "<collection>@1"                 which pages got worse
```

Run `check-fit` first, for all the pages, since it finds faults that you would overlook in a picture. Then look at the
pages that it names and the pages that you changed, with `--pages`. A sheet of the whole book costs the person as much as
seven or eight single pages, so make one only when the job touches many pages. For such a job, look also at one ordinary
page, the page with the most text, one with a layout unlike the others, and each case that you were unsure about. For a
new book, look at every page.

Say what the person should look for: "The gap above the text is smaller. Is that all right?"

## What a picture can hide

- **It shows the file as it is now, and Bloom may show it differently.** An old book may get a new theme, and a picture
  on a page whose layout changed is put about where Bloom will put it. For the real look, let Bloom finish a scratch
  copy (`bloom.mjs finish`) and photograph that. Compare your result with a copy of the old book that Bloom has finished
  too. When the installed Bloom cannot finish books, see "The look that Bloom will give" below.
- **A page that you added in a language that the book does not show is blank**, although it is right. Bloom turns the
  language on when it brings the book up to date. `--show fr` turns it on in the picture. To know what Bloom will
  show, use `bloom.mjs check`.
- **Page numbers and sides may be wrong** on a page that you added, until Bloom sets them.
- **A missing font** changes where lines break. The tool names it.
- **Text that is cut off looks like a sentence that ends early.** Compare with the text of the book. If it was cut off
  before your change as well, it is not your doing, but tell the person.
- **Your own picture can cut a page.** If you make or crop one yourself, keep the whole page in it. We once showed a
  page that was cropped through its last line, and the person thought that the text was lost.
- **The page number is the printed one** in all the tools. A page without a number is named by its position in the file.
- **It is not proof of the printed book or the phone version.** For that, the person makes a PDF or a preview in the
  Publish tab.

## The space around text

Measure on the page that Bloom has finished: a printed page needs about 5 mm at the edge, since most printers cannot
print there, and text needs a few millimeters to a picture. A page for a screen has no such edge. In some books an empty
pane is the only thing that keeps the text off the edge of the paper.

`check-fit --before` reports what got worse. It calls a text MUCH CLOSER when it lost much more of its gap to the picture
than the other texts of the book, and prints the usual and the smallest gap of each book. Nothing reported does not mean
that a page looks good, so read those numbers and look at the page with the smallest gap.

## When text does not fit

This happens after you make text bigger, add words or a language, or change the page size, and also when Bloom gives an
old book another theme. What a reader then gets depends on where they read:

- **On paper, and in Bloom's own pictures of the page**: what goes beyond the text box is cut off, without a sign.
- **On a phone or the website**: the reader can scroll that text box, except on the cover, where it runs over what is
  below. Text over a picture may show beyond its bubble. People miss a line that they have to scroll to, so treat it
  as a fault.

Try these in order, for each page by itself:

1. **Use blank space first**: an empty pane, or a picture's pane that is much larger than the picture. That costs
   nothing.
2. **Give the text more of the page**, by moving the divider (`shareEdits` in `tools/lib/panes.mjs`). `check-fit --json`
   gives `roomBelow` for each text, negative when it overflows, and the size of each picture in mm. The picture gets
   smaller, so compare its height with what it was.
3. **Make the text a little smaller**, in the whole book, so that one page does not look different from the others.
4. **Divide the text over two pages**: [../format/adding-a-page.md](../format/adding-a-page.md). Recorded sentences keep
   their recordings, but a text box that was recorded as a whole has to be recorded again.

**A picture that would shrink to less than about two thirds of its height is a question for the person, and not a
solution.** In a trial, text fitted everywhere because one picture had shrunk from 73 to 24 mm. All checks passed, and
the page was no longer a page of a picture book. `check-fit --before` calls this PICTURE SMALLER. Show the person that
page, with the other ways: smaller text there, or two pages.

## The look that Bloom will give

An old book can get another theme, other margins and other stylesheets when Bloom updates it, so text that fits today may
not fit then. Run `bloom.mjs finish` on a scratch copy, and then `check-fit`. **When the installed Bloom cannot do that** (6.4, or 6.5 and
6.6 while it is closed), Bloom's command `hydrate` brings a scratch copy nearly there (all on one line):

```
"<Bloom's folder>/Bloom.exe" hydrate --bookpath "<scratch copy of the book>" --sizeandorientation A5Portrait
    --xmatter Traditional --vernacularisocode snk [--nationallanguage1isocode fr]
```

1. **Only on a scratch copy**, which has the collection's `customCollectionStyles.css` beside it if there is one.
2. Give the size that the book has (the class on its pages; without it the book becomes 16x9 landscape), the collection's
   front and back matter set (`XMatterPack`), and the languages that the book shows, first language first.
3. It does not know the collection's fonts, and writes `font-family: ''` for them in the book's `defaultLangStyles.css`.
   Put the collection's font there. The page tools say NO FONT NAME until you do.
4. Put the note for a new layout into the copy (`layoutAgainEdit` in `tools/lib/books.mjs`). `hydrate` does not lay out
   the pictures again, and with the note the page tools place them about where Bloom will.
5. Then run `check-fit` and `page-pictures` on the copy. Do the same to a copy of the old book, and compare the two.

It gives the theme, the margins and the stylesheets of the new look. In a trial, all 11 themes came out as the survey had
forecast. **It is not proof**: the front and back pages have no logos and may differ in other ways, and the place of the
pictures is an estimate. Tell the person that you worked from an estimate.
