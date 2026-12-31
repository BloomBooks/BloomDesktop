---
name: get-books-from-bloom-library
description: "Get a book from bloomlibrary.org onto this computer, to read, translate or change it, or when the person asks to find books on a topic."
---

# Getting a book from bloomlibrary.org

**You cannot search Bloom Library yet.** When a person asks for books, such as "find me books about goats", say so, and that this is
planned for a later Bloom. They can look at https://bloomlibrary.org themselves and give you the link of a book that they like, and
you get it for them. You can also offer to make a book on that topic with them. Name no books from memory: they may not be there.

The person gives you the address of the book's page, `https://bloomlibrary.org/book/<id>`. `https://api.bloomlibrary.org/v1/books/<id>`
says where its files are (`baseUrl`), its languages and its summary, without a key. Decode `baseUrl` (`%40` is `@`, `%2f` is `/`),
leave out its last part, the title, and give the rest to an installed Bloom:

```
Bloom.exe download --url "https://s3.amazonaws.com/BloomLibraryBooks/<email>/<guid>" --dest "<folder>"
```

**To translate or change somebody else's book, the person makes their own from it**, so that Bloom credits the original.
Use `%LOCALAPPDATA%\SIL\Bloom\Collections\Books From BloomLibrary.org` as the folder. The book then shows in the Collection tab under that name the next
time that Bloom starts, and the person clicks "Make a book using this source".

## Correcting a book that is there, to upload it again

This is for a book that the person uploaded, or may replace for their organization. Bloom's own staff may replace any book. The person
signs in as themselves, also when somebody else uploaded the book, and that one stays its uploader. The site checks whether they may. **Give it a new collection of its own, with the
settings that came with the book**, whether or not its subscription has expired.

**In Bloom's Assistant panel, Bloom does that itself.** Never run the command below there. Before you do anything else, say that
Bloom will get the book from Bloom Library into a new collection of its own, close this collection and open that one, and that the
chat goes on there. Then end your turn with this line, with the address of the book's page:

```
<!--correct:https://bloomlibrary.org/book/<id>-->
```

The panel shows the buttons "Switch and continue" and "Cancel" there, so do not ask in words too. If you get back "Cancel", confirm that nothing was
downloaded or changed. After the switch, Bloom tells you where the collection and the book are, and you go on at once.

**Anywhere else**, use the command:

```
Bloom.exe download --url "<as above>" --dest "<the folder that holds the person's collections>" --for-edit <id>
```

`<id>` is the one in the address of the book's page. Either way, Bloom makes the collection "From Bloom Library - <title>", and says where the book
is.

**Before you change anything, find out whether the person may replace the book**: have them sign in, and run
`node <package>/tools/bloom/bloom.mjs check-upload "<book>"`, as in the skill
[upload-to-bloom-library](../upload-to-bloom-library/SKILL.md). It uploads nothing, so the person agrees to nothing yet. If Bloom
refuses, tell them why, and stop.

The book keeps its branding, its languages and its front and back pages, so that only your correction changes. Correct the book
there, and upload it from there. Never put it in another collection or under the settings of one, which would change those.

**Show the person the corrected pages** before you offer to upload the book, as that skill says.

**When the job is over in the Assistant panel**, also when Bloom refused or the person does not want to go on, offer in a few words to
return to the collection where they were, and end your turn with this line, which shows a button for it:

```
<!--return-->
```

## Translating

**If the book is not in the language of the person's collection, offer to translate it** once they have made their own from it. Say
with the offer that somebody who speaks the language well has to check your translation before others read it.
