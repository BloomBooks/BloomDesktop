# Games: still to do

Work on Bloom's games that John wants and that is not built. Take an item out when it is built.

## What every item is measured against: a game can be translated

We do not want to fill the world with games in major languages that cannot be localized. A game made once for a
language of 5,000 speakers may assume anything that is true of that language. A game in a language that others
translate from, such as English, Spanish or French, should not assume what other languages break. When it does, Bloom
and its Assistant say so clearly while the game is being made, and offer another way to make it.

## To do

- **Draw the questions of a game at random.** 59 of the 247 widget books on Bloom Library take their questions at
  random from a larger pool, such as 4 of 13, so that a reader who plays again gets others. Bloom has no such
  setting: a converted book shows all the questions, in a fixed order. Needed: a group of game pages of which the
  reader gets some number, in a random order, with the score and "Next" following the pages that were drawn. When it
  is built, the converter (`assistant-skills/skills/games-from-widget`) should use it.
- **Result messages that have room for a longer translation.** In books made from the "Spell the Word" template, the
  message "Congratulations, your answer is correct." stands on the author's picture of a wooden board. The English fits.
  A much longer translation runs off the board, because a picture cannot grow with its words. Needed: a result box, plain or
  with a picture as its background, that grows with the words in it, in the editor and in the player.
