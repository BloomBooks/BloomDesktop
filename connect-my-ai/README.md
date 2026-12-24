# Connect my AI

For the Bloom team. This folder teaches a Bloom user's own Claude to work on their books. The user has an installed
Bloom, a Claude subscription, and Claude Code or the Code tab of Claude Desktop, which can run commands. The plan and the scenarios are in
`docs/connect-my-ai/PLAN.md`. This is a proof of concept.

| Part | What it is |
| --- | --- |
| `SKILL.md` | what Claude reads first: how to look around, how to do any job, and which page to read next |
| `know-how/` | one page for each kind of job: how to judge it, what goes wrong, what to check |
| `format/` | what a Bloom book is on disk |
| `tools/` | the validator, the comparison, and the copies that make undo possible. They need Node 20 and Git, and no installation |

`tools/bloom/`, for talking to a running Bloom, is planned.

## Trying it

1. Copy a collection somewhere outside your real ones, and use only the copy.
2. Give Claude this folder as a skill. For one project, copy `connect-my-ai` to `<your folder>/.claude/skills/bloom-books`. For all of
   them, copy it to `%USERPROFILE%\.claude\skills\bloom-books`.
3. Start Claude in a folder that is **not** the BloomDesktop repo, where it would read our developer instructions too. We want to know
   what a user's Claude does.
4. Ask in a user's words: "I have all these blank strips between the pictures and the text in my books. Take them out."
5. Notice where it was wrong or slow, or talked like a programmer. Fix the page that should have told it, and try again with a new conversation.

## How it would reach a user: open

We have not decided. The options that we can see:

- **Inside Bloom's install folder.** It always matches that Bloom's version, and needs no second download. But Claude does not look there, so
  something has to tell it: a button in Bloom that copies the folder to the user's skills, or a line that the user pastes into Claude. Bloom's
  installer replaces the whole `current` folder with each update, so a skill that was copied out goes stale until it is copied again.
- **A Claude Code plugin** in a marketplace that the team owns. The user installs it once and Claude Code can update it. It has its own version, so
  it must cope with whatever Bloom the user has.
- **A `.mcpb` file for Claude Desktop.** The user opens it to install. It holds an MCP server, so the tools would have to be offered through
  one, and the pages too. It would also work in Claude Desktop's ordinary chat, which cannot run commands.

Two things are missing whichever we choose. Most users have neither Node nor Git, and `SKILL.md` has Claude offer to install them; a delivery that
brings them along would be kinder. And the pages describe the Bloom of their own version, while the user may have an older one.

## Keeping it true

A page here is a promise to somebody who cannot check it. When you change how Bloom reads or writes a book, look for the page that describes it. Facts
that nobody has tried say so in the page. When you try one, remove that note. `format/validation.md` is generated; see `tools/validate/README.md`.
