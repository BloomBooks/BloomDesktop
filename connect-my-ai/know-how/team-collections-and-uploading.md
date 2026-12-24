# Team Collections, and bloomlibrary.org

Both reach other people. That is why the last step is always the person's.

## Is this a Team Collection?

It is if `TeamCollectionLink.txt` lies beside the `.bloomCollection` file. Then the folder on this computer is one member's copy. The team's own copy is in a shared folder
or online. Bloom moves books between them.

**Checking out** a book means: "I am working on this, nobody else may." Bloom then lets this person edit it. **Checking in** sends their version to the team and lets others
have it. For everyone else, their Bloom then replaces its copy with the new one.

## Change only books that this person has checked out, on this computer

Bloom takes for granted that a book which is not checked out has no changes. If you change its files, Bloom does not notice and does not send your change to the team. It stays on this
computer only, looks finished, and disappears without a warning when somebody checks in a newer version.

To see the state, read `TeamCollection.status` in the book's folder, which is JSON. `lockedBy` is the email address of the one who has it, and `lockedWhere` is the
name of the computer; compare that with `$env:COMPUTERNAME`. Both must be this person and this computer. `lockedBy` empty means that nobody has it, and `this user` marks a new
book that has not been checked in yet. That is what the file said when Bloom last wrote it: the person's Bloom is the authority.

So for a job on a Team Collection:

1. Count the books that the job concerns, and who has each. Tell the person.
2. **The person checks out the books**, in the Collection tab of Bloom ("Check out book"). For hundreds of books this blocks the whole team and takes many clicks, so
   talk about it: do it in groups, or when the team is not working, or let the administrator do it.
3. Work on those only. Check the status file again just before you write.
4. The person looks at the result and **checks in**.

If a book was changed here while somebody else changed it for the team, Bloom keeps the team's version and puts the other in a "Lost and Found" folder of the shared collection. Nothing is destroyed, but
the person has to sort it out.

What to leave alone, always:

- `TeamCollection.status`, `TeamCollectionLink.txt`, and the shared folder that it names. A wrong status makes Bloom believe that a book is free, or that it is taken.
- Checking books in or out by changing files. Only Bloom does it properly.
- Taking a book that somebody else has checked out, for whatever reason. Ask the person to talk to them.
- Renaming or deleting books. For the team, Bloom has to know about these.

`external/process-book`, with which a program asks Bloom to lay out a book, refuses in a Team Collection. "Update Book" in the book's menu works for a book that is checked out.

A new book, such as a big book made from a shared one, starts as this person's alone. The team gets it when they check it in. Take `TeamCollection.status` out of the copy, or Bloom
takes it for the original.

## Uploading to bloomlibrary.org

An upload is public within minutes, under the person's name and often their organization's. Uploading a book that is already there replaces it for all readers. Whoever has already downloaded it keeps
the old one. **So prepare, and let the person press the button** in the Publish tab ("Web").

What you can do before:

- Look for what a reader would trip over: missing pictures or recordings, text in two languages where there should be one, pictures without credits, an empty title, no topic, no
  description (`summary` in `meta.json`).
- Copyright and license are statements that the person makes. Point out when they are missing or do not agree with those of the pictures. Do not fill them in by guessing.
- After a change to many books, say which of them are on the site already, since those need uploading again to reach anyone. The person may not remember; the site is
  the only sure source.

Bloom can also upload from the command line: `Bloom.exe upload "<folder>" -u <email> -d production`. Before you use it:

- The person has seen the finished books and asked for this upload, now, of these books. "Fix them and upload them" at the start does not count as having seen them.
- Whole collections need an Enterprise subscription. A single book by command line needs a Bloom newer than 6.5, a subscription, and `--accept-agreements`, which states that the person
  accepts the site's terms. Only they can say that.
- Try `--dry-run` first, which uploads nothing. For a collection it still brings the books on this computer up to date, so save a copy first.
- `-d dev` goes to a test site, and needs an account there.

We have not tried these commands for this page. They come from Bloom's source.

## Before you call it done

- Say what is where: "The 40 books are changed on this computer. The team does not have them until you check them in. The six that are on bloomlibrary.org still show the old version there."
