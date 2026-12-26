---
name: find-misspellings
description: Look for possible misspellings and inconsistent spellings in Bloom books written in a language that you do not know, and have a speaker decide about each. Use when the person asks for a spelling check, typos, or consistent spelling across their Bloom books.
---

# Possible misspellings in a language that you do not know

You are not a speaker, so never correct by guess. The books hold the evidence, you choose what is worth a look, and
somebody who speaks the language decides. Say "worth a look", and not "misspelled".

## 1. Get the words, and read the text

```
node <package>/tools/text/word-list.mjs "<collection>" --lang <tag> --out <work folder>/words.json
node <package>/tools/text/extract-text.mjs "<collection>" --lang <tag>
```

`word-list.mjs` prints the marks that it found between letters (`'` `-` `:`). Which of them belong to a word differs
between languages and changes the whole list, so look at how they are used, or ask.

**Read the text yourself**, all of it up to some 20,000 words. No count shows what you see when the same phrase comes
by in another spelling. Leave picture descriptions in, and tell the person that you did, since they can be a third of
the words.

## 2. Choose 20 to 30

Write a small program that compares the words and their neighbors. In order of strength, look for:

1. **The same phrase, or the same book, with a word written in two ways.** In a small collection this is the best
   evidence, because the right form may be as rare as the wrong one.
2. **A shape that this language does not have**: a letter three times in a row, a letter seen nowhere else, letters of
   two alphabets that look alike in one word.
3. **A space that is missing or extra**, and a word written twice. Many languages join or double words on purpose, and
   then it happens often.
4. **A rare word close to a common one**: a letter more, less, doubled or changed, or two that changed places. Alone
   this is weak: 11 books gave 594 such pairs, and nearly all were grammar.

Drop these:

- **Endings.** When the same difference comes back in many pairs, such as a final -n, it is probably grammar. Compare
  the words without such endings too, because a slip can stand before one. Ask the person one question about them:
  "Is -n an ending in your language?"
- **Short words**, where nearly everything has a near-twin; **names and loan words**, which are rare and not wrong; and
  **noises** such as "aaaah".

**One word spelled two ways, both often, is a decision and not a slip.** Ask about these apart from the others: is it
one word, and if so, which spelling do they want everywhere?

## 3. Let a speaker decide

Make one numbered web page: each word in its whole sentence, with book and page, beside the spelling that it differs
from in its own sentence, and why you noticed it. Say at the top that these are not corrections and that nothing has
been changed. The person answers in the chat by number: "1 change, 2 right as it is". If they do not speak the language
themselves, the page is for somebody who does.

Check each row against the books, and look at the page before they do. **Open it in the person's own browser**, with
`start "" "<file>"`, also when you talk in the panel inside Bloom, which is too narrow for it and runs no scripts.

Say what was not covered: words in pictures, slips in endings, and words that are always misspelled in the same way.

## 4. Correct what was confirmed

Change only the words that the speaker confirmed, one by one, with a program: "Changing words" in
[../../core/writing-a-program.md](../../core/writing-a-program.md). A corrected spelling usually sounds the same, so a
recording can stay. Give the person the list of recorded sentences that changed.

Done when every change in the comparison is on the confirmed list, and every confirmed word is changed or accounted for.
