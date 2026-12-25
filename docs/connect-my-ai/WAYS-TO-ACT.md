# How should an AI act on the Bloom world?

This answers a question behind [PLAN.md](PLAN.md): of all the ways an AI can act on Bloom books, which should it use for a given job, and
which should the team invest in? The measurements were made on 24 December 2026 from the code on master, from the installed Blooms on
John's computer, and from changes made three ways to a real book and timed. The rule, the places for the tools and the order of investment
are decisions that John and the lead session made afterward. Each section says which of the two it holds.

## The rule

This section is a decision.

**Change the book's files, and let Bloom work out everything that Bloom normally works out.** Nearly all changes are made by changing the
files directly.

For a new request, ask these questions in order and stop at the first yes.

1. **Does it only read?** Read the files. Bloom need not be running.
2. **Does Bloom already have one ability that does the whole job?** Use it. Uploading a book is an example.
3. **Can the result be written in the book's files?** Change the files with a program, in this way:
   - Write what an author would decide: the words, which picture, the page size, which panes there are.
   - Change a title or a credit in the data div (`#bloomDataDiv`). Bloom makes the cover and title page again from it.
   - Delete the stored pixel sizes that your change made wrong. Do not calculate new ones.
   - Have Bloom finish the book with `tools/bloom/bloom.mjs finish`, or leave the book the note that is described below.
4. **Does it exist only in a window?** Recording, judging a picture and some game set-up are examples. The person does that
   step, and Claude tells them where to click. Driving the window by program is for the team's tests and development.

**When Bloom's own code must do a step, a script chooses the way in.** If a running Bloom has that collection open, the script uses the local
API, so that what Bloom holds in memory stays right and the person sees the book update. Otherwise it uses a `Bloom.exe` command, which
opens no window. `bloom.mjs finish` already works this way for finishing a book.

Two things hold for every way. Bloom must not have the book open for editing while its files change. And nothing leaves the computer
(an upload, a Team Collection check-in) until the person has looked.

## What we measured

The book was "The Moon and the Cap", which ships with Bloom: 18 pages, A5 portrait. Each change was made in Bloom's
window over the CDP port, then in the HTML followed by `external/process-book`, then in the HTML alone. The resulting files
were compared. This was the code on master, before this branch changed Bloom. Where the branch has changed something since, the text
says so.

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
| Longer text: marking the page as overflowing | **Not marked, and not reported** (this branch now reports it) | Not tried |
| The thumbnail in the collection list | Not remade. `external/update-book` remade it, in 0.25 s | Remade when the book was added |

Three of these need explaining.

**The picture frame repairs itself if you delete the old frame.** Bloom keeps a picture's frame until the space around it
changes size, so a new picture of another shape stays in the old frame. We replaced the whole frame with a plain
`<img src="new-picture.jpg">` directly inside the `bloom-canvas` div. Process-book then produced exactly the numbers that
the window had produced (108.072 px from the left, 252.513 px wide). Deleting only the frame's size, or only
`data-imgsizebasedon`, did not work.

**On master, process-book does not say when text no longer fits.** The window marks the box `overflow` and the page `pageOverflows`.
Process-book measures the page in the same way but leaves those marks out on purpose, and on master its reply holds only a page count. On
this branch, the reply and the new `processBook` command list the pages where text does not fit, with the language and the first words. An
AI that adds a page of questions or makes a big book should still look at pictures of the pages, because text can fit and look bad.

**A book can carry a note that asks Bloom to finish it.** Bloom already has one:
`<meta name="pageLayoutUpdateLevel" content="-1">`. With it, Bloom laid out the whole book as soon as the book was opened in
the Edit tab, and the numbers matched the window's. So an AI can work with Bloom closed. This is in the code of 6.5 and
master; we tried it on master. In a book marked with 1, a file-only page size change stays wrong on every page nobody opens.

### What happens when Bloom has the book open

