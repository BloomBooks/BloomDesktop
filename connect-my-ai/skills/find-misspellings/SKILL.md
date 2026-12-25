---
name: find-misspellings
description: Look for possible misspellings and inconsistent spellings in Bloom books written in a language that you do not know, and give the person a page on which to answer. Use when the person asks for a spelling check, typos, or consistent spelling across their Bloom books.
---

# Possible misspellings in a language that you do not know

You are not a speaker, so do not judge. The books hold evidence, a tool collects it, you choose, and the person decides.
Say "worth a look", and not "misspelled".

## 1. Read, and make the lists

```
node <package>/tools/text/word-list.mjs "<collection>" --lang <tag> --out <folder>/words.xlsx
node <package>/tools/text/extract-text.mjs "<collection>" --lang <tag>
node <package>/skills/find-misspellings/find-suspects.mjs "<collection>" --lang <tag> --out <work folder>/suspects.json
```

`word-list.mjs` prints the marks that it found between letters (`'` `-` `:`). Which of them belong to a word differs
between languages and changes the whole list, so look at how they are used, or ask.

**Read the text yourself too**, all of it up to some 20,000 words. No count shows what you see when the same phrase
comes by in another spelling. Leave picture descriptions in, and tell the person that you did, since they can be a third
of the words.

## 2. Choose 20 to 30

`suspects.json` holds more than a person should read. In order of strength:

1. **The same phrase, or the same book, with a word written in two ways.** In a small collection this is the best
   evidence, because the right form may be as rare as the wrong one.
2. **A shape that this language does not have**: a letter three times in a row, a letter seen nowhere else, letters of
   two alphabets in one word.
3. **A space that is missing or extra**, and a word written twice.
4. **A rare word one letter away from a common one.** Alone this is weak: 11 books gave 594 such pairs, and nearly all
   were grammar.

Drop these:

- **Endings.** When the same difference comes back in many pairs, such as a final -n, it is probably grammar. The tool
  learns such endings and lists them. Give them to the person as one question: "Is -n an ending in your language?"
- **Short words**, where nearly everything has a near-twin, **names and loan words**, which are rare and not wrong.

**One word spelled two ways, both often, is a decision and not a slip.** The tool lists these apart, as A, B, C.

You may change the reasons, the order and the labels in the JSON, and translate the labels if the person reads another
language better.

## 3. Give the person the page

```
node <package>/skills/find-misspellings/find-suspects.mjs --from <suspects.json> --only 1,2,5,A --page <folder>/words.html
```

It makes a numbered page: each word in its sentence, with book and page, beside the spelling that it differs from. The
person ticks answers, and a button copies them for the chat. Look at the page before they do, and check each row against
the books.

**Open the page in the person's own browser**, with `start "" "<file>"`, also when you talk in the panel inside Bloom.
That panel is too narrow for the page and runs no scripts, so there the button does not show and what the person ticks
does not reach you. Tell them that they can also answer in the chat by number: "1 change, 2 right as it is".

Say what was not covered: words in pictures, slips in endings, and words that are always misspelled in the same way.

## 4. Correct what was approved

Change only the words that the person approved, one by one, with a program: "Changing words" in
[../../core/writing-a-program.md](../../core/writing-a-program.md). A corrected spelling usually sounds the same, so a
recording can stay. Give the person the list of recorded sentences that changed.

Done when every change in the comparison is on the approved list, and every approved word is changed or accounted for.
