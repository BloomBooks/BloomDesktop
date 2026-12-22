# Books with sign language, from right to left, or in several languages

## A collection for a new language

Start from the book's own `collectionFiles/book.uploadCollectionSettings`, which has the right languages, sign language, front matter and font. In that copy, give a new
`CollectionId`, set `BrandingProjectName` to `Default` and `IsSourceCollection` to `False`, add the test `SubscriptionCode` (`make-bloom-game`, step 3), and take out `DefaultBookTags`, `Administrators` and `BulkPublishBloomPubSettings`. Keep the
book's exact language tag. The folder must exist before `makeDerivative.mjs` runs.

- **A language written from right to left** also needs `IsLanguage1Rtl` `true`, and a font that has its letters, such as Noto Naskh Arabic. Andika has no Arabic letters.
- **A sign language** needs `SignLanguageName` and `SignLanguageIso639Code`.
- **To add a language to a collection** that no Bloom has open: in the `.bloomCollection` file, copy the block `<Language L2="true">` as `<Language L3="true">` with the new name and code, and fill in `Language3Name` and
  `Language3Iso639Code`. As Language 3 it leaves the title pages of the collection's other books alone.

## Words in every language of the book

bloom-player shows nothing where the reader's language has no text, so a game page is blank for a language that the widget lacked. Give that language the widget's words and places with `copyTextToLanguage` in `bloomGame.mjs`, or as
`{ en: ..., tpi: ... }` in the list, and report it: a speaker must supply the real words.

The credits page shows Language 2 of the collection. When the original has no acknowledgments in that language, `keepCredits.mjs ... --write --also <language>` copies them there, unchanged. A signer's credit can be tagged with the
sign language, and then does not show.

## Sign language

What eight books taught, in the sign languages of El Salvador and Papua New Guinea. A deaf child needs three things from a page: a large signer with nothing over the hands and the face, the question signed again whenever the child wants, and
pictures that can be understood without reading.

- **Room.** Give the signer the largest place on the page: 400 x 267 beside a picture, or 300 x 169 beside pieces to drag. Answers and result words stand clear of the video. Look at it in a window of 740 x 360.
- **The right clip.** Write the `res_` number of each question's video in the plan, name the file for its question, and compare its first picture with the original's slide. Several questions can share one clip. You cannot check the signs: ask in your
  report for a signer to look at the book once.
- **The shape.** A slide can squeeze a video that is stretched in its file, and Bloom shows the file's shape, so the signer comes out too wide. Compare each file (`ffprobe`) with its `rect` in `dump.txt`, and only when they differ encode it again in the
  slide's shape: `ffmpeg -i in.mp4 -vf "scale=728:540,setsar=1" out.mp4`.
- **How the players treat a video.** It starts by itself when the page opens, where the original waits for Play. Check stops it and goes back to its start. Try Again and Play again leave it stopped. When it stops, bloom-player lays Play and Replay on the
  signer's chest; the Play tab shows nothing. List these as differences.
- **A fault, 22 December 2026:** on the Correct and Wrong screens the Play and Replay buttons show and do nothing, in both players, because `Games.less` turns off presses there. After the last try, a child can see the question again only through Play again,
  which sets the score to 0. A fix was being written. Until your Bloom has it, name it in your report; there is nothing to do on the page.
- **What the words say, a picture should say too.** The result needs a face or a thumb beside its words. When an answer is only a word in the original, keep it, and say so.
- **A white start** of two seconds is part of some clips. **A gray shape behind a video** on an old page of the book is the class `bloom-noVideoSelected`, left on its container although it has a video: take it off with Bloom closed.
- **Hands that show a sign** are never redrawn, and never mirrored unless the slide mirrors them.
- **Size.** The videos make nearly all of the published file. Look at the free space on the disk first.
- **A book by the same people** is probably built the same way. The second book of FUDIPES took 23 minutes after 36 for the first, because its page list and scripts could be used again.

## A right-to-left book

One Persian book is converted, and four kinds of page were tried in a test book.

- **Right already:** turning pages, the title bar, words to drag, choosing pictures, results, the score.
- **bloom-player from 2.23.0-games-2027.9** (PR 489) puts the radio button beside its word, keeps the gap between Next and Play again, puts Try Again to the right of Show Answer, fills a target that holds several from its right, and lays Order Words out by the
  direction of the sentence. BloomDesktop needs matching rules, which were being written on 22 December 2026. Until your Bloom has them, **an Order Words page is judged wrongly in the Play tab**: the right sentence is called wrong, and its reverse right.
  bloom-player is right.
- **Leave 34 px free at the right of each choice**, and not at its left, for the radio button.
- **Give every game page some text in the book's language**, such as its title bar, because the page takes its direction from its text.
- **The book's own pages:** an author who worked in a left-to-right collection can have set the text to the "end" side, which is now the left. Look for `text-align: end` in the book's styles, and make it `start`.
- **English in a box of the right-to-left language** needs the mark U+200E after its last full stop, or the full stop stands at the wrong end.
- **Test the order of words by what a reader sees**, from right to left on the screen. `orderWords.mjs` follows the page's own order, and passes in both directions. When you drag, aim at the right part of the word in whose place it goes.
- **Still wrong in Bloom:** the page list runs from left to right, and the English licence text on the credits page has its full stops at the wrong end. "Play again", "Next" and the player's menu are in English in every book.
- A reader of the language must say whether the buttons should stand at the lower left, and whether numbers need the language's own digits.
