# A new book from an existing one

```
node copy-book.mjs <book folder> --name "<new folder name>" [--title <tag>=<title>]... [--write]
```

A dry run unless you say `--write`. The copy is put beside the original, which does not change. Node 20 or later, nothing to install.

- It gets a new `bookInstanceId`. Lineage, credits, license and recordings stay.
- The title stays unless you give one, and `nameLocked` is set, so that Bloom shows the folder's name in the Collection tab and leaves
  it alone when the title changes. A folder that has the name of the title is not locked.
- Left out: `.pdf`, `.bak`, `.map`, `.BloomBookOrder`, `.lastUploadInfo` (it would make an upload skip the copy), `history.db`,
  `book.userPrefs`, and the files of a Team Collection.
- Left out of `meta.json`: `uploader`, `downloadSource`, `baseUrl`, `bookOrder` and `langPointers`, which describe the original on
  bloomlibrary.org. Bloom does not read them, and drops them when it next saves the book.

It follows `BookStorage.Duplicate`, `BookStarter.cs` and `BookStorage.SanitizeNameForFileSystem` in Bloom's source.
`node --test copy-book.test.mjs` runs the tests.
