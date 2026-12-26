# Connect my AI (BL-17639): the plan

This is the current plan, as John Hatton and the lead session settled it in conversation on 24 December 2026, after a proof of
concept and five trials. Statements here are marked **built** (on this branch), **decided** (agreed, perhaps not built), **proposed**
or **not verified**. [WAYS-TO-ACT.md](WAYS-TO-ACT.md) has the measurements behind the architecture.

## What we are finding out

In a year, many people will work with an AI partner beside their desktop apps. The Bloom team has spent a year teaching Claude to
drive Bloom for development. This effort asks how to give that knowledge to an advanced Bloom user, so that the user's own AI can get
real work done on the user's own books.

The first users (decided) are people who have an account with an AI that can run commands on their computer. Bloom's Assistant talks with
Claude Code, ChatGPT/Codex or Gemini. Another AI app that can run commands gets words to paste. The trials so far were all with Claude. These users have an installed Bloom, and they have no build, no knowledge of
Git and no command-line habits.

## The architecture

### A generic core, and a scenario skill only where it earns its place

**Decided.** The package, `connect-my-ai/` at the root of the repo, holds generic knowledge: the book format, what Bloom does to a
book and when, the tools that an AI has, and how to work safely. A general fact about Bloom that we find while doing one job goes into
this core, where every other job can use it.

**Decided.** A skill for one scenario is added only for a request that real users make often, and only where the skill saves real time
or prevents a mistake that we have seen. The AI can do such a job without the skill, because the core is enough. The skill makes it more
efficient.

### Three kinds of ability, by where the code must live

**Decided.** Each thing that the person's AI can do belongs to one of three kinds, and the kind says where we write it.

| Kind of ability | Examples | Where it lives | How the AI reaches it |
| --- | --- | --- | --- |
| Needs Bloom's own code | Finishing the layout of a changed book; saying what Bloom would publish; uploading | Written once, in Bloom | A `Bloom.exe` command with no window and, where a running Bloom has to know of it, an endpoint of that Bloom's local API. A small script chooses between them |
| Does not need Bloom's code | The validator, the before-and-after comparison, the survey, pictures of pages | Node scripts in the package | The AI runs the script |
| Only a running Bloom can do it | Reading again a book that Bloom holds in memory; saying which collection, tab and book are open | Bloom's local API | The API only |

**Why finishing a book and changing its pictures have both a command and an endpoint.** John wants fully scripted use of Bloom to stay possible without
running the whole UI, for example to upload a book or to validate one. He also wants a person who keeps Bloom open to see the books
update. Therefore the script uses the API when a Bloom has that collection open, so that what Bloom holds in memory stays right, and it
uses the command otherwise.

Nearly all changes are made by a program that the AI writes, which changes the book's files directly. Bloom's part comes afterward.

```mermaid
flowchart TB
    person["The person"]
    claude["The person's Claude"]
    person -->|"asks for a job"| claude

    subgraph package["The package, shipped inside Bloom with node.exe"]
        knowledge["Pages about Bloom<br/>SKILL.md, core, format, skills"]
        checks["Does not need Bloom's code<br/>validator, comparison, survey, page pictures"]
        chooser["The script that chooses<br/>tools/bloom/bloom.mjs"]
    end

    claude -->|"reads"| knowledge
    claude -->|"runs"| checks
    claude -->|"runs"| chooser
    claude -->|"changes with its own programs"| files[("The book's files")]
    checks -->|"read"| files

    subgraph bloom["Bloom"]
        command["Bloom.exe command<br/>no window"]
        api["Local API<br/>of a running Bloom"]
        own["Needs Bloom's own code<br/>finish layout, what would be published, redraw pictures, upload"]
        live["Only a running Bloom can do it<br/>reload a book, say what is open"]
        command --> own
        api --> own
        api --> live
    end

    chooser -->|"no Bloom has the collection open"| command
    chooser -->|"a Bloom has the collection open"| api
    own -->|"reads and saves"| files
```

