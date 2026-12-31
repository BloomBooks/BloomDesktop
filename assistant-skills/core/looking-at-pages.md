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
  too.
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

## The look that Bloom will give

An old book can get another theme, other margins and other stylesheets when Bloom updates it, so text that fits today may
not fit then. Run `bloom.mjs finish` on a scratch copy, and then `check-fit` and `page-pictures` on that. Do the same to a
copy of the old book, and compare the two.
