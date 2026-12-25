---
name: improve-connect-my-ai
description: Improve the connect-my-ai guide from the transcripts of sessions in which a person's own AI worked on Bloom books.
argument-hint: "nothing, for every session not yet reviewed; or a session id; or 'only propose'; or 'source lookups'"
disable-model-invocation: true
---

# Improve connect-my-ai from real sessions

`connect-my-ai/` is the guide that ships with Bloom for a person's own AI. That AI has the guide and an installed Bloom,
and it does not have Bloom's source. So where it was slow, guessed, or went looking in Bloom's program files, the guide
probably lacks something. This skill finds those places in the transcripts, changes the guide, and checks that the
change helped.

You make the improvements that you judge right, without asking about each. When the developer says "only propose", stop
after step 3 and leave the sessions unmarked.

Read `connect-my-ai/README.md` first. Its "What goes where" and "Writing for the person's Claude" govern every change.
Paths here are from the root of the repo, and commands are for Bash. `R` stands for
`node .claude/skills/improve-connect-my-ai/review.mjs`; run it alone for all its options.

## What stays on this computer

Digests hold the person's books and messages. They, the record of what has been reviewed, and the candidates file live in
`~/.claude/bloom-connect-my-ai/`, outside the repo. Write in the guide, in tests, in commit messages and in PRs only what
is true of any book: no titles, sentences, names, languages that point to one person, or paths from a session. Make up the
examples and the test books.

## 1. Find the sessions

`R find` lists the sessions that worked from the guide and have something not yet reviewed.

- **What marks a session** is the message that Bloom composed for the person to paste (`MakeWordsToPaste` in
  `src/BloomExe/ConnectMyAi.cs`), sent by the person. It need not be their first message, because people start talking
  and paste it afterwards. Sessions that have the words only in a tool result or deep in a longer message are about the
  words, such as a developer's, and are listed as not counted.
- **Which folders are searched**: `~/.claude`, and those added with `R add-folder "<folder>"`. A session that ran with
  `CLAUDE_CONFIG_DIR` keeps its transcript in that folder.
- **PERHAPS STILL OPEN** means that the session was used in the last half hour. Leave it for the next run.
- **SENT BY A PROGRAM** means a headless session, such as a rehearsal by an agent, or an app that talks to Claude for the
  person. The AI Helper tab in Bloom is such an app, so a person who uses it shows up here too. Judge by the collection and
  the requests: a person has a real collection and says what they want for it, while a test has a practice collection, or
  sends the same request in several sessions. When you cannot tell, ask the developer. Mark a rehearsal as one (step 6).
  Read a test's digest only for faults in Bloom and in our tools, which are as real there; its other findings are not
  something that a person met, and go no further than the candidates file.
- When a session that the developer remembers is missing, look at the "not counted" list, then ask which app and config
  folder it ran in. Only Claude Code's transcripts are read. The Code tab of Claude Desktop is not verified, and Codex
  (`~/.codex`) and others are not covered: `formats` in `transcripts.mjs` is where to add one.

## 2. Read a digest of each

**Notes that the person left for this skill come first.** When they told their AI what it should have done, or that something
should be noted for the guide, that is a finding already, and seen once is enough to act on it.

`R digest <session id>` writes a digest and prints its path. Read the digest whole. It is about one percent of the
transcript; open the transcript itself only at the lines of a request that needs a closer look, with a small filter, since
one line can be megabytes.

For each request ask **what the AI had to find out that the guide could have told it**, and **what the person had to read
that they did not need**. Where the digest points:

| In the digest | What it often means |
| --- | --- |
| Outside: Bloom's program or source | a fact that the guide lacks. This is the strongest sign |
| Outside: other collections | the AI wanted an example that the guide lacks |
| Programs, the same helper in two sessions | a missing tool |
| The same tool run several times in a request | a missing option |
| Failures, second thoughts | a fact that is missing or wrong, or a tool that is hard to call |
| Many words, or messages between the first and the last | the AI told the person about its work, against "Say little" in `core/talking-with-the-person.md` |
| Questions | needless, when the books or an open Bloom (`bloom.mjs find`) held the answer |
| SLOW, slow calls | see whether tools or thinking took the time |
| INTERRUPTED, or a request that corrects the one before | the AI misread the person, or the person lost patience |

Two things to know before you judge:

- **A Bloom that a developer runs has its source beside the guide.** Its AI can read that source, and does. An end user's
  AI in the same place would have searched bundled JavaScript, asked, or guessed.
- **The guide has changed since the session.** Check that a finding still holds for the guide as it is now:
  `git log -p --since=<date> -- connect-my-ai` and the uncommitted changes.

The step is done when every request in every digest has its findings, or the word that the AI did well.

## 3. Sort the findings

Look in `~/.claude/bloom-connect-my-ai/candidates.md` first: a finding that is there already has now been seen again.

