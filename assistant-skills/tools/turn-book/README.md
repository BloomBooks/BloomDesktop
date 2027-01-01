# A landscape or portrait copy of a book

```
node turn-book.mjs <book folder> [--to landscape|portrait] [--name "<new name>"]
```

This writes without asking, because the original does not change and Undo takes the new book away. It locks the book, takes a
snapshot, copies the book, turns it, unlocks the original, has Bloom finish the copy, runs the validator, records the work
and selects the copy in Bloom if the person is in the Collection tab.
Most of the time goes to Bloom, some 0.6 seconds for each page. When something fails, the copy is deleted.

- **Size**: every page gets the size of the same name with the other orientation. Sizes without one are refused, as are Team
  Collections, where Bloom finishes no book for a program.
- **Layout**: a page that has one picture from side to side, with text above or below it, gets the picture on the left, and all its
  texts one above the other on the right, in their order and with their shares. To portrait, it is the reverse. The picture gets
  what it had, but from 50% to 60%. Bloom's page "Image on Left" has 50%.
- **Empty panes** (`nothing` in `readAreas`) go, because they were space in the old shape.
- **Not turned, and listed**: pages with several pictures, a video or a table among panes; games and quizzes; pictures with
  words on them; covers arranged by hand; and layouts without panes. They get the new size, and Bloom fits their pictures.
- With three or more texts, the middle ones have no space of their own towards the picture: see "The space between a picture and
  text" in `skills/page-layout/SKILL.md`.

`planPage` decides what happens to a page, and `beside` in `tools/lib/panes.mjs` makes the change. `node --test turn-book.test.mjs`
runs the tests, without Bloom.