We changed a page's text on disk while the book was selected in Bloom. The person then edited the title in the Edit tab.
**Bloom saved its own older copy over the change, and said nothing.** Calling `external/update-book` after the change
prevented this: the same steps then kept both changes. `bloom.mjs refresh`, built on this branch, makes that call. In developer and alpha builds Bloom sometimes notices the difference
as the person leaves the Edit tab, and shows a problem report. Beta and release builds skip that check.

## The ways as they are today

"Installed release" below means Bloom 6.4.5, which is on John's computer, together with the code on the `Version6.4` branch.
Beta is 6.5.106. The table describes Bloom without the changes on this branch.

| Way | In an installed release? | Needs Bloom running? | Team Collections | How stable? |
|---|---|---|---|---|
| CDP port (Bloom's window) | Yes, always on | Yes | Bloom applies its own rules | Changes with every UI change |
| HTTP API, `external/*` | **6.5 and later** for books. 6.4 has only `login` and `bringToFront` | Yes, on the Collection tab for most | Refuses to change books | Kept steady for BloomBridge |
| HTTP API, everything else | Yes, always on | Yes | Varies | None promised; the front end and C# change together |
| Book files | Any version | No, and better closed | **Nothing stops you** | High; new Blooms open old books |
| `Bloom.exe` commands | Yes, but uploading one book needs 6.6 | No | `hydrate` and `changeLayout` refuse | Used by the harvester, so steady |
| `blorg` for bloomlibrary.org | Not part of Bloom, and not on npm yet | No | Does not apply | Says itself that it is not stable |
| MCP server | Does not exist | It depends on how it is built | It depends on how it is built | |
| Skill (pages and Node scripts) | No. It ships inside Bloom from this branch on | No | Its scripts refuse or warn | Matches the Bloom that it ships in |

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
the open collection and all the ports. On master it does not give Bloom's version, the active tab, or whether the collection is a Team
Collection. On this branch it gives all three, and also the selected book and the list of `external/` endpoints.

`external/process-book` finishes a book anywhere on disk, using the open collection's settings, and may rename the folder.
`external/update-book`, `add-book` and `select-book` keep Bloom's list and memory in step with the disk.
`external/collection-languages` gives the languages. The `aiImageEditor/*` endpoints serve one editor window that a person
has opened on a page, so they are not a way to work through a book. [IMAGE-API.md](IMAGE-API.md) describes the way that this
branch adds.

**In every Bloom that is released today, calling an endpoint that does not exist is not harmless.** Developer, alpha and beta builds show a
"Cannot Find API Endpoint" dialog, which blocked every later call in our runs. A release build shows a message that does not block. This
also happens when a real endpoint is called while Bloom is still opening the collection. So an AI cannot find out what such a Bloom offers by
trying. On this branch, a missing endpoint under `external/` answers 404 and shows the person nothing.

Requests must be addressed to `localhost`. Otherwise the API accepts any program or web page, with no password. That matters more as we put
more abilities behind the API. A key carried in the words that the person pastes into their AI is one answer. It is not built.

### Changing the files

This is the fastest way by far and the only one that suits 400 books. Everything rests on knowing the format, which
`connect-my-ai/format/` now describes, and on checking afterward with the validator and the comparison tool.

Nothing protects a Team Collection here. If a book that is not checked out is changed on disk, Bloom's sync can move that
version to Lost and Found and put the team's version back (`TeamCollection.cs`; read, not tried). On master, the check in process-book
looks only at the collection that Bloom has open, so a book folder in some other Team Collection is processed without a
complaint. On this branch, process-book and the `processBook` command refuse a book folder in any Team Collection.

### `Bloom.exe` commands

On master the commands are `hydrate`, `upload`, `login`, `download`, `getfonts`, `changeLayout`, `createArtifacts`, `sendFontAnalytics`
and `spreadsheetExport`. They need no running Bloom, and all but `login` and the single-book upload are in the installed
release. **On 6.4 they are the only way for a program to have Bloom work on a book.** Uploading a single book this way needs a Bloom
subscription.

**`processBook` is new on this branch.** It does with no window what `external/process-book` does in a running Bloom: it brings each book up to
date with its own collection's settings, lays out every page, and reports the new folder and the pages where text does not fit. It refuses a
Team Collection. It also refuses a collection that a running Bloom has open, because that Bloom could save its older copy over the result.

**An unknown command starts Bloom's window.** In one trial an agent ran `BloomBeta.exe help` to see the list, and Bloom started as a normal
program. The way to ask is `--help`.

**`createArtifacts` is the best check there is today of what Bloom will do with a book.** It publishes a copy of the book to a
folder, using the real collection's settings, so an AI can see which pages and languages survive. It took 11 seconds on our
book. In one trial of the French questions, an agent used it on 6.4.5 and found that Bloom would drop the new page, because
the book's `publish-settings.json` excluded French. Nothing else it did had shown that. Pass `--noAnalytics --testing`, and
give it a copy, because it updates the book first. It does not finish the layout: a book that carried the -1 note still
carried it afterward, with the old pixel positions. `bloom.mjs check`, built on this branch, makes the copy, runs the command and reports the
pages and languages that a reader would get.

**`hydrate` is for converters.** It changed our book's page size in 1.6 seconds and left the -1 note. However, it is told only
the languages, the page size and the front/back matter pack, so it knows nothing of the collection's styles or branding, and
pictures made from its result mislead. On a scratch copy it is still informative: in the big book trial the
sponsors' logos disappeared, and the same would probably happen in Bloom, because that collection has no branding. It also has a trap: without `--sizeandorientation` it makes the book 16x9 landscape.
We saw that turn a 13 cm square book into a 16x9 one.

An agent reported that `hydrate` damages some old books. We tried 14 old books, five of them square, and found no damage that
is `hydrate`'s own:

- With the right size given, no square book lost its size or layout class.
- One Papua New Guinea book ("Poem - The Herons - SL") did get a dark grey page background, from a new
  `customBookStyles2.css`. Process-book gave that book byte-for-byte the same style files. So this is how Bloom itself converts
  that old design, and opening the book would do it too. Whether the text can still be read needs a look in Bloom's window.

`changeLayout` applies one template page to every page of every book in a collection, and ends in a message box. Its name
suggests a page size change, which it is not.

### A command line for bloomlibrary.org

The one that exists is [`blorg`](https://github.com/BloomBooks/blorg-cli). It belongs to bloomlibrary.org, a separate world from the books
on the computer. It was merged on 12 December 2026 and is not on npm. It finds and reads records, and `set-field` changes the settings of the
buttons on a book's page. It does not upload. Its safety is the best of all these ways: a dry run, a plan id that the write
must repeat, a page on which a person presses Approve before anything changes on production, and an undo file. The
`bloom-services` skill can also read the library's data, but only for the team.

### An MCP server

There is none for Bloom. An MCP server gives Claude named tools in place of commands to run. Its real advantage is reaching
apps that cannot run commands, such as the Chat tab of Claude Desktop. For Claude Code and the Code tab, it does nothing
that a script cannot do. It would add no ability, because it would be a second way to reach the same commands.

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
Updates from a marketplace like ours are off until the person turns them on, so a plugin could fall behind the person's Bloom.

**The skill ships inside Bloom (decided, and built on this branch).** That way it always matches the version of Bloom. The AI Helper tab gives
it to the AI that runs there. "Copy prompt" in that tab's settings gives the person words to paste into another AI app, which name the path of
the guide, the open collection and the path of Node.

**An ordinary user probably has neither Node nor Git.** Claude Code on Windows
[needs neither](https://code.claude.com/docs/en/setup) and falls back to PowerShell. All the scripts in the package need Node, and the
snapshot tool needs Git too. Both ship with Bloom.

## Where the tools should live

This section is a decision, except where it says "measured" or "counted".

**Put each ability where its code must be.** There are three kinds.

| Kind of ability | Examples | Where it lives | How the AI reaches it |
| --- | --- | --- | --- |
| Needs Bloom's own code | Finishing the layout, what Bloom would show and publish, uploading | Written once, in Bloom | A `Bloom.exe` command with no window, and a local API endpoint. A small script chooses |
| Does not need Bloom's code | The validator, the comparison, the survey, page pictures | Node scripts in the package | The AI runs the script |
| Only a running Bloom can do it | Reloading a book that Bloom holds, saying which book is open | Bloom's local API | The API only |

**An ability that needs Bloom's own code gets both the command and the endpoint, because each serves somebody.** With the command, a
job runs without the whole UI, does not take over the person's Bloom and does not depend on which tab shows. With the endpoint, a person who
keeps Bloom open sees the books update, and Bloom's memory stays right. The work itself is written once: for finishing a book,
the command and the endpoint both call `BookProcessor`.

**The checks stay in Node, because rewriting them in C# would buy nothing that a user can see.** The validator and the comparison are about
4,350 lines, and all the scripts of the proof of concept are about 10,300 lines, without tests and the included HTML parser (counted at
a7be89ccb7). They need no Bloom, so validating a book is already fully scripted.

**Node ships with Bloom.** Claude writes its own programs best in Node, and it writes one for nearly every job. A future Bloom built on Electron
contains Node and can run a script with its own binary, through the `ELECTRON_RUN_AS_NODE` switch, unless the build disables it.
We considered running scripts in WebView2 and set it aside: a page cannot touch files, so Bloom would need a custom runner that Claude has
never seen. Measured: `node.exe` 24.20.0 is 93.4 MB, and compressed by itself it is 34.7 MB with gzip and 23.6 MB with xz. What it adds to
the installer is not verified.

## The scenarios

**These requests are examples that we use as tests. They are not a list of things to build.** The table says which way fits each and what is
missing from Bloom or the package. "Nothing" means that no code is missing. "Finish" means `bloom.mjs finish`, which needs Bloom 6.5 or
later when Bloom is open, and the `processBook` command of this branch when it is closed.

| Request | Way | Missing today |
|---|---|---|
| Remove the empty panes from 400 books | Files, then finish in batches (about 10 s a book, so over an hour), or the -1 note so that each book finishes when it is next edited | Nothing |
| Word list and misspellings | Read the files | Nothing |
| A page of comprehension questions in French | Files, then finish, then `bloom.mjs check` to see that Bloom publishes the page, then look at it | Nothing |
| Black and white versions of ten books | Copy the books with new ids, change the picture files, then finish | Nothing. `bloom.mjs make-pictures` redraws them as ink drawings, and the person pays for that |
| A big book from a phone book | Copy, change the page size and text styles, then finish, then look at every page | Nothing |
| Clean up scanned pictures | `bloom.mjs make-pictures` with the tool `improve_quality`, then `use-pictures` | Nothing found, but not run |
| Change Myra's voice | Files: find her sentences, send each recording to ElevenLabs, keep the file names | Nothing found, but not run. Bloom ships `ffmpeg.exe` and `lame.exe` |
| Add comprehension games | Files, from templates, then finish. The person plays the game to judge it | Nothing found, but not run. `format/games.md` says how, and `tools/pages/add-page.mjs` adds the page |
| Make the girl wave at the player | Files (the game's script), then play it over and over while adjusting | A format page for scripted games, from the games-2027 branch and its `make-bloom-game` skill, and a way for Claude to play the page and see it. Not sized |

## What to invest in, in this order

What to build and what to leave is a decision, which rests on the measurements above and on five trials. The numbered order is proposed.

**1. The generic core: the skill, the format pages and the checking tools.** The measurements show that the difference between a right and a wrong
result was knowledge: title in the data div, delete the old frame, leave the -1 note. A general fact about Bloom that we find while doing one
job goes in the core. A skill for one scenario comes later, and only for a request that real users make often, where it saves real time or
prevents a mistake that we have seen.

**2. Letting the AI ask Bloom.** No wrong change to a book was found in the trials, and the weak point was knowing what Bloom would do. In the
[scored trial](PLAN.md#what-the-trials-showed), 216 panes were removed and none wrongly, but the agent guessed which theme Bloom would give
three old books, and guessed wrong. Each of these abilities gets a command and an endpoint, and the package's script chooses:

| Ability | Command | Endpoint of a running Bloom | State |
| --- | --- | --- | --- |
| Finish the layout, and say where text does not fit | `processBook` | `external/process-book` | Both built on this branch, and `bloom.mjs finish` chooses |
| Say what would be published: the languages on each page, whether publishing would drop the page and why | `checkBook` | `external/check-book` | Both built on this branch, and `bloom.mjs check` chooses. It does not say which theme the book will get |
| Redraw or clean pictures with the AI Image Editor | `aiImages` | `external/ai-images` | Both built on this branch: [IMAGE-API.md](IMAGE-API.md) |
| Upload | `upload`, with `login` | None under `external/` | The command exists. The endpoint is not sized |

Do not extend `hydrate` for any of these, because the converters depend on it.

**3. What only a running Bloom can do.** `external/update-book`, `add-book` and `select-book` exist, and `common/instanceInfo` now says what is
open. The `external/` endpoints also serve BloomBridge, so they are the one supported way into a running Bloom. On this branch, process-book
runs from any tab, except on a book that is open in the Edit or Publish tab, and `external/lock-book` keeps the person and Bloom from changing
a book while an AI works on it.

**4. Bringing it to the user.** The package, Node and a small Git inside Bloom. The installer build includes them, but no installer
has been made yet. A first release cannot do without it; it comes fourth here because it adds no ability.

**5. Team Collections, later.** Letting `external/*` work on books that are checked out to this person means about 60 lines in
`ExternalApi.cs`, plus care over renamed books. The command would need the same. Until then, tell the person to check out the book and work in
Bloom.

**`blorg`, when the person's AI should act on bloomlibrary.org.** It then gets the same treatment as Bloom: commands, plus a section of the
skill. Its dry run and Approve page are worth copying.

**Do not build an MCP server yet.** Build one if we decide to reach people whose AI app cannot run commands. It should then be
a thin layer over the same commands and endpoints, so nothing above is wasted. A server that Claude starts itself, in Node or as a
`Bloom.exe mcp` command, would avoid the .NET 10 problem.

**For the team only.** The CDP port is right for our tests and for agents working on Bloom. Do not teach it to users' AIs or
build on it. The hundreds of other API endpoints serve Bloom's own front end, so we should stay free to change them.

**Retire or rename.** Consider retiring `changeLayout`, if nobody still uses it. We did not find out who does.

### What the first changes to Bloom cost

This was counted at commit a7be89ccb7. The branch has grown much since.

Before the work, we estimated about 150 lines for `processBook` and about 100 for four additions to the API. Built, they were 785 added
lines in 11 files, with 191 lines of tests. `ProcessBookCommand.cs` alone was 391. Much of the difference was in reporting:
which page failed, and output that a program can read. The next estimates may be as low.

## What a first version needs from Bloom

**The first version ships inside Bloom 6.7 (decided), so it can count on everything that this branch adds to Bloom.** The version of Bloom matters
only to somebody who tries the package by hand with an older one. The installed release today is 6.4. There, no program can have Bloom finish
a layout change, "Update Book" does not lay pages out, and there is no AI image editor. So on 6.4 the package can offer only reading and
changes to text, checked with `createArtifacts` on a copy. Bloom 6.5 can finish a book while it is open, and cannot say where text does not
fit.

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
- We did not build an MCP server or a plugin, or try the package on a computer without developer tools.
- The line count for Team Collections is an estimate from the file named. The counts of what is built come from commit a7be89ccb7.
- `processBook` and the new `external/` behavior are in no released Bloom, and have no e2e test.
- We have not built an installer with Node in it, or run the package's scripts on Mac or Linux.

The scripts, the before and after books and the timings are in `D:/connect-my-ai-poc/ways/`. `HOW-TO-START-BLOOM.md` there
says how to start Bloom the same way.
