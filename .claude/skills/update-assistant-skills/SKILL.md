---
name: update-assistant-skills
description: Bring assistant-skills/, what the Assistant's AI reads about Bloom, up to date with changes to Bloom and to the AI Image Editor and the image gallery. Use when a change gives people something new to do in Bloom, when Bloom takes a new version of one of those packages, or before a release.
argument-hint: "nothing, for everything since the last such run; or a PR number, a branch or a base"
---

# Update assistant-skills

The Assistant's AI knows Bloom only from `assistant-skills/`; it cannot see our source. Read `assistant-skills/README.md` and
`assistant-skills/features/README.md` before you change anything there.

## 1. List what to look at

First `git fetch origin master`. Then run the script from the root of the repo:

| Asked for | Run |
| --- | --- |
| nothing | `node build/assistant-skills-to-review.mjs`, for all since `checkedUpTo` in `features/index.json` |
| a branch or a base | `node build/assistant-skills-to-review.mjs <base> [<head>]` |
| an open PR | `git fetch origin pull/<number>/head`, then the script with `origin/<its base branch> FETCH_HEAD` |
| a merged PR | the script with `<merge commit>^ <merge commit>` (`gh pr view <number> --json mergeCommit`) |

## 2. What did it make untrue?

For each page and area that the script lists, read the change and the page. Correct the page, the entry, or the rule in
`tools/validate`. Code that only moved needs nothing.

## 3. What did it add that the Assistant should know?

Go through the list of what is new. **Most of it needs nothing**: a message, a tooltip, a label of something that is there
already. Less is better, because the person pays for whatever the AI reads, and a wrong entry is worse than a missing one.
Write the least that is enough, and only what you read in the source.

| What is new | What it gets |
| --- | --- |
| something that a person can do in Bloom | an entry in the feature index |
| something in a book's files | a few sentences in the skill (`skills/`) or page (`format/`) about that part, and its source in `sources.json` |
| a check or a command | a line in `core/tools.md` |
| a mistake that transcripts show AIs making again and again | perhaps a skill: "What goes where" in the README. `docs/assistant/SKILL-TREE.md` shows the skills |

**For a package of ours**, ask both questions of what changed in its repo between the two versions. Read commit messages and
PR titles first (`gh api repos/BloomBooks/<name>/compare/<old>...<new>`), and code only where something looks visible to a
person. A commit of bloom-ai-image-tools holds only a build, and its message names the source commit to compare. Change
nothing in those repos.

## 4. Check

1. Ask for each new entry with `node assistant-skills/tools/features/find-feature.mjs "<words>"`, as a user would and without the
   words in its `says`.
2. Run `node --test build/assistant-skills.test.mjs "assistant-skills/**/*.test.mjs"` (three minutes).
3. Only when you ran the script without arguments: set `checkedUpTo` to the commit that it printed. After a run on one PR
   leave it, or the next full run would miss the rest.

## 5. Report

In a few lines: what you corrected, what you added, and which candidates you passed over, with the reason in a few words.
Take those that have the same reason together.
