---
name: upload-to-bloom-library
description: "Upload books to bloomlibrary.org, or replace one that is there, once the person has seen them and asks for it."
---

# Uploading to bloomlibrary.org

Read [`check-before-publishing`](../check-before-publishing/SKILL.md) first, if you have not already.

An upload is public within minutes, under the person's name and often their organization's. It replaces the book that is
there with the same `bookInstanceId`, for all readers.

**Prepare, and wait.** The person has to see the finished books and then ask for this upload of these books. "Fix them
and upload them" at the start does not count as having seen them. Before that you can look for what a reader would trip
over.

When they ask, they can press the button in the Publish tab ("Web"), or you do it without a window, with Bloom's own command:

```
Bloom.exe upload "<book or collection>" -u <email> -d production --dry-run
```

- **The person closes Bloom first**, unless you are in its Assistant panel. The command brings the books on this computer up to
  date, and does not notice that a Bloom has the collection open. That Bloom could later save its older copy over them.
- **In the Assistant panel, Bloom stays open**, and you upload one book at a time: run `bloom.mjs lock "<book>"`, then the upload, then
  `bloom.mjs refresh "<book>"`, also if the upload failed. Do all three in one turn, because Bloom ends the lock when you end your
  turn. A dry run of one book needs no lock, because it works on a copy.
- `--dry-run` uploads nothing and says what would happen. For a collection it still brings the books on this computer up
  to date, so save a copy first.
- One book needs a subscription, unless its collection was made with `download --for-edit`. It also needs `--accept-agreements`, which states that the person accepts the
  site's terms. Without it the command prints the terms: only the person can say yes to them. `--help` has the option
  that replaces a book that is already on the site.
- A whole collection needs an Enterprise subscription, and a default bookshelf, which the person chooses in the
  collection's Settings > Bloom Library. It skips books that `.lastUploadInfo` calls unchanged.
- **The person has to be signed in.** Do not send them to look for the button. Once they have asked for the upload, tell them
  that the sign-in page will open in their browser, and run `node <package>/tools/bloom/bloom.mjs sign-in`. It waits for them, and
  says who is signed in and to which site: use those for `-u` and `-d`. With Bloom closed, `Bloom.exe login -d production`
  does the same. If Bloom then says that the site did not accept the sign-in, it has expired: run `sign-in --again`.
- `-d dev` goes to a test site with accounts of its own. A test version of Bloom can be set to sign in there. If the person wants
  the real site, they turn off "Use dev.BloomLibrary.org" in Bloom's menu, Bloom starts again, and you run `sign-in` again.
- **Upload a book from its own collection, with the settings of that one.** Do not borrow those of another collection to get past a
  refusal: tell the person what Bloom said. To correct a book that is on the site, give it a new collection from the settings that came
  with it, even if its subscription has expired: "Correcting a book that is there" in
  the skill [get-books-from-bloom-library](../get-books-from-bloom-library/SKILL.md#correcting-a-book-that-is-there-to-upload-it-again).

We have not tried these commands for this page.

After a change to many books, say what is where: "The 40 books are changed on this computer. The team does not have them
until you check them in. The six that are on bloomlibrary.org still show the old version there."
