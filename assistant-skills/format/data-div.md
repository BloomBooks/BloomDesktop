# The data div

The first element in `<body>` is `<div id="bloomDataDiv">`. It is never shown. It holds what belongs to the book as a
whole: the title, the languages, the credits, the cover picture. Bloom fills the front and back pages from it.

```html
<div id="bloomDataDiv">
  <div data-book="contentLanguage1" lang="*">tpi</div>
  <div data-book="contentLanguage2" lang="*">en</div>
  <div data-book="bookTitle" lang="tpi"><p>Dok i lus</p></div>
  <div data-book="bookTitle" lang="en"><p>The Lost Dog</p></div>
  <div data-book="coverImage" lang="*" data-copyright="…" data-creator="…" data-license="cc-by">lost dog.png</div>
  <div data-book="copyright" lang="*">Copyright © 2024, SIL PNG</div>
  <div data-book="licenseUrl" lang="*">http://creativecommons.org/licenses/by/4.0/</div>
  <div data-book="topic" lang="en">Animal Stories</div>
  <div data-xmatter-page="frontCover" data-backgroundaudio="tune.mp3" data-backgroundaudiovolume="0.57"></div>
</div>
```

There is exactly one data div. If it is missing, Bloom makes an empty one, and the title and credits are gone.

## The data div wins

Elements on the pages with the same `data-book` and `lang` show the same value. When Bloom updates a book it reads the
data div first, and **writes its values over those on the pages**. So change a title or a credit here. If you change
only the cover page, the change is lost.

If a value is recorded, it holds the same `audio-sentence` spans as the pages do. Keep them the same.

## The keys

Each child has one key attribute, and values have a `lang`: a language tag, or `*` for a value with no language.

| Attribute | Its values come from |
| --- | --- |
| `data-book` | this book |
| `data-derived` | Bloom works it out from other values. Do not change it |
| `data-collection`, `data-library` | the collection's settings. Do not change it here |
| `data-xmatter-page` | see below |

The `data-book` values that you are likely to need:

| Key | `lang` | What it is |
| --- | --- | --- |
| `bookTitle` | each language | the title. Bloom also names the folder after it |
| `contentLanguage1`, `2`, `3` | `*` | the languages that the book shows. The user changes them in the Edit tab |
| `coverImage` | `*` | the cover picture's file name, plain and not URL-encoded. The element may also have a `src` (URL-encoded) and an `alt` with the name in it: change those too |
| `coverImageDescription` | each language | its description. See [picture-descriptions](../skills/picture-descriptions/SKILL.md) |
| `smallCoverCredits` | each language | the author and illustrator, on the cover |
| `originalContributions`, `funding` | each language | on the title page |
| `originalAcknowledgments`, `versionAcknowledgments` | each language | on the credits page |
| `copyright`, `licenseUrl`, `licenseNotes` | mostly `*` | the book's copyright and license. Do not change them unless the user asks: see below |
| `originalCopyright`, `originalLicenseUrl`, `originalLicenseNotes` | `*` | the copyright and license of the book that this one was made from. See below |
| `topic` | `en` | always Bloom's English name for the topic. Empty means none |
| `ISBN` | `*` | When it is empty, the label "ISBN" on the credits page is hidden in print, and phones never show it |
| `insideFontCover`, `insideBackCover`, `outsideBackCover` | each language | text on those covers. The first is spelled this way |
| `customOutsideFrontCover` and the like | `*` | the whole content of a cover that the user has laid out freely |

**To change the copyright or the license** when the owner of the book asks: set `copyright` ("Copyright © 2024, Ana Pérez") and
`licenseUrl` (`http://creativecommons.org/licenses/by-sa/4.0/`; empty for a license in the owner's own words, which go in
`licenseNotes`), and in `meta.json` the same `copyright` and `license` (`cc-by-sa`, or `custom`). Then have Bloom finish the
book, which writes the description and the logo of the license. The license of a translated book may not allow more than
that of the original.

**When a book is made from another one**, a translation for example, Bloom copies that book's copyright and license to the
three `original…` keys and empties `copyright`, so that the person can enter their own. From the `original…` values Bloom
writes the sentence on the credits page: "This book is an adaptation of the original, The Lost Dog, Copyright ©
2018, Ana. Licensed under CC BY 4.0." The person cannot type over them in the older versions of Bloom, so to correct a wrong one, change the
key here, when they ask for it. Newer versions let them reword the sentence (the lock beside it, "Unlock to edit"),
which is kept as `userOriginalCopyrightAndLicense` and replaces Bloom's sentence.

Bloom deletes and sets again every key with "branding" in its name, from the collection's subscription. So the logos and
the sponsor's text of a book made under another subscription, or a lapsed one, disappear when Bloom brings the book up
to date.

In a value with the key `customOutsideFrontCover`, `customInsideBackCover` or `customOutsideBackCover`, the text boxes
and groups have other class names (`edit-inactive`, `tg-inactive`) and other attribute names (`data-book-inactive`), so
that they do not count as values themselves. Bloom changes them back when it builds the page. Leave them so.

## `data-xmatter-page`: what must outlive a front or back page

Bloom builds the front and back pages anew, so an attribute set on such a page would be lost. An entry with
`data-xmatter-page="frontCover"` holds the page's own attributes, such as its music, and Bloom puts them on the new
page.

## See also

[front-and-back-matter](../skills/front-and-back-matter/SKILL.md), [text-and-languages](../skills/text-and-languages/SKILL.md), [meta-json.md](meta-json.md).
