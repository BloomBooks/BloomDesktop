# The Assistant's skills

For the Bloom team; the person's Claude does not need this page. The folder teaches a Bloom user's own Claude to work on
their books. It ships inside Bloom, so that it matches that version of Bloom. The plan is in
[docs/assistant/PLAN.md](../docs/assistant/PLAN.md), and the measurements behind it in
[WAYS-TO-ACT.md](../docs/assistant/WAYS-TO-ACT.md).

| Part | What it is |
| --- | --- |
| `SKILL.md` | what Claude reads first: the first look, the way of working for any job, and an index of everything else |
| `core/` | what holds for every job: what Bloom does to a book and when, the tools, working safely, talking with the person |
| `format/` | what a Bloom book is on disk |
| `features/` | an index of what Bloom can do and where it is in the window. Claude reads it only through `tools/features/find-feature.mjs`. `features/README.md` says how to keep it true |
| `tools/` | Node scripts that any job can use. `core/tools.md` lists them by the question that they answer |
| `skills/` | one folder for each common job, with its steps and perhaps a tool of its own |

`tools/bloom/` asks Bloom itself, through the local API of a running Bloom or a `Bloom.exe` command.

## What goes where

**The core is generic.** The person's Claude must be able to do a request that nobody planned for from the core alone. A
fact about Bloom belongs in the core or in `format/`, even when we found it while doing one kind of job, because the
next job needs it too. How Bloom chooses a theme for an old book came from the job of removing blank strips, and every
layout job needs it. Advice for one kind of request does not belong in the core.

**A skill earns its place** when all of this holds:

1. Real users ask for it often.
2. It saves much time, or prevents a mistake that we have seen.
3. A capable agent that has only the core does the job clearly worse.

| Skill | What it prevents or saves |
| --- | --- |
| `remove-empty-panes` | Text left touching the picture or the paper's edge, while all checks pass. The tools save writing some 300 lines of a pane parser. Their verdicts are suggestions: in a trial 7 of 96 were wrong, and the agent's own rehearsal found it |
| `big-book` | Text far too small, front pages for phones in a paper book, logos lost without a word |
| `black-and-white` | Muddy or broken pictures from the usual conversion, which no command in our first version avoided |
| `modernize-game` | An Assistant that converted one quiz page by itself took 11 turns, read 100,000 characters of instructions, surveyed all the books and wrote its own program, whose first try hid the words. Not tried with an Assistant yet |
| `choosing-colors` | Colors that have nothing to do with the book: without it an Assistant looked at every page, guessed the values, and John saw no relation to the book. Not tried with an Assistant yet |

**The first condition is assumed for all of them.** John gave these requests as examples, and nobody has counted how often
users ask for them. Check it with the first users, and take out a skill that nobody needs.

Two ideas are not skills. Changing a voice in recordings has never been tried, so there is no mistake to prevent; what
we know is in `core/pictures-and-sound.md`. Adding a page of questions turned out to need only facts about Bloom, which
are in `format/adding-a-page.md` and `format/translation-groups.md`.

## Adding a skill

1. Try the request with a fresh Claude that has only the core. Write down where it was wrong or slow.
2. Put each fact about Bloom that was missing into the core or `format/`. Try again. Often that is enough.
3. If not, make `skills/<name>/SKILL.md`, with a `name` and a `description` that says when to use it. Keep to what an
   agent got wrong or could not know. End with how to tell that the job is done.
4. A tool for only this job goes in the same folder, with tests, and imports what it shares from `../../tools/lib/`.
5. Add one line to the table in `SKILL.md`: what the person wants when it should be opened. Nothing else in the core may
   depend on it.

## Writing for the person's Claude

Plain words, and the names that Bloom and the code use. The reason stands beside each instruction. Each paragraph makes
sense by itself, because Claude may land in the middle. Say what nobody has tried, and take the remark out when somebody
has. Notes for us belong in this file or in a comment in the code.

## Trying it

1. Copy a collection to a place outside your real ones, and use only the copy.
2. Start Claude Code, or the Code tab of Claude Desktop, in a folder that is **not** the BloomDesktop repo, where it
   would read our developer instructions too.
3. Paste the words that "Copy prompt" gives, behind the gear in Bloom's Assistant tab. (The tab shows once AI Assistant
   is ticked in Settings > Experimental.) To try it as most people will use it, talk in the Assistant tab instead of
   steps 2 and 3.
4. Ask in a user's words: "I have all these blank strips between the pictures and the text in my books. Take them out."
5. Notice where it was wrong or slow, or talked like a programmer. Fix the page that should have told it, and try again
   in a new conversation.

The tools need Node 20 or later, and the snapshots need Git.
`node --test` on the `*.test.mjs` files runs the tests: `node --test "assistant-skills/**/*.test.mjs"`.

## Keeping it true

A page here is a promise to somebody who cannot check it. `sources.json` says which part of Bloom's source each page came
from, as a file, a folder, or a file with the name of a function in it. When a page and the source disagree, the source is
right. These look after it:

| When | What | What it finds |
| --- | --- | --- |
| when Bloom gets something new for people, and before a release | the skill `update-assistant-skills` | the pages and index entries that a change made untrue, and what it added that the AI should know |
| every night | all tests, and `build/check-assistant-skills-against-bloom.mjs` | a label, command, subscription feature or source that a page names and Bloom no longer has, and a way of writing books that the validator does not accept |

`format/validation.md` is generated: change `tools/validate/lib/rules.mjs` and run `tools/validate/write-rule-docs.mjs`.

Some things that `sources.json` cannot say:

- `core/looking-at-pages.md`, `format/picture-descriptions.md` and the bubbles in `format/canvas.md` also rest on other repos:
  `scrolling.ts`, `narration.ts` and `bloom-player-content.less` in bloom-player, and `getDefaultBubbleSpec` and `makeTail` in
  comicaljs, and the bubbles that `tools/pictures/bubble-pictures.mjs` draws are copies of `makeSpeechBubble` and `ArcTail`
  there. Look at them when Bloom takes a new version of either.
- `format/appearance.md`: the names of the settings were checked, and not that each has an effect in every theme.
- `format/data-div.md`: the opening comment of `BookData.cs` is the best description.
- `format/html-structure.md`: the history of the format stands above `kMaintenanceLevel` in `BookStorage.cs`.
- `format/talking-books.md`: `recordingmd5` is made from the browser's `innerText` without `|`. Of 946 recorded sentences from
  Bloom Library, 80% matched the text in the file, and we do not know whether the rest were really changed.
