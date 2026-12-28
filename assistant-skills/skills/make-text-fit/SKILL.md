---
name: make-text-fit
description: "Make text fit when words of a Bloom book are cut off, run over a picture or need scrolling, also after bigger text, a translation, a new page size or a new theme."
---

# When text does not fit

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
4. **Divide the text over two pages**: the skill [add-or-remove-pages](../add-or-remove-pages/SKILL.md). Recorded sentences keep
   their recordings, but a text box that was recorded as a whole has to be recorded again.

**A picture that would shrink to less than about two thirds of its height is a question for the person, and not a
solution.** In a trial, text fitted everywhere because one picture had shrunk from 73 to 24 mm. All checks passed, and
the page was no longer a page of a picture book. `check-fit --before` calls this PICTURE SMALLER. Show the person that
page, with the other ways: smaller text there, or two pages.


To find such pages: `node <package>/tools/pictures/check-fit.mjs "<book>"`, and with `--before "<collection>@<number>"` only those that got worse.
