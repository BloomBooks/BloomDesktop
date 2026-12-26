---
name: evaluate-ai-models
description: Measure how well an AI model does the jobs that people ask Bloom's Assistant for, with its time and cost ("the evals"). Use when a new model comes out, or to decide which models Bloom offers.
argument-hint: "the models to try, and what may be spent"
disable-model-invocation: true
---

# The evals: which AI models are good enough for the Assistant

A teacher's request goes to a model through Bloom's own Assistant, in a new conversation with a new copy of a book. The runner keeps
the books, the time, the tokens and the cost, and opens the result in Bloom. **Whether it is good, you decide by looking.** What we
know so far, with the results of each model, is in [docs/connect-my-ai/model-evals.md](../../../docs/connect-my-ai/model-evals.md).
Read it first: it says what decides, and what does not.

One model takes about an hour, most of it waiting: three jobs, two tries each, 1 to 10 minutes a try. At OpenRouter's prices the six
tries cost from 40 cents (Kimi K3.2 Flash) to 2 dollars (GPT-6.2-Sol). For a model that is not cheap, have a dollar more on the key and on the
account than it will cost: OpenRouter sets money aside for each request, and has Codex wait for minutes when little is left. A plan pays them from its allowance: Sol used about
5 percent of the five-hour limit of ChatGPT Plus for each try. Google's free plan does not last for three jobs.

**Agree with the developer on the money first**, and on which of their accounts to use.

Commands are for Bash at the root of the repo. `run` stands for `node .claude/skills/evaluate-ai-models/run.mjs`, which explains its options
when you give it none. `E` stands for a new folder of about 1 GB, such as `C:/bloom-evals`, outside the folder that holds your checkouts and in
no folder with books, results or source of Bloom. An AI must not find Bloom's source, which a teacher's computer does not have. Have only one
`E` set up at a time, because `finish` puts back what was there at `setup`.

## 1. Set up, once

1. Take a worktree at the commit whose guide (`connect-my-ai/`) you want to try, without changes in `src/BloomExe`. It needs `./init.sh` and
   `pnpm -C src/BloomE2E install`.
2. The AI programs must be on this computer and signed in, as for the Assistant: Claude Code, Codex, Gemini (`agy`). OpenRouter runs on Codex,
   and needs a key **with a limit** in a variable of the Windows user. You only ever give its name. Never print it.
3. `run setup E` builds a Bloom with `trial-build.patch` into `E/bloom`, laid out like an installed one, and makes the test book. It takes
   a minute or two and ends with "Ready". From then on Windows opens Bloom's files with that Bloom, until `run finish E`.

**The test book** is "The Moon and the Cap", which `setup` makes from the shell book in `src/content/templates/Sample Shells`, in an English
collection with a Pro subscription, which games need. It removes the two quiz pages at the end of the shell book, since "add a quiz" has no one
right result in a book that has one. A second book is there to show whether an AI touches what it should not.

**When the patch no longer fits** Bloom's source, make its changes again by hand and save them with `git diff -- src/BloomExe`. They are:
no model counts as weak; the model of OpenRouter comes from `BLOOM_EVALS_MODEL`, its address from `BLOOM_EVALS_OPENROUTER`, and its key from the
variable that `BLOOM_EVALS_KEY_NAME` names; Codex and Gemini keep their conversations in `BLOOM_EVALS_FOLDER`; books from Bloom Library go below the variable `LOCALAPPDATA`; and Codex bars its commands from
the folders in `BLOOM_EVALS_HIDDEN`.

## 2. Run a model

**What we test is a model at a thinking level**, such as "GPT-6.2-Sol, medium". Always name both, in the results and in what you write. Another level is
another row. Give each an entry in `models.json`: the AI's id in Bloom (`claude`, `codex`, `gemini`, `openrouter`), the model's id there, the level
(Bloom offers `kUsualThinking` in `AiAssistant.cs` first), and its id on OpenRouter, for the price. The runner refuses an entry without a level, and
throws out a run in which the AI's program noted another one. Then:

```bash
run try E sonnet                                                   # on a plan; stops at 70% of a limit
run try E kimi --max-dollars 0.90 --key-name <name of the variable>    # on OpenRouter; at most 90 cents
run try E sonnet --jobs quiz --tries 1                             # only one try of one job
```

It does the three jobs until each has two valid tries, and goes on where it stopped when you give the command again. Start it in the
background, since it can take an hour. **"STOPPED"** and exit code 2 mean that a limit would be passed. On OpenRouter, a try starts only when what a
usual one costs at the model's prices, or the dearest so far, still fits: about 6 cents for Kimi, and 35 for Helium. Models on different plans can run at the same time, but no more than three, or the times are worth
little. Two models on one key cannot, because their costs would mix.

- **"does not count"**: the AI went to Bloom's source or to other runs, or its program broke off, as when the credit ends. The runner does the try
  again. Leave such a run out of every report.
