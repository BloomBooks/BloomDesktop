# The Assistant's skills

For the Bloom team; the person's Claude does not need this page. The folder teaches a Bloom user's own Claude to work on
their books. It ships inside Bloom, so that it matches that version of Bloom. The plan is in
[docs/assistant/PLAN.md](../docs/assistant/PLAN.md), and the measurements behind it in
[WAYS-TO-ACT.md](../docs/assistant/WAYS-TO-ACT.md).

| Part | What it is |
| --- | --- |
| `SKILL.md` | what Claude reads first: the first look, the rules that always hold, all that a job on one page needs, and a table of the skills. Every chat pays for its length, which `tools/instructions.test.mjs` limits |
| `skills/` | a folder for each kind of job, with its instructions and perhaps a tool of its own. `.claude-plugin/plugin.json` lets Claude Code load them |
| `core/` | pages for any bigger job: what Bloom does to a book and when, the tools, looking at pages, talking with the person |
| `format/` | what a Bloom book is on disk, to look up |
| `features/` | an index of what Bloom can do and where it is in the window. Claude reads it only through `tools/features/find-feature.mjs`. `features/README.md` says how to keep it true |
| `tools/` | Node scripts that any job can use. `core/tools.md` lists them by the question that they answer |

`tools/bloom/` asks Bloom itself, through the local API of a running Bloom or a `Bloom.exe` command.

## What goes where

The skills form a tree. [docs/assistant/SKILL-TREE.md](../docs/assistant/SKILL-TREE.md) shows it, with what each job costs to read and the
skills that we do not have yet. `node build/assistant-skill-tree.mjs` writes that page from the skills.

- **Could breaking the rule harm the person's books, money or privacy?** Then it belongs in the root, `SKILL.md`, which every chat reads.
- **Do all jobs of a kind need it?** Then it belongs in their parent. A skill is a parent only when it holds something that its children share.
- **Otherwise it belongs in the skill for that job.** A skill is `skills/<name>/SKILL.md`, never deeper, because the AI programs look no further.
- **Is it only looked up**, such as what a file or an attribute means? Then it is a page in `format/` or `core/`. Any skill may link to it.

The links between skills, which `tools/instructions.test.mjs` checks:

- **Down**: a parent names its children in a table under "Which skill to open". Each skill has one parent.
- **Up**: a skill that needs its parent has the line "Read `<parent>` first, if you have not already." after its title. An AI can open a skill
  by its name without having seen the parent. Without this line, the skill and the root are enough. No skill names the root.
- **Across**, to a skill elsewhere in the tree: write `the skill [name](…)`. Do it only where the same text would otherwise stand twice.

## Adding a skill

Add one when people ask for a kind of job, or when an AI without it does that job worse or slowly.

1. Try the request with a fresh AI that has the present skills. Write down where it was wrong or slow. Often a fact in a skill that
   is there is enough.
2. Make `skills/<name>/SKILL.md`. The name says the job in plain words, because some programs show only names. The description uses the
   words that people say, and says when not to use the skill if two are easily confused. Every description is always in the AI's
   memory, so keep it short. Keep to what an AI got wrong or could not know, and end with how to tell that the job is done.
3. A tool for only this job goes in the same folder, with tests, and imports what it shares from `../../tools/lib/`.
4. Name it in its parent, add its sources to `sources.json`, and run `node build/assistant-skill-tree.mjs`.

Name no exact color in an example, because an AI copied one into a real book.

Six skills prevent a mistake that we have seen:

| Skill | What it prevents or saves |
| --- | --- |
| `remove-empty-panes` | Text left touching the picture or the paper's edge, while all checks pass. The tools save writing some 300 lines of a pane parser. Their verdicts are suggestions: in a trial 7 of 96 were wrong, and the agent's own rehearsal found it |
| `big-book` | Text far too small, front pages for phones in a paper book, logos lost without a word |
| `black-and-white` | Muddy or broken pictures from the usual conversion, which no command in our first version avoided |
| `games-modernize` | An Assistant that converted one quiz page by itself took 11 turns, read 100,000 characters of instructions, surveyed all the books and wrote its own program, whose first try hid the words. Not tried with an Assistant yet |
| `games-from-widget` | Asked to "Convert this to a Bloom game", an Assistant without this skill studied the widget for a minute and then offered another kind of game. Reading and rebuilding an ActivePresenter widget by hand took developers' agents 10 to 83 minutes for each book. The tool does the usual kinds of question in some 5 seconds each, and names what it cannot do. Tried by hand on 23 books, and not with an Assistant yet |
| `games-colors` | Colors that have nothing to do with the book: without it an Assistant looked at every page, guessed the values, and John saw no relation to the book. With it, an Assistant measured the book by itself and offered three themes |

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

- `core/looking-at-pages.md`, `skills/picture-descriptions/SKILL.md` and the bubbles in `skills/picture-bubbles-and-buttons/SKILL.md` also rest on other repos:
  `scrolling.ts`, `narration.ts` and `bloom-player-content.less` in bloom-player, and `getDefaultBubbleSpec` and `makeTail` in
  comicaljs, and the bubbles that `tools/pictures/bubble-pictures.mjs` draws are copies of `makeSpeechBubble` and `ArcTail`
  there. Look at them when Bloom takes a new version of either.
- `skills/book-theme-and-colors/SKILL.md`: the names of the settings were checked, and not that each has an effect in every theme.
- `format/data-div.md`: the opening comment of `BookData.cs` is the best description.
- `format/html-structure.md`: the history of the format stands above `kMaintenanceLevel` in `BookStorage.cs`.
- `skills/recordings/SKILL.md`: `recordingmd5` is made from the browser's `innerText` without `|`. Of 946 recorded sentences from
  Bloom Library, 80% matched the text in the file, and we do not know whether the rest were really changed.
