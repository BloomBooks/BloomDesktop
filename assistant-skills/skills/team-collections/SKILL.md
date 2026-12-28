---
name: team-collections
description: "What to do before changing a book in a Team Collection, which a team shares: who has it checked out, checking in, a book that somebody else is working on."
---

# Team Collections

They reach other people. That is why the last step is always the person's.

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
save its older copy of a book over your work. The Assistant does not work there either. So the person closes Bloom, or opens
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
