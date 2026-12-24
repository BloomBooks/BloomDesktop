# Text across many books

For word lists, possible misspellings, consistency, search and replace, and anything else that reads the words. The parts of a page that hold
text are in `format/translation-groups.md`.

## Which text

Each text on a page is in several boxes side by side, one for each language, and only some of them show. Decide these before you count:

- **Which language.** Go by the `lang` of the box. The collection's first language is in the `.bloomCollection` file, but a book may be
  in another: count the words by `lang` in every book first and tell the person what you found. Leave out `lang="z"` and `lang="*"`.
- **Hidden languages.** A box that does not show still has text, often the source from which the book was translated. For a word list of a language,
  include it. For "what readers see", take only boxes with `bloom-visibility-code-on`.
- **The pages between the front and back matter, and the title.** Credits are full of names and English. Take the title from the data div, once:
  it is repeated on the cover and the title page.
- **Descriptions of pictures** (`bloom-imageDescription`) are text of the book, though not printed. Say whether you counted them.
- **Text that is part of a picture** is not in any box, and neither is the text of a scanned page. Say so if a book has pages with no text.

## A word list

Join the whole paragraph before you split it into words, because recording marks and bold can begin in the middle of a word. Then:

- Normalize to NFC, or one word with an accent counts as two.
- Letters are more than a to z. Take `\p{L}` and `\p{M}`, and the marks that the language uses inside words: apostrophes (' ’ ʼ ꞌ), hyphens,
  perhaps a colon. **Ask the person which marks are letters**, or look at how they are used. This changes the whole list.
- Take out soft hyphens (U+00AD). Leave U+200C and U+200D, which are part of the spelling in some scripts. A script with no spaces between words needs
  the person's help, or word breaks (U+200B) if the text has them.
- Fold capitals together for counting, and keep the original forms. Turkish and some other languages have their own rules for i.
- Give the count, and the books and pages where a word is found. A list without places cannot be checked.

Deliver it as something that they can sort: a `.csv` file in UTF-8 **with a byte order mark**, because without the mark Excel garbles special letters.

## Possible misspellings in a language that you do not know

You are not a speaker, so do not judge. Look for evidence, and let the person judge. In order of strength:

1. **An impossible shape for this language**: a letter three times in a row, or a mark or letter seen nowhere else. In our trial, `nuxunnnen` stood
   against 17 of `nuxunnen`.
2. **A rare word one letter away from a common one**: seen once, beside 80 of its near-twin. Compare the places, too: the same phrase in both is strong.
3. **One word spelled two ways, both often.** This is not a slip but a decision that somebody has to make. List it separately.
4. **A difference only in tone marks, accents or the kind of apostrophe**: `ngòma` once and `ngòmà` six times. Either a slip or another word.

**Take out grammar before you show the list.** In 11 Soninke books the second test gave 69 pairs, and most were surely good words: `leminu` and `leminun`,
`tuure` and `tuuren`, `yaaxe` and `yaaxen`. When the same difference (here a final -n) comes back in many pairs, it is probably an ending. Group pairs by
their difference, and show such a group as one question: "Is -n an ending in your language?" Do the same for a first letter that changes. With short words,
nearly everything has a near-twin, so leave out those of fewer than four or five letters. Names and foreign words are rare, not wrong.

Show 20 or 30 of the best candidates, each with its sentence, book and page, and the common form. A list of 500 will not be read. Do not say "misspelled";
say "worth a look".

## Correcting

Change only what the person approved, word by word. "All of them" about a list that they have read is approval; about a list that they have not seen, it is not.

- **Match whole words**, with the word boundaries of this language: `\b` in JavaScript takes é and ɛ for spaces. Use the same splitting as for the list.
  Keep the capital letters as they are.
- **The word may be split by markup.** If a match crosses a `<span>`, change the text on each side and keep the spans.
- **Recorded text.** When the box or a span in it is an `audio-sentence`, readers hear the old words after you change the text. A corrected spelling
  usually sounds the same, so the recording can stay, but tell the person which sentences it concerns. **Never reword a recorded sentence without saying so.**
  Leave the recording's own marks alone: see `format/talking-books.md`.
- **Titles and credits**: change the data div, since the copy on the page is overwritten. A new title also renames the book's folder.
- **The same word in another language's box** is another word. Restrict every replacement to one `lang`.

## Checking consistency

The same approach serves names of characters, terms, quotation marks, spaces before punctuation, and numbers of pages. Find the variants, count them, show
the minority with places, ask which is right, then change. Check in the comparison that only the words on your list changed: it shows the old and the new wording.

## Before you call it done

- Every change in the comparison is on the approved list, and every approved item is changed or accounted for.
- The person has the list of recorded sentences whose text changed.
- You have said what was not covered: words in pictures, books that you skipped, languages that you left.