| Kind | Where it goes | When you may act |
| --- | --- | --- |
| **Fact about Bloom**, missing or wrong | `core/` or `format/`, also when it was found during one kind of job | after you have checked it in Bloom's source. Once is enough |
| **Generic tool**, new or extended | `tools/`, with a test, and its line in `core/tools.md` | seen in two sessions, or plainly useful for any book |
| **Scenario skill** | `skills/` | seen in two sessions, and it passes "A skill earns its place" in the README |
| **Wording** | the guide's page, or `MakeWordsToPaste` | once, when the AI followed the guide and the result was bad; otherwise seen in two sessions |
| **Fault in Bloom** | the report, for the developer | never work around it in the guide |
| **Nothing** | the session's outcome | the AI did well, or the cost was a one-off |

- **Prefer a fact to a recipe.** A fact serves every request, and a recipe serves the one that you saw.
- **Two sessions count as two only when they are independent.** A replay or a rehearsal of the same request is the same
  sighting.
- **Every line added costs every later session.** Correct or replace a sentence before you add one, and put detail in the
  page that is read only for that work.
- **A single sighting goes in the candidates file**, so that the next is recognised. Give each a heading that says what
  the AI lacked, then the kind, the session ids with their dates, what it cost, and what you would do. When a candidate is
  dealt with, delete it.

With "only propose", report the sorted findings now and stop.

## 4. Make the improvements

1. Look at `git status` first. When somebody else is changing `connect-my-ai/`, agree on the files before you edit.
2. **Check a fact in the source** and not in the transcript, where the AI may have been wrong too. The README's table
   "Keeping it true" says where to look. When the source and the session disagree, find out why before you write.
3. Make the change.
4. Run the tests: `node --test "connect-my-ai/**/*.test.mjs"`. For a change to `ConnectMyAi.cs`, run its tests through
   `build/agent-dotnet.sh` (`src/BloomTests/AGENTS.md`), and `node --test ".claude/skills/improve-connect-my-ai/*.test.mjs"`,
   which fails when the opening sentence that marks a session has changed.

## 5. Prove a change that was about speed or talk

Replay the person's request in a clean session, and compare. A fact or a tool that only makes an answer right needs its
source or its test instead. **A replay works on a scratch copy and never on the person's collection**, because it changes
books with nobody watching.

1. Get the collection as it was before the request: `connect-my-ai/tools/snapshot/snapshot.mjs list "<collection>"` shows
   its saved states.
2. Write the words to `words.txt`: take them from the digest, or as `MakeWordsToPaste` makes them now if that is what you
   changed. Write `{guide}`, `{collection}` and `{node}` for the paths, and `My Bloom: not running`.
3. Run `replay.mjs`, with the model that the digest names. It copies the guide and the books to a new folder, hides the
   developer's running Blooms from the AI, and sends the words and then the request:

   ```bash
   node .claude/skills/improve-connect-my-ai/replay.mjs --folder "<new folder>" --collection "<folder>" --book "<name>" \
     --words words.txt --request "<the request, word for word>" --config "<config folder>" --model <model>
   ```

   **Exit code 2 means that the AI went to Bloom's source or to the original books.** That replay proves nothing.
   A replay has only the installed Bloom, so a request that needs a command which only this branch has cannot be replayed.
4. `R digest "<the transcript that it printed>"`. Compare the row of the request with the original's: time, calls, messages
   and words. Look at the books too, since a faster answer that left something undone is worse.
5. When the numbers did not improve, try another change or take this one out. One run is one sample: when the difference is
   small, run both guides twice more before you claim it.
6. Mark each replay (step 6) with the outcome `replay of <session id>`, or the next run will take it for a person's session.

A person who corrects the AI halfway cannot be replayed. Say in the report that such a change is unproven.

## 6. Mark, and report

`R mark <session id> "<outcome in one line>"`, once each finding of that session has been applied, written in the
candidates file, or put in your report. The mark covers what the digest covered: when the session goes on, `find` shows it
again and the next digest has only the new part.

Then tell the developer, briefly:

- which sessions you reviewed;
- what you changed and why, with the numbers before and after, or that it is unproven;
- what went in the candidates file;
- faults in Bloom to look at, with how each showed.

The changes stay uncommitted. This skill does not commit or push by itself, so follow the standing rules for that.

## Another source: the developer's own sessions

Only when the developer asks for it ("source lookups"). In their sessions in Bloom's source tree the AI answers questions
about books and features by reading the source, and each such answer is something that an end user's AI could not have
found. `R source-lookups --days 30` lists them: the question, the files, and the start of the answer. It finds them by
pattern, and most are about developing Bloom.

**This gives candidates for the developer to choose from, and no changes.** Drop those that no maker of books would need,
drop those that the guide answers already, and show the rest as a numbered list with the page where each would go.
