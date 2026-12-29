---
name: decodable-and-leveled-readers
description: "Work with decodable or leveled readers in Bloom: stages, levels, letters that children have learned, sight words, limits on words, and whether a book keeps to them."
---

# Decodable and leveled readers

A **decodable** book uses only letters that children have learned so far, and a few words that they know by sight. A
**leveled** book keeps to limits for the length of its sentences and pages. The stages and levels belong to the
collection. A book says only which one it is written for.

## The stages and levels of the collection

`ReaderToolsSettings-<lang>.json`, beside the `.bloomCollection` file, for the collection's first language. Bloom makes it when
somebody first opens one of the two tools; if it is missing, write it.

```json
{
  "letters": "a b ch d e g i k n ng o s t u",
  "moreWords": "kati dina ngoma",
  "sentencePunct": "",
  "useAllowedWords": 0,
  "stages": [
    { "letters": "a i n t", "sightWords": "ya" },
    { "letters": "k d", "sightWords": "" }
  ],
  "levels": [{ "maxWordsPerSentence": 5, "maxWordsPerPage": 10, "maxWordsPerBook": 72, "maxUniqueWordsPerBook": 16,
      "thingsToRemember": ["One idea on each page"] }]
}
```

- **`letters`** is the alphabet, in small letters with spaces between them. Letters that are taught together (`ch`, `ng`)
  stand as one, and in a word the longest one counts: `ng` is not `n` and `g`.
- **A stage adds to the ones before it**: list only its new letters and new sight words.
- **The sample words** that the tool shows for a stage come from `moreWords` and from the files in the folder `Sample
  Texts` (`.txt`, UTF-8) that can be written with its letters. They are only a help for the author.
- **Stages by lists of allowed words**: `"useAllowedWords": 1`, and in each stage `"allowedWordsFile": "stage 1.txt"`, a file in the
  folder `Allowed Words` with words divided by spaces, commas or lines. These add up too, and letters no longer count.
- **Limits of a level**; 0 or none means no limit: `maxWordsPerSentence`, `maxWordsPerPage`, `maxWordsPerBook`, `maxUniqueWordsPerBook`,
  `maxGlyphsPerWord` (letters in a word), `maxSentencesPerPage`, `maxSentencesPerBook`, and the averages `maxAverageWordsPerSentence`,
  `maxAverageWordsPerPage`, `maxAverageSentencesPerPage`, `maxAverageGlyphsPerWord`.

Keep every other field. Changing a stage changes what Bloom marks in every book of that stage. Bloom reads the file again
each time that the person goes to the Edit tab, so make the change while another tab is open.

## The stage or level of a book

Two places, with the book locked:

- **The class on `<body>`** says what the book is: `decodable-reader`, `leveled-reader`, or both. To say that it is not, take the class away
  and add `decodable-reader-off` or `leveled-reader-off`. (Without it, a book made from Bloom's template for such readers gets the
  class back.)
- **`tools` in `meta.json`** has the number: `{"name": "decodableReader", "enabled": true, "state": "stage:2;sort:alphabetic"}` and
  `{"name": "leveledReader", "enabled": true, "state": "3"}`. Keep the other tools in the list.

Bloom works out the rest: `data-decodablestage` and `data-leveledreaderlevel` on `<body>`, and the number on the cover, where the front
matter shows it.

## Checking a book against its stage or level

Bloom marks words and sentences only on the page that is open in the Edit tab, and only the tool there counts a book. For a whole book, or
a list of all the words of each stage, count yourself, as Bloom does:

- Count the box of the book's first language on content pages. Leave out picture descriptions, and pages with
  `bloom-ignoreForReaderStats` (games) or `bloom-nonprinting`.
- A word fits a decodable stage when it is a sight word up to that stage, or when all its letters, taken with the longest
  first and without regard to capitals, are in the stages up to there.

Give the person the words with their pages. Whether another word says the same is for a speaker of the language to judge.
