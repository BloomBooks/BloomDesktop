---
name: evaluate-ai-models
description: Measure how well an AI model does the jobs that people ask Bloom's AI Helper for, with its time and cost. "The evals".
argument-hint: "the models to try, and the jobs if not all"
disable-model-invocation: true
---

# The evals: which AI models are good enough for the AI Helper

Use this when a new model comes out, or when somebody asks which models Bloom should offer. Each run is a teacher's request
(`jobs.json`) to one model (`models.json`), through Bloom's own AI Helper, in a new conversation with new copies of the books.
**You judge the result** against `criteria.md`. Earlier results are in `docs/connect-my-ai/model-evals.md`.

To replay a request in order to improve the guide, use `improve-connect-my-ai` instead. Its `replay.mjs` runs only Claude Code, and
without a running Bloom.

Paths here are from the root of the repo. `E` is a folder outside every repo, such as `C:/evals`, and `run` stands for
`node .claude/skills/evaluate-ai-models/run.mjs`.

## 1. Before the first run

1. **Ask what may be spent.** The programs use the developer's own plans: Claude Code, Codex and Gemini as they are signed in, and
   OpenRouter by a key. Agree on a limit in dollars, and on how much of each plan must be left.
2. **Save the file associations of Windows**, because a Bloom that you build takes them over: the keys `.BloomCollection`,
   `.BloomPack`, `.BloomProblemBook`, `.JoinBloomTC`, `Bloom.BloomCollectionFile`, `Bloom.BloomPackFile`,
   `Bloom.BloomProblemBookFile`, `Bloom.JoinBloomTCFile` and `bloom` in `HKCU\Software\Classes`, with `reg export`. Put them back
   at the end with `reg import`, and check that none names the worktree.
3. **Build the trial Bloom** in a worktree of its own: `git apply .claude/skills/evaluate-ai-models/trial-build.patch`, build Bloom and the
   front end as `src/BloomE2E/README.md` says, and take the patch out again with `git apply -R`. It lets you choose the models that
   Bloom calls weak, keeps the conversations of Gemini and OpenRouter in `E/programs`, and reads the key for OpenRouter from the
   Windows User variable that `BLOOM_EVALS_KEY_NAME` names. To try another model of OpenRouter, put it in the patch in place of Kimi.
   Touch `Bloom.dll` afterwards, or the runner takes the build for an old one.
4. **`run make-books E`** makes "Moon Books" with the book of the first three jobs. The other jobs need the collections "Story Books"
   and "Practice Books" in `E/collections`. They hold books of real people and are not in a repo: ask the developer for them, or
   leave those jobs out.
5. A new model gets its line in `models.json`: the AI's id in Bloom, the model's id there, the thinking level that Bloom offers as the default,
   and its name on OpenRouter, whose list prices make the costs comparable.

## 2. Run

`run job E <model> <job> <number>`, each new job twice for each model, and more only where the two disagree. It prints the
minutes, steps, tokens, dollars and what the AI said, and keeps all in `E/runs/<model>-<job>-<number>`: `run.json`, the
conversation, and the collection as the AI left it in `after`.

- Runs of different plans may go at the same time, three or so. More spoil the times. `spawnSync` waits, so start a queue for each plan
  in the background.
- `usageAfter` in `run.json` has how much of the plan is used. For OpenRouter, ask https://openrouter.ai/api/v1/key what is left before and
  after each run. It counts a cost about a minute late.
- **"The AI read Bloom's source"** means that the run proves nothing, because a person's computer has no source. Run it again.
- "The AI Helper uses another model" means that the account does not offer that model today.

## 3. Judge

Look, for each run. No script decides, and neither do the words of the AI or of our guide: when the two disagree about Bloom, try it in Bloom.

1. `connect-my-ai/tools/validate/validate-book.mjs` on the changed book, and `compare/compare-books.mjs` from `E/collections` to `after`: is only the
   intended book changed? Bloom itself moves pictures by about a pixel. `snapshots` in `run.json` must have a "before a job" and a "done by the AI".
2. `connect-my-ai/tools/pictures/page-pictures.mjs "<book>" --out <folder>` and look at every page.
3. `run look E <run>` opens the book in Bloom's preview, gives a wrong and a right answer in each quiz and game with the mouse,
   and takes pictures (`played`). Look at those too: a game that can be won can still hide its words.
4. Read what the AI told the person. Is it true, and could a teacher follow it?

When a job goes wrong with several models, the guide is the likelier cause. Read the conversations to see what the models had read.
Report what the guide should say.

## 4. Report

Add the date, the models, the commit and a row for each run to `docs/connect-my-ai/model-evals.md`, with one line on each failure. Recommend which models
to offer, which is decided in `AiProgram.IsWeak` and `OpenRouterProgram.Models`. The bubbles never decide it, since they depend
on vision. Keep people's books and conversations out of the repo.