The diagram shows the decided design. Of the abilities that need Bloom's own code, these have both a command and an endpoint (built):
finishing the layout and running the AI Image Editor. Two have only a command: uploading, and saying what a reader would get, which
publishes a temporary copy with `createArtifacts`.

### Node ships with Bloom

**Decided.** Bloom will bring `node.exe` with it, because a user's computer will not have Node and the person should not have to
install it. The reasons are:

- The tools of this proof of concept, as committed in a7be89ccb7, are about 10,300 lines of Node, without their tests and the HTML parser that they include. The
  validator and the comparison are about 4,350 of those lines. Rewriting them in C# would buy nothing that a user can see.
- Claude writes a new program for nearly every job, and it writes such programs best in Node.
- A future Bloom built on Electron contains Node. It can run a Node script with its own binary, through the `ELECTRON_RUN_AS_NODE`
  switch, unless the build disables that switch.

.NET is the right home only for what needs Bloom's own code. We considered running the scripts in WebView2 and set it aside: a web page
cannot touch files, so Bloom would need a custom runner, which Claude has never seen.

**Git, decided and built.** Bloom brings its own small Git, since most users have none. `build/get-ai-helper-programs.mjs` takes `git.exe`
and the four libraries that it loads from the official MinGit, 7.7 MB of its 120 (3.8 MB zipped). That is enough for `snapshot.mjs`, whose
commands all work on local files. **Measured:** all its tests pass with only this Git, and the copies of a 414 MB collection take as long
as with a full Git, about 1.2 seconds after the first.

**An update of Bloom while that Node or Git is running (tried).** Bloom's updater stops every program that runs from Bloom's folder, and then replaces
the folder. So an AI that works in its own window loses the command that it was running, and can run it again. The snapshots are
in another place, and work after the update.

**Measured:** `node.exe` 24.20.0 for Windows is 93.4 MB. An unsigned installer of
this branch, built on 25 December 2026, is 152.5 MB. That of the alpha 6.6.1944 is 113.1 MB. In the package, Node takes 36.0 MB of the
difference, Git 4.0 and the guide 0.4. The delta package from one build of
this branch to the next, with the same Node, is 2.1 MB.

### How it reaches the person's Claude

**Decided, partly built.** The package ships inside Bloom, so that the pages and tools always match that version of Bloom. The Assistant
tab, at the right edge of Bloom's window, gives the guide to the AI that runs in it. For a person who uses another AI app, "Copy prompt" in that tab's settings copies words to
paste into the app. Both say where the guide (`SKILL.md`), the open collection and Node are. The tab and "Copy prompt" are built, and
the installer includes the package, Node and Git. **Tried:** a Bloom unpacked from that installer uses its own Node and Git, on a PATH that has
neither.

**Decided.** This version has no one-time code and no choice of permissions, because Claude works on files and Bloom is not guarding a
connection. Bloom cannot know that the person pasted the words, so it shows no "connected" indicator.

### Safety

**Decided and built.** Before Claude changes anything, and after each stage, it takes a Git snapshot that is kept outside the
collection. This is an instruction in the package plus a script, `tools/snapshot/snapshot.mjs`. Claude also tries a change on two or
three books and shows them before doing the rest, and it leaves uploads and Team Collection check-ins until the person has looked. In the AI
Helper tab, an Undo button beside the AI's report puts back what the AI recorded as its own, with the same script. An undo for other changes in Bloom is
outside this effort.

**Decided and built.** The AI locks a book in Bloom before it changes the files (`external/lock-book`). Until the AI has Bloom read the
book again, neither the person nor Bloom can change it, and the person can take it back.

**Decided: no Undo for work that two AIs do at once.** `snapshot.mjs` keeps the state of the whole collection. When an AI in a
terminal saves one while the Assistant's AI is in the middle of a book, that half of the work is recorded as the other AI's, or as the
person's, and the Assistant offers no Undo for it. Neither does it when another AI had a book locked while its own AI worked, because
an Undo could then put back that AI's work too. Nothing is lost: the earlier snapshot can still be put back by its number. We built a
way for each AI's snapshots to leave out the books that another AI has locked, and took it out again, because we know of nobody who works this way and
it cost several hundred lines. Two snapshot commands on one collection do wait for each other, and an AI in a terminal must
name the chat whose work it wants to undo.

