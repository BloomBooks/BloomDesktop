# `meta.json`

`meta.json` holds the book's identity and what a catalog needs. **Most of it is worked out from the HTML** when Bloom
saves the book, so change the HTML and leave this file alone. You read it more often than you write it: it is a quick
way to list many books.

```json
{
  "bookInstanceId": "2c137db7-2f52-43d7-b2ca-90e751ea4979",
  "bookLineage": "056B6F11-4A6C-4942-B2BC-8861E62B03B3,e9af416c-8466-4ce2-a1c7-8e793040846b",
  "title": "The Lost Dog",
  "allTitles": "{\"tpi\":\"Dok i lus\",\"en\":\"The Lost Dog\"}",
  "nameLocked": false,
  "license": "cc-by-nc-sa",
  "copyright": "Copyright © 2022, …",
  "tags": ["topic:Animal Stories", "bookshelf:…"],
  "pageCount": 16,
  "features": ["talkingBook"]
}
```

## What only this file knows

| Field | Meaning |
| --- | --- |
| `bookInstanceId` | the book's identity, a GUID. **Never change it on a book that stays the same book**: Bloom Library uses it to know which book an upload replaces, and Team Collections use it too. **Always give a copy a new one** |
| `bookLineage` | the `bookInstanceId` of each ancestor, oldest first, divided by commas. `056B6F11-4A6C-4942-B2BC-8861E62B03B3` is Bloom's Basic Book |
| `nameLocked` | true if the folder keeps its name when the title changes. Bloom shows that name in the Collection tab. The user may have chosen it with Rename, or a tool did (`copy-book.mjs` sets this too), so do not tell the person that they chose the name. Otherwise Bloom names the folder after the title |
| `tags` | bookshelves and other tags; the topic comes from the data div |
| `summary` | the description on Bloom Library. It often tells the story in English or another big language, which helps when you cannot read the book |
| `draft` | true if an upload is to be a draft |
| `license`, `licenseNotes`, `copyright` | copies of the values in the data div, for bloomlibrary.org. **Bloom writes them only when the person uses its dialog**, so change both places: [data-div.md](data-div.md) |
| `author`, `typicalAgeRange` ("6-8"), `readingLevelDescription`, `subjects` | what an ePUB says about the book, with `summary`. A subject is `{"value": "YBCS", "label": "…"}`, a Thema code and its name |
| `features` | what the published book has. Bloom works it out when it publishes, except `"blind"` with `"blind:<language>"`: they say that the book is accessible to the visually impaired in its first language. Add them only when its pictures are described in that language, and the person says so |
| `tools`, `currentTool`, `toolboxIsOpen` | the state of Bloom's toolbox |

## What comes from the HTML

`title`, `allTitles` (JSON in a string), `originalTitle`, `isbn`, `credits`, `pageCount` and `isRtl`. If one of these differs from the HTML, the HTML is right. `country`, `province` and `district`
come from the collection. `features` is filled when a book is published, so an empty list does not mean that there are
no recordings.

`languages`, `langPointers`, `uploader`, `baseUrl` and `downloadSource` are only in books that came from Bloom Library.
Leave them.

If the file is missing, Bloom makes one **with a new identity**. If you must change a field, parse the JSON, change that
field, keep every other field, and write the file as UTF-8.

## See also

[collection-folder.md](collection-folder.md) for copying a book, [data-div.md](data-div.md).
