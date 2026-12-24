# How should an AI act on the Bloom world?

This answers the question in [PLAN.md](PLAN.md): of all the ways an AI can act on Bloom books, which should it use for a
given job, and which should the team invest in? It was written on 24 December 2026 from the code on this branch, from the
installed Blooms on John's computer, and from changes made three ways to a real book and timed.

## The rule

**Change the book's files, and let Bloom work out everything that Bloom normally works out.** Go to Bloom's window only for
what exists nowhere else.

For a new request, ask these questions in order and stop at the first yes.

1. **Does it only read?** Read the files. Bloom need not be running.
2. **Does Bloom already have one command for the whole job?** Use that command. Examples are `Bloom.exe upload`, and
   "Update Book" on the Collection tab.
3. **Can the result be written in the book's files?** Change the files with a program, in this way:
   - Write what an author would decide: the words, which picture, the page size, which panes there are.
   - Change a title or a credit in the data div (`#bloomDataDiv`). Bloom makes the cover and title page again from it.
   - Delete the stored pixel sizes that your change made wrong. Do not calculate new ones.
   - Have Bloom finish the book (`external/process-book`), or leave it the note that is described below.
4. **Does it exist only in a window?** Recording, judging a picture and some game set-up are examples. The person does that
   step, and Claude tells them where to click. Driving the window by program is for developers.

Two things hold for every way. Bloom must not have the book open while its files change. And nothing leaves the computer
(an upload, a Team Collection check-in) until the person has looked.

## What we measured

The book was "The Moon and the Cap", which ships with Bloom: 18 pages, A5 portrait. Each change was made in Bloom's
window over the CDP port, then in the HTML followed by `external/process-book`, then in the HTML alone. The resulting files
were compared.

| Change | In Bloom's window | HTML, then process-book | HTML alone |
|---|---|---|---|
| Title | 5.7 s | 9.8 s | 3 ms |
| Replace one picture with a 5000 x 7000 one | 6.7 s | 11.1 s | 8 ms |
| Page size, A5 portrait to 16x9 landscape | 14.6 s | 9.6 s | 5 ms |
| Much longer text on one page | 5.5 s | 9.6 s | 2 ms |

The window times start with the book selected and end when Bloom has saved it. They include 2 to 3 seconds of fixed waits in
the script, except for page size, which has under one second. Two of the four changes were not pure clicking: the script
handed Bloom the picture, and the page size, through its API. Without `--e2e`, choosing a picture file opens a Windows file
dialog, which the CDP port cannot reach.

**Speed is not what separates the window from process-book.** For one small change to one book, the window was quicker.
Process-book always lays out every page, at about half a second a page. The window costs more in two other ways. Its time
grows with every page touched, and its script breaks easily. About a dozen of our runs failed over timing, the position of a
click on a thumbnail, or a dialog that the script did not expect.

### What the HTML-only change missed, and what repaired it

| What Bloom normally adjusts | After process-book | After only opening the book in the Edit tab |
|---|---|---|
| Title changed in the data div: cover, title page, `meta.json`, the names of the `.htm` file and the folder | All correct | All correct |
| Title changed only on the cover page | **The change was thrown away**, and the old title came back | Not tried |
| Page size: where each picture sits on its page | Same numbers as the window gave | **Wrong on every page that nobody opened** |
| Picture: shrinking a 5000 x 7000 file | Done (2743 x 3840) | Not done |
| Picture: removing the old picture's copyright, creator and license | Done | Done |
| Picture: the old file, which no page uses now | **Deleted** | **Deleted** |
| Picture: the frame's shape | **Still the old picture's shape** | Still the old picture's shape |
| Longer text: marking the page as overflowing | **Not marked, and not reported** | Not tried |
| The thumbnail in the collection list | Not remade. `external/update-book` remade it, in 0.25 s | Remade when the book was added |

Three of these need explaining.

**The picture frame repairs itself if you delete the old frame.** Bloom keeps a picture's frame until the space around it
changes size, so a new picture of another shape stays in the old frame. We replaced the whole frame with a plain
`<img src="new-picture.jpg">` directly inside the `bloom-canvas` div. Process-book then produced exactly the numbers that
the window had produced (108.072 px from the left, 252.513 px wide). Deleting only the frame's size, or only
`data-imgsizebasedon`, did not work.

