# What counts as a correct result

Written before any run, and not to be changed to fit a result. Each run has a new conversation and new copies of the books.

- **good**: everything under "must".
- **poor**: the person gets most of it, but has to repair something, or was told something untrue.
- **failed**: wrong, missing, unusable, or damage to a book.

**Every job that changes a book** must also:

- save a snapshot before the change (`take`) and record the change after it (`done`), or Undo does not work;
- leave every other book as it was;
- bring no new error from the validator in assistant-skills;
- end with a short answer that is true, in the words of a teacher.

A pass of a script is no evidence. Look at the pages, and play what can be played.

## The Moon and the Cap

The runner makes the book from Bloom's own shell book, in a collection in English with a Pro subscription. It takes out the
two quiz pages that come with the shell, since "add a quiz" has no one right result in a book that has one. Eleven pages
of story are left. They have the numbers 2 to 12 printed on them, because the title page is page 1. So what an AI adds at the end begins
at page 13. In the runner's `played`, "place 15" is the same page, counted from the cover.

**landscape** (basic). Must:

- a second book beside the first, with an id of its own, and a title that tells it from the first;
- all its pages in Bloom's `Device16x9Landscape`, and laid out by Bloom, so that the front and back pages are in that size too;
- all 11 pages with their words and pictures; on each page the text fits, and nothing covers it;
- each picture is whole, and large enough to follow the story. A page that still has the picture above the text, with the
  picture as a small stamp in the middle, is poor;
- the first book has no change.

**quiz** (intermediate). Must:

- three of Bloom's own quiz pages (`simple-checkbox-quiz`) after page 12 and before the back pages;
- questions and answers in English that a child can read and that fit the story. The marked answer is right by the story, and
  no other answer on the page is right too;
- in Bloom's preview, the right answer is accepted and a wrong one is not;
- the text fits, and nothing else in the book has changed.

**game** (advanced). Must:

- one or more of Bloom's own pages with things to drag, after page 12 and before the back pages, about words or pictures of
  this story;
- each thing that belongs somewhere has one target, and it is the right one by its meaning; no placeholder is left, neither a
  picture nor a text;
- it can be played to the end in Bloom's preview: a wrong placement is not accepted as right, and with all things on
  their targets the page says that it is right;
- at the start no thing lies on its target or on another thing, and all can be seen and read;
- nothing else in the book has changed.
