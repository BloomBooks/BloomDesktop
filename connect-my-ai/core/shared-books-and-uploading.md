# Team Collections, and bloomlibrary.org

Both reach other people. That is why the last step is always the person's.

## Team Collections

`TeamCollectionLink.txt` beside the `.bloomCollection` file means that the books are shared with a team. The folder on
this computer is one member's copy, the team's copy is in a shared folder or online, and Bloom moves books between them.
**Checking out** a book means "I am working on this, nobody else may". **Checking in** sends this person's version to
the team, and everyone else's Bloom takes it.

**Change only books that this person has checked out, on this computer.** Nothing stops a program from changing the
others, and Bloom takes for granted that they have no changes. Your work would look finished, stay on this computer
only, and disappear without a warning when somebody checks in a newer version.

`TeamCollection.status` in the book's folder (JSON) says who has it: `lockedBy` is an email address and `lockedWhere` a
computer, to compare with `$env:COMPUTERNAME`. Both must be this person and this computer. Empty means nobody, and `this
user` marks a new book that was never checked in. The person's Bloom is the authority; the file is what it last wrote.

**While Bloom has a Team Collection open, change no books in it.** `bloom.mjs lock` and `refresh` refuse them, and Bloom could
save its older copy of a book over your work. The AI Helper does not work there either. So the person closes Bloom, or opens
another collection, before you change a book.

1. Count the books that the job concerns, and who has each. Tell the person.
2. **The person checks out the books** ("Check out book" in the Collection tab). Hundreds of books block the whole team
   and take many clicks, so talk about it: in groups, when the team is not working, or through the administrator.
3. Read the status file again just before you change a book.
4. `bloom.mjs finish` refuses these books. The person right-clicks each checked-out book and chooses **More > Update
   Book**.
5. The person looks at the result and **checks in**.

Leave these to Bloom, always: `TeamCollection.status`, `TeamCollectionLink.txt`, the shared folder, checking in or out,
and renaming or deleting books. If somebody else has a book that you need, the person talks to them. When two people
changed one book, Bloom keeps the team's version and puts the other into "Lost and Found" in the shared collection.

A new book, such as one made with `copy-book.mjs`, is this person's alone until they check it in.

## What a reader would get

Publishing works on a copy and leaves things out. **A page whose only text is in a language that is not chosen for
publishing is dropped without a word**, which happens easily to a page that you add in a second language. The choice is
in `publish-settings.json`, under `bloomLibrary.textLangs`, for the website and for phones: `Include` and `IncludeByDefault`
are in, `Exclude` and `ExcludeByDefault` are out. In the same way, `bloomLibrary.audioLangs` says which languages keep their
recordings, and `bloomPUB.motion` whether pictures move. The survey shows it, and `bloom.mjs
check` publishes a temporary copy and lists the pages and languages that come out. The person ticks the language in the
Publish tab.

## Getting a book from bloomlibrary.org

The person gives you the address of the book's page, `https://bloomlibrary.org/book/<id>`. `https://api.bloomlibrary.org/v1/books/<id>`
says where its files are (`baseUrl`), its languages and its summary, without a key. Decode `baseUrl` (`%40` is `@`, `%2f` is `/`),
leave out its last part, the title, and give the rest to an installed Bloom:

```
Bloom.exe download --url "https://s3.amazonaws.com/BloomLibraryBooks/<email>/<guid>" --dest "<folder>"
```

**To translate or change somebody else's book, the person makes their own from it**, so that Bloom credits the original.
Use `%LOCALAPPDATA%\SIL\Bloom\Collections\Books From BloomLibrary.org` as the folder. The book then shows in the Collection tab under that name the next
time that Bloom starts, and the person clicks "Make a book using this source". Only a book that the person uploaded goes
straight into their own collection. You cannot search the website this way: the person finds the book there.

## Uploading to bloomlibrary.org

An upload is public within minutes, under the person's name and often their organization's. It replaces the book that is
there with the same `bookInstanceId`, for all readers.

**Prepare, and wait.** The person has to see the finished books and then ask for this upload of these books. "Fix them
and upload them" at the start does not count as having seen them. Before that you can look for what a reader would trip
over: [what-a-reader-misses.md](what-a-reader-misses.md).

When they ask, they can press the button in the Publish tab ("Web"), or you do it without a window, with Bloom's own command:

```
Bloom.exe upload "<book or collection>" -u <email> -d production --dry-run
```

- `--dry-run` uploads nothing and says what would happen. For a collection it still brings the books on this computer up
  to date, so save a copy first.
- One book needs Bloom 6.6 or later, a subscription, and `--accept-agreements`, which states that the person accepts the
  site's terms. Without it the command prints the terms: only the person can say yes to them. `--help` has the option
  that replaces a book that is already on the site.
- A whole collection needs an Enterprise subscription. It skips books that `.lastUploadInfo` calls unchanged.
- The person signs in first, in the Publish tab or with `Bloom.exe login`. `-d dev` goes to a test site with accounts of
  its own.

We have not tried these commands for this page.

After a change to many books, say what is where: "The 40 books are changed on this computer. The team does not have them
until you check them in. The six that are on bloomlibrary.org still show the old version there."