**Process-book does not say when text no longer fits.** The window marks the box `overflow` and the page `pageOverflows`.
Process-book measures the page in the same way but leaves those marks out on purpose, and its reply holds only a page count.
So an AI that adds a page of questions or makes a big book has to look at pictures of the pages to find text that is cut off.

**A book can carry a note that asks Bloom to finish it.** Bloom already has one:
`<meta name="pageLayoutUpdateLevel" content="-1">`. With it, Bloom laid out the whole book as soon as the book was opened in
the Edit tab, and the numbers matched the window's. So an AI can work with Bloom closed. This is in the code of 6.5 and
master; we tried it on master. In a book marked with 1, a file-only page size change stays wrong on every page nobody opens.

### What happens when Bloom has the book open

We changed a page's text on disk while the book was selected in Bloom. The person then edited the title in the Edit tab.
**Bloom saved its own older copy over the change, and said nothing.** Calling `external/update-book` after the change
prevented this: the same steps then kept both changes. In developer and alpha builds Bloom sometimes notices the difference
as the person leaves the Edit tab, and shows a problem report. Beta and release builds skip that check.

## The ways as they are today

"Installed release" below means Bloom 6.4.5, which is on John's computer, together with the code on the `Version6.4` branch.
Beta is 6.5.106.

| Way | In an installed release? | Needs Bloom running? | Team Collections | How stable? |
|---|---|---|---|---|
| CDP port (Bloom's window) | Yes, always on | Yes | Bloom applies its own rules | Changes with every UI change |
| HTTP API, `external/*` | **6.5 and later** for books. 6.4 has only `login` and `bringToFront` | Yes, on the Collection tab for most | Refuses to change books | Kept steady for BloomBridge |
| HTTP API, everything else | Yes, always on | Yes | Varies | None promised; the front end and C# change together |
| Book files | Any version | No, and better closed | **Nothing stops you** | High; new Blooms open old books |
| `Bloom.exe` commands | Yes, but uploading one book needs 6.6 | No | `hydrate` and `changeLayout` refuse | Used by the harvester, so steady |
| `blorg` for bloomlibrary.org | Not part of Bloom, and not on npm yet | No | Does not apply | Says itself that it is not stable |
| MCP server | Does not exist | It depends on how it is built | It depends on how it is built | |
| Skill or plugin | Could ship today | No | Carries instructions only | Ours to version |

### CDP into Bloom's window

This can do whatever a person can do in Bloom's web pages, and Bloom makes every adjustment. It cannot reach the parts
that are still WinForms or Windows dialogs, such as the file picker. The port is the HTTP port plus 2 since 6.4; before
that it was always 9222. No setting or developer flag is needed: the code that opens it runs in every build except unit
tests. Any program on the computer can use it. We found that a dialog is a separate browser on the same port number, which
answers at `[::1]` while the main window answers at `127.0.0.1`. A script that knows only one of them sees Bloom stop
answering for no visible reason. The team's helpers for driving Bloom this way come to about 73,000 lines in `src/BloomE2E`,
which shows what reliable driving costs.

### Bloom's HTTP API

A program finds Bloom by trying ports 8089, 8092, 8095 and so on, and asking each for `common/instanceInfo`. The reply names
the open collection and all the ports. It does not give Bloom's version, the active tab, or whether the collection is a Team
Collection.

`external/process-book` finishes a book anywhere on disk, using the open collection's settings, and may rename the folder.
`external/update-book`, `add-book` and `select-book` keep Bloom's list and memory in step with the disk.
`external/collection-languages` gives the languages. The `aiImageEditor/*` endpoints serve one editor window that a person
has opened on a page, so they are not a way to work through a book.

**Calling an endpoint that does not exist is not harmless.** Developer, alpha and beta builds show a "Cannot Find API
Endpoint" dialog, which blocked every later call in our runs. A release build shows a message that does not block. This also
happens when a real endpoint is called while Bloom is still opening the collection. So an AI cannot find out what a Bloom
offers by trying, and today it has to work out the version from the program file.

Requests must be addressed to `localhost`. Otherwise the API accepts any program or web page, with no password.

### Changing the files

This is the fastest way by far and the only one that suits 400 books. Everything rests on knowing the format, which
`connect-my-ai/format/` now describes, and on checking afterward with the validator and the comparison tool.

Nothing protects a Team Collection here. If a book that is not checked out is changed on disk, Bloom's sync can move that
version to Lost and Found and put the team's version back (`TeamCollection.cs`; read, not tried). The check in process-book
looks only at the collection that Bloom has open, so a book folder in some other Team Collection is processed without a
complaint.

### `Bloom.exe` commands

The commands are `hydrate`, `upload`, `login`, `download`, `getfonts`, `changeLayout`, `createArtifacts`, `sendFontAnalytics`
and `spreadsheetExport`. They need no running Bloom, and all but `login` and the single-book upload are in the installed
release. **On 6.4 they are the only way for a program to have Bloom work on a book.**

**`createArtifacts` is the best check there is today of what Bloom will do with a book.** It publishes a copy of the book to a
folder, using the real collection's settings, so an AI can see which pages and languages survive. It took 11 seconds on our
book. In one trial of the French questions, an agent used it on 6.4.5 and found that Bloom would drop the new page, because
the book's `publish-settings.json` excluded French. Nothing else it did had shown that. Pass `--noAnalytics --testing`, and
give it a copy, because it updates the book first. It does not finish the layout: a book that carried the -1 note still
carried it afterward, with the old pixel positions.

**`hydrate` is for converters.** It changed our book's page size in 1.6 seconds and left the -1 note. However, it is told only
the languages, the page size and the front/back matter pack, so it knows nothing of the collection's styles or branding, and
pictures made from its result mislead. It also has a trap: without `--sizeandorientation` it makes the book 16x9 landscape.
We saw that turn a 13 cm square book into a 16x9 one.

An agent reported that `hydrate` damages some old books. We tried 14 old books, five of them square, and found no damage that
is `hydrate`'s own:

- With the right size given, no square book lost its size or layout class.
- One Papua New Guinea book ("Poem - The Herons - SL") did get a dark grey page background, from a new
  `customBookStyles2.css`. Process-book gave that book byte-for-byte the same style files. So this is how Bloom itself converts
  that old design, and opening the book would do it too. Whether the text can still be read needs a look in Bloom's window.

`changeLayout` applies one template page to every page of every book in a collection, and ends in a message box. Its name
suggests a page size change, which it is not. **No command does what process-book does.** That is the most useful missing piece.

### A command line for bloomlibrary.org

The one you started is `blorg`, in `D:/blorg-cli` and at [BloomBooks/blorg-cli](https://github.com/BloomBooks/blorg-cli).
It was merged on 12 December 2026 and is not on npm. It finds and reads records, and `set-field` changes the settings of the
buttons on a book's page. It does not upload. Its safety is the best of all these ways: a dry run, a plan id that the write
must repeat, a page on which a person presses Approve before anything changes on production, and an undo file. The
`bloom-services` skill can also read the library's data, but only for the team.

### An MCP server

There is none for Bloom. An MCP server gives Claude named tools in place of commands to run. Its real advantage is reaching
apps that cannot run commands, such as the Chat tab of Claude Desktop. For Claude Code and the Code tab, it does nothing
that a script cannot do.

[MCP's current revision](https://modelcontextprotocol.io/specification/2026-07-28/changelog) dropped the opening handshake and
sessions, so a server is simpler to write than it was. The C# package for serving MCP over HTTP now
[needs .NET 10](https://www.nuget.org/packages/ModelContextProtocol.AspNetCore); its last .NET 8 line is
[1.4](https://www.nuget.org/packages/ModelContextProtocol.AspNetCore/1.4.2), and Bloom is on .NET 8. The
[main package](https://www.nuget.org/packages/ModelContextProtocol/2.5.0) still suits .NET 8 through .NET Standard 2.0, and
is meant for servers that Claude starts itself.

Claude Desktop reads servers from `claude_desktop_config.json` and
[also loads them in the Code tab](https://code.claude.com/docs/en/desktop). Claude Code on its own reads `~/.claude.json`,
`.mcp.json` and plugins.

### Skills and plugins

A skill is a folder with a `SKILL.md`, and it can hold scripts and reference pages. Copied to `~/.claude/skills/`, it works in
[both Claude Code and the Code tab](https://code.claude.com/docs/en/desktop). A
[plugin](https://code.claude.com/docs/en/plugins-reference) can hold skills, scripts, hooks and MCP servers. It is installed
from a marketplace, which can be a GitHub repo or [a folder on the computer](https://code.claude.com/docs/en/plugins/install).
Updates from a marketplace like ours are off until the person turns them on.

**An ordinary user probably has neither Node nor Git.** Claude Code on Windows
[needs neither](https://code.claude.com/docs/en/setup) and falls back to PowerShell. Our validator, comparison tool and
snapshot tool need Node, and the snapshot tool needs Git too.

## Where the tools should live

| Place | For | Against |
|---|---|---|
| Node scripts in the skill folder | Exist now. Claude can read them, and write more like them for each job | Node must be installed |
| `Bloom.exe` commands | Always on the computer, and match that Bloom's version. They use Bloom's own code, so they cannot disagree with it | Each change waits for a Bloom release |
| An MCP server inside Bloom | Nothing to install, and named tools that a person can allow one by one | Works only while Bloom runs. Claude still needs a way to run its own program over 400 books |

**Put each tool where its knowledge is.** What only Bloom can work out belongs in `Bloom.exe`: laying out pages, which text is
cut off, what would be published. What checks the AI's own work belongs in the skill folder: the validator, the comparison and
the snapshots. An independent check should not be made by the program that it checks, and these tools will change weekly at
first. An MCP server would only be another door to the same `Bloom.exe` code.

For Node, `SKILL.md` now has Claude ask the person and install it with `winget`. Keep that for the first users, and watch how
often it fails, for example on a computer that somebody else manages. If it fails often, ship `node.exe` with Bloom. It is
93 MB before compression, and still costs less than rewriting the tools in C#.

## The scenarios

Sizes are counted from the code that would be touched. "Nothing" means nothing in Bloom.

| Request | Way | Missing today, and its size |
|---|---|---|
| Remove the empty panes from 400 books | Files, then process-book in batches (about 10 s a book, so over an hour), or the -1 note so that each book finishes when it is next edited | Nothing for a running Bloom. To do it with Bloom closed, the `processBook` command described below |
| Word list and misspellings | Read the files | Nothing |
| A page of comprehension questions in French | Files, then process-book, then look at the page | Having process-book report overflow: about 60 lines in 3 files |
| Black and white versions of ten books | Copy the books with new ids, change the picture files, then process-book and `add-book` | Nothing for simple conversion. Redrawing as line art needs an image service |
| A big book from a phone book | Copy, change the page size and text styles, then process-book, then look at every page | The overflow report above |
| Clean up scanned pictures | One book: the person uses the AI image editor. Many pictures: Claude calls the image service and swaps the files | A way to run the editor's own steps over a whole book. That belongs in the editor's repo; not counted |
| Change Myra's voice | Files: find her sentences, send each recording to ElevenLabs, keep the file names | Nothing found, but not run. Bloom ships `ffmpeg.exe` and `lame.exe` |
| Add comprehension games | Files, from templates, then process-book. The person plays the game to judge it | A format page for games, written from the games-2027 branch and its `make-bloom-game` skill |
| Make the girl wave at the player | Files (the game's script), then play it over and over while adjusting | The same format page, and a way for Claude to play the page and see it. Not sized |

## What to invest in, in this order

**1. The skill, the format pages and the checking tools. Invest most here.** The measurements show that the difference
between a right and a wrong result was knowledge: title in the data div, delete the old frame, leave the -1 note. All of that
works with 6.5 as it is. The cost is writing and testing pages, with no change to Bloom.

**2. Two `Bloom.exe` commands. Of the changes to Bloom, these help most.** Both would work with Bloom closed, so a long job does
not take over the person's Bloom or depend on which tab shows. An open Bloom must still not have the book selected.

- **`processBook`** would run the same `BookProcessor` on a book folder with its real collection's settings, and print the new
  path and the pages where text does not fit. It needs one new file of about 150 lines, two lines in `Program.cs` and a test.
  `CreateArtifactsCommand.cs` already shows how a command opens a collection.
- **A report of what would show and be published**, as text: for each page, the languages that show, and whether publishing
  would drop it and why. Until it exists, `createArtifacts` answers most of this if the AI compares its output with the book.
  Build it second. We did not size it, because the reasons for dropping a page are spread through `PublishHelper.cs`.

The HTTP route remains right when the person has Bloom open on that collection, because only it can refresh Bloom's list and
memory. Do not extend `hydrate`, which the converters depend on.

**3. The `external/*` endpoints. Make them the one supported door into a running Bloom.** They already carry BloomBridge, so
one contract would serve both. Four small additions are worth making:

| Change | Where | About |
|---|---|---|
| Say the Bloom version, the active tab, and whether this is a Team Collection | `CommonApi.cs` or `ExternalApi.cs` | 25 lines |
| Report the pages where text does not fit, in `process-book-status` | `bloomEditing.ts`, `BookProcessor.cs`, `ExternalApi.cs` | 60 lines |
| Refuse a book folder in any Team Collection, as `hydrate` already does | `ExternalApi.cs` | 10 lines |
| For a missing endpoint under `external/`, answer 404 without a dialog | `BloomApiHandler.cs` | 5 lines |

**4. Team Collections, later.** Letting `external/*` work on books that are checked out to this person means about 60 lines in
`ExternalApi.cs`, plus care over renamed books. Until then, tell the person to check out the book and work in Bloom.

**Keep as they are.** `upload` and `login` do their job. `blorg` should stay a tool for the team until users ask for bulk
changes to their own library pages; its dry run and Approve page are worth copying.

**Do not build an MCP server yet.** Build one if we decide to reach people whose AI app cannot run commands. It should then be
a thin layer over the `external/*` endpoints and the new commands, so nothing above is wasted. A `Bloom.exe mcp` command that
Claude starts itself would avoid both the .NET 10 problem and the missing Node.

**Developers only.** The CDP port is right for our tests and for agents working on Bloom. Do not teach it to users' AIs or
build on it. The hundreds of other API endpoints serve Bloom's own front end, so we should stay free to change them.

**Retire or rename.** Consider retiring `changeLayout`, if nobody still uses it. We did not find out who does.

## What a first version needs from Bloom

**It needs Bloom 6.5 or later, and no code change.** The installed release today is 6.4. There, no program can have Bloom
finish a layout change, "Update Book" does not lay pages out, and there is no AI image editor. So on 6.4 the skill should offer
only reading and changes to text, checked with `createArtifacts` on a copy. Of the additions to Bloom, `processBook` and the
overflow report would help most.

## What we did not verify

- We did not run an installed Bloom, because that would have used John's settings. What is in 6.4.5 and 6.5.106 comes from
  searching their program files and reading the release branches. The `createArtifacts` finding on 6.4.5 is another agent's
  (`D:/connect-my-ai-poc/trials/french/TRIAL-REPORT.md`); we ran the command only in our own build. We tried `hydrate` on old
  books only in our own build too, so 6.4.5 may treat square books differently.
- The timings come from one book, one fast computer and a developer build of master.
- Our Bloom ran with `--automation`, which adds only window placement, port numbers in the title and permission to run beside
  another Bloom. We did not use `--e2e`, which adds the `e2e/*` endpoints and other test behavior; no result here depends
  on it.
- We did not try a Team Collection, a sign-in, an upload, an image service or a voice service.
- We did not build an MCP server or install the plugin on a computer without developer tools.
- Line counts for new code are estimates from the files named.

The scripts, the before and after books and the timings are in `D:/connect-my-ai-poc/ways/`. `HOW-TO-START-BLOOM.md` there
says how to start Bloom the same way.