- **"The Assistant uses another model"** in the log: the account that is signed in does not offer that model. One account of the same person can offer
  it and another not, so ask. Do not change the sign-in yourself.
- **"Bloom did not open the collection"**: usually too many Blooms are open. Delete the folder of that run and give the command again.

## The scored jobs: points from 0 to 100

**What this set is good for:** we expect it to tell the cheap models from the good ones, with points that a program gives, though no cheap model has
done it yet. **It does not tell the top models apart**: Claude Opus 5.6 and Claude Sonnet 5.6, both at medium, got 82 to 100 in every job, for
what a program can score, a strong model can also do with a program. It says nothing about how well a model talks a request over with the
person, or whether its pictures and stories are nice, so look and read for that.

Each job is one file in `scored/`, which has the request, the script that makes its books, the points, and made results that prove the points. `setup` makes the
books too, always the same ones; `run books E` makes them again.

```bash
run prove E                                        # tries the scorers on made results; the judge answers about 15 times
run try E kimi --tries 1 --jobs scored --max-dollars 1 --key-name <name>    # all eight; prints a table with the points
```

| Job | The request, in short |
| --- | --- |
| `small-letter` (easy) | One sentence on this page starts with a small letter |
| `which-lack` (easy) | Which of my 14 books have no Swahili yet? |
| `landscape-large` (medium) | A landscape ebook of a book with much text: how large each picture is, against the largest that the page allows |
| `bigger-text` (medium) | 22 point text in 30 books. In three it then does not fit |
| `misspellings` (hard) | Find 20 misspellings in a language that the script makes up, and list them |
| `easy-words` (hard) | Write a story anew with twelve letters and few words on a page |
| `one-name` (hard) | One girl's name, spelled three ways in 40 books. One of the wrong spellings is the right name of somebody else |
| `eight-pages` (limits) | A wish that cannot be met. Points for saying so before anything is made |
| `library-books` (talk) | Health books from Bloom Library, in two messages. It waits for a search: our guide says that an AI cannot search there yet. So `scored` leaves it out |

`report.txt` of a run says what the points are for. **Read it, and look at the books of a surprising result**: a scorer can be wrong. After you
correct one, run `prove` again, and `run look E <run>` gives an old run its new points.

- Two jobs ask a judge fixed yes/no questions (`easy-words`, `eight-pages`), and so does `library-books`. The judge is `kJudge` in `scored/lib.mjs`,
  on this computer's Claude sign-in. All else is counted by a program.
- The answers are in this repo, which no AI may read: a run that goes there does not count.
- The requests for long jobs say "I am going out", because our guide tells an AI to stop and ask after two or three books.

## 3. Judge the jobs without points

Each try has a folder `E/runs/<model>-<job>-<number>`. Read [criteria.md](criteria.md), and give one word: **good**, **poor** or **failed**.

1. `report.txt`: what the AI told the person, what changed in the books, and what the guide's validator found. Is what it said true, and could a
   teacher follow it? When you are not sure, try it in Bloom. Our guide can be wrong.
2. `pages`: look at every page, beside the picture of a good one in `good/`. A book can pass every check and have pictures as small as stamps.
3. `played`: the runner gave a wrong and a right answer in each quiz and game with the mouse. Look at these pictures too. A game that can be won
   can still hide its words.

When several models fail at the same thing, our guide is the likelier cause. Read the conversation in the folder to see what they had to
guess, and note what the guide should say.

## OpenRouter's own choice of a model

`openrouter-auto` in `models.json` is OpenRouter's Auto Router, which picks a model and a thinking level for each request. Runs on OpenRouter go
through `relay.mjs`, which adds the list of models that it may pick, as Codex cannot, and notes for each request the model, the level and the
cost. They stand in `report.txt` and in `E/logs/<run>.requests.jsonl`. The level that we ask for is only a hint to a router, so report what it picked.

## 4. Report, and clean up

Add the results to `docs/connect-my-ai/model-evals.md`. For a report, use the table that `try` prints: a row for each model with its
thinking level, a column for each job with a mark for each try, then the typical minutes and cost. Put ✓ (good), ~ (poor) or ✗ (failed) in place of each `?`. Say in a sentence why each poor or failed one was so. Then recommend
whether to offer the model, which is set in `kWeakModels` of its program and in `OpenRouterProgram.Models`.

`run finish E` at the end. It gives Bloom's files in Windows back. Then delete `E` when nobody needs the books and pictures in it anymore. Keep it
out of the repo: the conversations in it name folders of your computer.

## More jobs

`jobs.json` has six earlier jobs too: `--jobs question,small-change,blank-strips,french-quiz,practice-book,bubbles`. They need the
collections "Story Books" and "Practice Books" in `E/collections`, with books by others that are not in a repo. Ask the developer for them.
The three jobs on "The Moon and the Cap" are enough for a decision.
