# A game for children who do not read yet

A game that teaches counting, first letters, colors or matching pictures is for children who read little or nothing. Often it still asks them to read: "Menu", "Level 2", "Question 3 of 10", "You got 4 out of 5". Many do not know what a menu is, even when somebody reads it to them.

**Who is it for?** Go by what the game teaches, the words of the rest of the book, and its reading level. When that does not tell, ask.

## Look at every word on every screen

| What the word is for | What to do |
| --- | --- |
| It is what the game teaches or asks about: the word to match, the letter to find | Keep it. |
| It says what to do: "How many are there?" | Keep it short, and give it a recording. Let the thing to tap ask for attention ("The reader does not see what to do" in [SKILL.md](SKILL.md)). |
| It runs the game: menu, start, levels, how far, how well | Show it with a picture, as below. |
| It is for a teacher or parent: how to use the game, credits | Move it off the game's pages. |

| Instead of | For example |
| --- | --- |
| "Menu", "Back to the menu" | a house, or a small picture of the menu page |
| "Start", "Play" | a triangle that points the way the book is read |
| "Level 1", "Count 6–10" | a picture of what is in the level, or one, two or three stars or dots |
| "Question 3 of 10" | a row of dots that fills up: `data-repeat="round" data-repeat-of="rounds"` on a picture ([scores.md](../games-scripted/scores.md)) |
| "You got 4 out of 5" | a row of stars: `data-repeat="points" data-repeat-of="5"` |
| "Well done", "All done!" | a happy picture and a sound |
| "Listen" | a loudspeaker |

Bloom's own Next and Play again have a picture beside the word, and the X that leaves a game has no word. Leave those as they are.

## How

- A picture button is a canvas element with the class `bloom-canvas-button`, a picture and `data-href`: the skill [picture-bubbles-and-buttons](../picture-bubbles-and-buttons/SKILL.md). Make it at least 60 px wide and high, because small fingers miss.
- One meaning has one picture in the whole book, at one place on the page.
- **A picture does not mean the same everywhere.** In some countries a check mark says "wrong", and not every child knows a house as "back to the start". Say what you used, and ask whether the children will know it.
- A picture needs no translation, which helps a book that others will translate.

## Making and converting

- **A new game**: use pictures for what runs the game from the start, and say so in a sentence.
- **A game that is there, or one that you convert**: do not replace words by yourself. Convert it as it is. Then name the words that a child would have to read to get on, and offer pictures for them, as one choice beside keeping the words, or having both. Offer once.
