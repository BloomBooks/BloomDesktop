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
time that Bloom starts, and the person clicks "Make a book using this source". Only a book that the person uploaded goes
straight into their own collection.

**If the book is not in the language of the person's collection, offer to translate it** once they have made their own from it. Say
with the offer that somebody who speaks the language well has to check your translation before others read it.