**A known risk, not addressed.** Any program or web page on the computer can call Bloom's local API. As more abilities go behind that API,
this matters more. One answer is a key that travels in the words that the person pastes. It is not built, and it is an open question
below.

### The other ways of acting

- **CDP** (driving Bloom's window through its WebView2) stays a tool for the team's own tests and development (decided).
- **An MCP server** adds no ability. It would be a second way to reach the same commands, worth building only to reach AI apps that
  cannot run commands (decided; none exists).
- **[`blorg`](https://github.com/BloomBooks/blorg-cli)**, the command line for bloomlibrary.org, belongs to a separate world from the
  books on the computer. When the person's AI should act there, it gets the same treatment: commands, plus a section of the skill
  (decided; not started).

## What is built on this branch

**In the package, `connect-my-ai/`:**

- `SKILL.md`, the page that Claude reads first; `core/`, the generic pages (what Bloom does to a book and when, working safely, the
  tools, looking at pages); and `format/`, what a Bloom book is on disk, which started from BloomBridge's format pages.
- `skills/`, four scenario skills that Claude opens only when the request matches: removing empty panes, finding misspellings, black
  and white versions, and big books. That users ask for these often is an assumption that the first users should confirm.
- `features/`, an index of what Bloom can do and where it is in the window, which Claude searches with `tools/features/find-feature.mjs`.
- Tools for checking and safety: the validator, the comparison, the snapshots.
- Tools for looking: the survey of a collection, text and word lists, pictures of pages, a check that text fits and a check of picture
  credits.
- `tools/copy-book`, which makes a new book from an existing one.
- `tools/bloom/bloom.mjs`, the script that chooses between a running Bloom and the command. `find` says which Blooms are here, and which are too
  old. `finish` lays out changed books. `lock` and `refresh` keep a running Bloom off a book and make it read the book again.
  `check` has Bloom publish a temporary copy, and reports the pages and languages that a reader would get. It does not say why a page is
  left out: the guide lists the reasons. The four commands for pictures
  run the AI Image Editor without its window: [IMAGE-API.md](IMAGE-API.md).

**In Bloom:**

- The Assistant tab, a chat with the Claude Code, ChatGPT/Codex or Gemini (Google's Antigravity CLI) that is on the computer. Its settings,
  behind the gear, list them with each account, install a missing one, and have the person sign in. They also have "Copy prompt" for people
  who use another AI app. It needs a Pro subscription and does not work in a Team Collection.
- **The person pays for what the AI reads, so nothing goes to a model until they ask for something.** The tab is closed each time that Bloom
  starts. Opening it starts the AI's program, which says at no cost who is signed in and which models there are, and Bloom itself shows a
  short greeting. Bloom's words for the AI, which name the guide, go in the same message as the person's first request.
- **The person can go back to earlier chats.** Before, a chat was gone when Bloom restarted, when another collection was opened, and at "New
  chat". Now an arrow in the header opens a list of all chats about the open collection. The AI names each chat in a line for Bloom in its
  first words, so the name costs no request of its own. After a restart the tab shows the latest chat, and what the person had typed and not
  sent. To show a chat sends nothing to a model. When the person asks for something in it, the AI program that had the chat goes on with its
  own record of the conversation. If that is gone (Claude Code deletes its own after 30 days), or the AI is not on the computer anymore, an
  AI gets the text of the chat with the request. Each chat is a folder in `%TEMP%\SIL\Bloom\AssistantChats`, and Bloom never deletes one. It
  cannot be a folder in `%TEMP%` whose name begins with "bloom", because Bloom deletes those when it quits.
- The settings also show how much space the snapshots use, of the open collection, of deleted ones and of all, and can delete them. The snapshots are in
  `%LOCALAPPDATA%\SIL\Bloom\snapshots`.
- **It is an experimental feature, and off until the person ticks Assistant in Settings > Experimental.** While it is off, the tab does not
  show, and Bloom starts no AI, looks for none, sends no waiting chats and no analytics about it. `external/connect-my-ai` then answers
  how to turn it on. `external/lock-book` and the other `external/` endpoints work all the same, since they do nothing until a program calls them.
- OpenRouter in the same list, for people who have no subscription to an AI and want to pay by use. They enter a key, or Bloom uses the one
  that the AI Image Editor has. OpenRouter has no program of its own, so Bloom runs OpenAI's Codex with OpenRouter as its provider, which
  both document. Claude Code would work only with Claude's models: Anthropic does not support others, and its judgment of which steps are
  safe needs one. Codex gets a folder of Bloom's own (`CODEX_HOME`), so a person's own sign-in and settings for Codex stay as they are, and
  both can work at the same time.
- Who can get at the person's key for OpenRouter. Bloom keeps it encrypted for the Windows user, and gives it to Codex in its environment, never
  on a command line. With a stand-in for OpenRouter and a made-up key, we had the real Codex (0.177.4, on Windows 11 build 26300) run
  commands that looked for it. They found it neither in their environment, nor in Codex's folder, nor in the memory of Codex. Bloom's local
  server gives keys only to Bloom's own pages (`PagePass.cs`). Such a command cannot use that server to answer an AI's request for
  permission either, nor to write, copy or open files. Bloom's other local
  endpoints answer any program on the computer, as they do on master. The encrypted file could be decrypted by any program of the person, so Codex
  is told not to let commands read it. **What remains:** an AI that sets out to find
  the key can still do so in three cases. The computer has no newer sandbox of Windows, so Codex cannot hide a file. The person uses
  Claude Code or Gemini, whose commands Bloom does not keep from reading files. Or the person lets Codex run a command outside its
  sandbox. We accept that, and advise people to make a key just for Bloom, with a spending limit of its own, so that a stolen key can cost
  no more than that.
- Analytics about the Assistant: that it was opened, each request with what the person typed and how it ended, the happy or sad button, and
  each undo. What the AI said and what is in the book stay out.
- "Send Assistant chats to the Bloom developers", also behind the gear, is off until the person turns it on. It sends each whole chat when the
  person leaves it or closes the collection. A chat that goes on later is sent again, in place of the earlier copy. The server for it is not live yet, so until then the chats wait on the computer.
- `Bloom.exe processBook`, new on this branch, does with no window what `external/process-book` does in a running Bloom.
- `Bloom.exe aiImages` and `external/ai-images`, also new, run the AI Image Editor's tools on a book.
- `external/process-book` now works from any tab, except on a book that is open in the Edit or Publish tab. On master it needs the
  Collection tab.
- Neither `processBook` nor `external/process-book` says whether the text fits. The package's `check-fit.mjs` measures that.
- `common/instanceInfo` now also gives Bloom's `external/` endpoints, where the person is (`path`, such as `edit` or `publish/epub`), the selected book, and whether the
  collection is a Team Collection.
- A call to an `external/` endpoint that does not exist now gets a 404 reply and shows the person nothing. On master, developer, alpha
  and beta builds show a dialog.
- `external/process-book` now refuses a book folder in any Team Collection. On master it looks only at the collection that is open.

**Decided but not built:** an endpoint for uploading.

## What the trials showed

In each trial, an agent that had only the package played the user's Claude. It got a request in a user's words and worked on copies of real
books. The package has been improved since, so these results describe the package as it was during the trials.

| Request | Result | What stayed open |
| --- | --- | --- |
| Remove the empty boxes from 63 books | 216 panes removed from 11 books. Scored independently against an answer key: none removed wrongly, all structurally correct | One wrong fact told to the person, so 40 strips in 3 books stayed that could have gone |
| A Soninke word list with possible misspellings | A spreadsheet of 1,086 words and 23 words to look at; no book changed | Nobody who knows Soninke has judged the 23 |
| French comprehension questions in two books | Both pages added, with a style for their text, and nothing else changed | One book's page is left out of the published book until the person chooses French for publishing |
| A big book from a phone book | A new A4 book, with text, pictures and recordings intact | Bloom has still to lay it out, and Bloom's update will probably remove the sponsors' logos |
| Black and white versions of four books | Four new books, with the originals unchanged | Nobody has opened them in Bloom or printed them |

Only the first trial was scored by somebody else. The other four results come from the trial agents' own reports and checks.

**No wrong edit to a book was found in any trial, and the weak point was knowing what Bloom would do next.** The one wrong fact in the scored
trial was a guess about which theme Bloom gives three old books. By contrast, two agents had an installed Bloom process a copy, and learned
what no other check had shown. One learned that Bloom would leave the French page out of the published book. The other saw the sponsors'
logos disappear from the big book, though through `hydrate`, which does not read the collection's branding, so that needs a look with
`processBook`. **This is the reason to invest in letting the AI ask Bloom.**

Two faults in the trials had nothing to do with Bloom. The package's commands for black and white pictures gave poor results, so that agent
worked out its own. In the empty boxes job, a "before and after" picture was cropped through a line of text and worried the person, until
the agent measured the page and made the picture again.

## Example requests

These came to John's mind as examples. **We use them as tests. They are not a list of things to build.**

- "I have all these empty divs in my 400 books, remove them." Bloom once needed an empty origami pane to make space between a picture and
  its text. Newer themes make that space. A person spent most of a year removing such panes by hand. *(Tried)*
- "Go through all my books and create a word list and look for possible misspellings." *(Tried)*
- "Read through this book and add a page with comprehension questions written in French", though the book is in a local language. *(Tried)*
- "Take these ten nice, colorfully illustrated books and make me simple black and white ones that will look good on a printer." *(Tried)*
- "Make a 'big book' version of this book that was originally designed for viewing on phones." *(Tried)*
- "The quality of this book is really poor because it's a bunch of old scans. Make it look clean and crisp." The AI should know that
  Bloom has an AI Image Editor without being told. *(Written up in the package, not tried)*
- "The voice for Myra is supposed to be a little girl, but it sounds like an adult woman. Use my ElevenLabs key to replace her voice." A
  voice changer that works on the recording keeps the pronunciation and the timing, and text to speech would not. *(Written up in the package,
  not tried)*
- "Let's add some comprehension games to this book." *(Written up in the package, not tried)*
- "Make the girl wave at the player" in a scripted game. This needs the games-2027 branch, so it is outside this effort.

## Open questions

- **Should the `external/` endpoints require a key?** The pasted words could carry it. BloomBridge uses them, so a key affects it too.
- **What do we do about Team Collections?** Today the Assistant is off in them, both the command and the `external/` endpoints refuse to
  change their books, and the person must check the book out and work in Bloom. Nothing stops an AI from changing the files directly, which can lose the work.
- **What about Mac and Linux?** Bloom, `node.exe` and `tools/bloom/bloom.mjs` are for Windows today. Some of the package's other scripts
  allow for the other systems, but they have been run only on Windows.
- **Do the four scenario skills meet the bar?** We need to learn which requests real users make often. The analytics of the Assistant will
  help with that.

## Before any of this merges

This work ships in Bloom 6.6, as an experimental feature. **Each PR merges only when John says so in his own words.** Before a merge, these must happen:

- Build the remaining abilities that the first version needs.
- Answer the question above about the API key.
- Write e2e tests for the Assistant tab, and for finishing a book with Bloom open. So far there are only unit and
  component tests in Bloom, and one e2e test of `processBook`, which finishes a book with Bloom closed. The nightly run has the package's own Node tests.
- Localize what the Assistant tab shows.
- Try the whole path on a computer with an installed Bloom, a Claude app and no developer tools.

## How the package is tested

An agent that has only `connect-my-ai/` and a request in a user's words plays the user's Claude, on copies of real books under
`D:/connect-my-ai-poc/`. We fix in the package whatever it got wrong, and a fresh agent tries again. The proof of concept spends no
money. The original repo `D:/BloomBridge` is read and never changed.
