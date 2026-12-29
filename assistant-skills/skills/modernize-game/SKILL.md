---
name: modernize-game
description: "Turn an older game page (Comprehension Quiz, Choose Word from Image, Choose Image from Word) into the kind that Bloom makes now. Use when the person wants a quiz or game page modernized, upgraded, updated or made like the new ones, says that it is legacy, or cannot change something on it, such as moving the answers, adding a picture, having more answers or making the question bigger."
---

# Turn an older game page into the new kind

On Bloom's older game pages everything has a fixed place. On the new kind the person can move and resize everything and add pictures, and the page plays as
before. A tool does the work, and **you need no other page of these instructions for this**. Work only on the page that the person means, usually the one that is open. Do not
survey the collection, read the other pages or look at other games: that costs the person's plan and helps nothing.

**When the person asked for the new kind** (modernize, upgrade, make it like the new ones), do it. **When they asked for something that the older page cannot do**
(move the answers, add a picture), say that this page is of Bloom's older kind, on which that is not possible, offer to turn it into the new kind,
and wait for a yes. Do not say "canvas": people do not know the word.

1. `node <package>/tools/bloom/bloom.mjs find` gives the book and the page that are open. `node <package>/skills/modernize-game/modernize-game.mjs "<book>" --list` says
   which pages are of the older kind.
2. `node <package>/tools/bloom/bloom.mjs lock "<book>"`, then `node <package>/tools/snapshot/snapshot.mjs take "<collection>" "Before the game page was modernized"`.
3. `node <package>/skills/modernize-game/modernize-game.mjs "<book>" --pages 10 --write`. For a person who wants more answers, add `--answers 4`: the page then has room for
   four, and they fill in the empty ones. Add `--check-button` only if they want readers to choose first and then tap Check.
4. `node <package>/tools/snapshot/snapshot.mjs done "<collection>" "Modernized page 10"`, then `node <package>/tools/bloom/bloom.mjs refresh "<book>"`, **also when the tool left the page alone**.
5. Look at the page once: `node <package>/tools/pictures/page-pictures.mjs "<book>" --out <folder> --pages 10 --scale 0.5`. Is every word and picture there, with nothing on
   top of another?

**Then tell the person**, in a few sentences: the page is of the new kind, its words, pictures and right answers are the same, and they can now move and resize everything. A tap still
says at once whether an answer is right. Ask them to try a right and a wrong answer under **Play** above the page. If the tool said that the book has other older game pages, offer to do those too,
and convert them only when they say so.

- **If the tool leaves the page alone, it says why.** Tell the person that in plain words. Do not convert the page by hand.
- **More answers later, or another right answer:** in the Game Tool this page is a "Scripted Game", which has no button for these. So the person asks you. Copy a
  `.game-choice` element, with another place, and give the right ones the class `game-choice-correct`.
- Readers need an up-to-date Bloom Reader for the new kind.
