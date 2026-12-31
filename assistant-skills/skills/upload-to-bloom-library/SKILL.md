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

**The person has to be signed in.** Do not send them to look for the button. Tell them that the sign-in page will open in their
browser, and run `node <package>/tools/bloom/bloom.mjs sign-in`. It waits for them, and says who is signed in and to which site. If
Bloom then says that the site did not accept the sign-in, it has expired: run `sign-in --again`.

**Check each book first**: with Bloom open, `node <package>/tools/bloom/bloom.mjs check-upload "<book>"` says whether the person may
upload it, and whether it replaces one that is there. It uploads nothing. If Bloom refuses, tell the person why.

## One book, in Bloom's Assistant panel

Bloom uploads the book itself. **Never run `Bloom.exe upload` for one book there.** When the person has seen the finished pages and the
check went well, end your turn with this line, with the full path of the book's folder:

```
<!--upload:C:\Users\Ann\Documents\Bloom\Animals\The cat-->
```

The panel shows what the person agrees to by uploading, and the buttons "Upload to Bloom Library" and "Cancel". So do not ask about
either in words. Bloom then uploads the book, shows how it went, and tells you, and you go on at once. Do not repeat what the panel
has shown. If the book was not uploaded, do what you can about the reason, and end your turn with the line again. If you get back
"Cancel", confirm that nothing was uploaded. Offer several books one after the other, each at the end of a turn.

## A whole collection, or an AI outside of the panel

The person can press the button in the Publish tab ("Web"), or you do it without a window, with Bloom's own command:

```
Bloom.exe upload "<book or collection>" -u <email> -d production --dry-run
```

- **The person closes Bloom first**, so in the Assistant panel they use the button in the Publish tab. The command brings the books on this computer up to
  date, and does not notice that a Bloom has the collection open. That Bloom could later save its older copy over them.
- `--dry-run` uploads nothing and says what would happen. For a collection it still brings the books on this computer up
  to date, so save a copy first.
- One book needs a subscription, unless its collection was made with `download --for-edit`. It also needs `--accept-agreements`, which states that the person accepts the
  site's terms. Without it the command prints the terms: only the person can say yes to them. `--help` has the option
  that replaces a book that is already on the site.
- A whole collection needs an Enterprise subscription, and a default bookshelf, which the person chooses in the
  collection's Settings > Bloom Library. It skips books that `.lastUploadInfo` calls unchanged.
- For `-u` and `-d`, use what `sign-in` said. With Bloom closed, `Bloom.exe login -d production` signs in instead.
- `-d dev` goes to a test site with accounts of its own. A test version of Bloom can be set to sign in there. If the person wants
  the real site, they turn off "Use dev.BloomLibrary.org" in Bloom's menu, Bloom starts again, and you run `sign-in` again.

## Which collection

**Upload a book from its own collection, with the settings of that one.** Do not borrow those of another collection to get past a
refusal: tell the person what Bloom said. To correct a book that is on the site, give it a new collection from the settings that came
with it, even if its subscription has expired: "Correcting a book that is there" in the skill
[get-books-from-bloom-library](../get-books-from-bloom-library/SKILL.md#correcting-a-book-that-is-there-to-upload-it-again).

We have not tried these commands for this page.

After a change to many books, say what is where: "The 40 books are changed on this computer. The team does not have them
until you check them in. The six that are on bloomlibrary.org still show the old version there."
