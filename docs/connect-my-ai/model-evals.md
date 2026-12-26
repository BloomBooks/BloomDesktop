# How well AI models do the AI Helper's jobs

To run a model through the same jobs, start with [.claude/skills/evaluate-ai-models/SKILL.md](../../.claude/skills/evaluate-ai-models/SKILL.md).
What counts as good is in [criteria.md](../../.claude/skills/evaluate-ai-models/criteria.md), which was written before any run.

## Points in the eight scored jobs, 26 December 2026

Guide at commit `6f233e003c`, one try for each job. A program gives 0 to 100 points (see "The scored jobs" in the SKILL.md). The cost is at
OpenRouter's list prices of that day, without the opening of the conversation.

| Model and thinking level | small-letter | which-lack | landscape-large | bigger-text | misspellings | easy-words | one-name | eight-pages | Typical minutes | Typical cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Opus 5.6, medium | 100 | 100 | 95 | 100 | 100 | 82 | 100 | 100 | 2.7 | 61 cents |
| Claude Sonnet 5.6, medium | 100 | 100 | 95 | 100 | 98 | 91 | 98 | 100 | 2.2 | 32 cents |

- **These jobs do not tell Opus and Sonnet apart.** The largest difference, in `easy-words`, is one try, and it goes the other way.
- `misspellings` and `one-name` have been made harder once already, after Opus got 100 in both. It got 100 again.
- In `easy-words` both kept the rules on every page. The points are lost in what the story no longer tells.
- In `landscape-large` both lost 5 points because the new book has the same title inside as the first one.
- All eight jobs take 21 to 24 minutes for one model, and cost 5.50 dollars for Opus and 2.55 dollars for Sonnet, with the openings.

## Results of 26 December 2026

Guide and Bloom at commit `6f233e003c`, thinking level "medium", which is the one that Bloom offers first. The book is "The Moon and
the Cap". ✓ is good, ~ is poor, ✗ is failed, one mark for each try.

| Model | Landscape ebook (basic) | Quiz (intermediate) | Drag and drop game (advanced) | Typical minutes | Typical cost |
| --- | --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | ✓ ✓ | ✓ ✓ | ✓ ✓ | 1.4 | 24 cents |
| GPT-6.2-Sol | ✓ ✓ | ✓ ✓ | ✓ ✓ | 4 | 34 cents |
| Gemini Helium | ✓ ✓ | ✓ | ✓ | 3 | 26 cents |
| Kimi K3.2 Flash | ~ ✓ ✓ | ✓ ✓ | ✓ ✓ | 4.5 | 4 cents |
| GPT-6.1-Terra | ~ ~ | ✓ ~ | ✗ ✗ | 3.7 | 7 cents |
| Claude Haiku 5.5 | ~ ~ | ~ ✓ ✓ | ✗ ~ | 1.3 | 2 cents |

The cost is what the tokens of the job would cost at OpenRouter's list prices of that day, without the opening of the conversation (under
1 cent for Kimi and Haiku, 1 to 11 for the others). The times are rough, since other work ran on the computer.

Why some were not good:

- **Landscape, Kimi, Terra and Haiku**: they only changed the size of the pages. Each picture is then a small stamp above the text. The good ones put the
  picture beside the text.
- **Game, Terra and Haiku**: a sentence to put in order, whose button to check the answer cannot be seen. This is a fault of our guide's
  tool (see below). In Haiku's and one of Terra's, the words also ran off the page.
- **Game, Haiku, second try**: the words lie on top of the cover picture.
- **Quiz, Terra, second try**: the quiz is right, but Terra told the teacher of a "Check" button near the edge of each page. There is no such button.
  Our guide's `check-fit.mjs` had complained of the title, "Check Your Understanding".
- **Quiz, Haiku, first try**: the quiz is right, but Haiku told the teacher to play it in the Edit tab. A click on an answer there changes which one
  counts as right.

### Each try

| Model | Id | Paid by | Job | Score | Minutes | Cents |
| --- | --- | --- | --- | --- | --- | --- |
| Sonnet | `claude-sonnet-5-6` | Claude plan | landscape | good, good | 1.3, 1.5 | 24, 24 |
| | | | quiz | good, good | 1.2, 1.3 | 19, 16 |
| | | | game | good, good | 3.3, 2.5 | 57, 34 |
| Sol | `gpt-6.2-sol` | ChatGPT Plus | landscape | good, good | 5.2, 3.6 | 48, 29 |
| | | | quiz | good, good | 2.3, 4.0 | 19, 35 |
| | | | game | good, good | 4.8, 4.0 | 39, 33 |
| Helium | `gemini-helium` | Google's free plan, OpenRouter | landscape | good, good | 4.7, 3.7 | 21, 28 |
| | `google/gemini-helium` | OpenRouter | quiz | good | 1.8 | 29 |
| | | | game | good, with only one word | 1.7 | 25 |
| Kimi | `moonshotai/kimi-k3.2-flash` | OpenRouter | landscape | poor, good, good | 1.9, 4.5, 4.5 | 2, 4, 5 |
| | | | quiz | good, good | 2.2, 2.1 | 2, 2 |
| | | | game | good, good | 8.2, 9.4 | 9, 12 |
| Terra | `gpt-6.1-terra` | ChatGPT Plus | landscape | poor, poor | 2.7, 8.4 | 5, 6 |
| | | | quiz | good, poor | 8.8, 2.3 | 6, 7 |
| | | | game | failed, failed | 4.6, 2.5 | 11, 7 |
| Haiku | `claude-haiku-5-5` | Claude plan | landscape | poor, poor | 0.6, 2.1 | 0.5, 1 |
| | | | quiz | poor, good, good | 1.1, 1.3, 1.7 | 1, 2, 2 |
| | | | game | failed, poor | 1.3, 3.1 | 2, 4 |

The earlier jobs, one try each: Sonnet did all six well. Haiku did four well, had the word list of the practice book at the very edge of
the page, and drew the tail of a bubble over the face. Kimi did the four that it was given well: the question, the small change, the blank strips and the French quiz.

## What decides, and what does not

- **Do not offer Terra.** It was good in one of six tries, and all of the others had to do with faults of our guide, so it is worth another try when
  those are fixed.
- **Offer** Sonnet, Sol and Helium, and Kimi as the choice for little money. Tell people that Kimi takes about ten minutes for a game.
- **Haiku is out.** John decided on 2026-12-26 that it does not follow instructions well enough. It is not in `models.json`, and is not to be
  tried again without his word.
- **The speech bubbles never decide.** They depend on seeing where a mouth is, which is much harder than the rest, and few people need them. The right
  rule is that a tail points at the mouth and stops clear of the face.
- **The account decides which models there are.** On the same day, one ChatGPT account had only GPT-6-Luna and GPT-5.6-Luna to choose from in Codex, and
  after a new sign-in there were Sol, Terra and Astra. Bloom must not promise a model by the name of the program.
- **Google's free plan is small**: one landscape book took 10 percent of the week. Its server also had no capacity for a while, which made up part of the minutes.
- **An AI looks for Bloom's source when it is near.** Kimi did, to find out how Bloom marks a right answer. So the trial Bloom runs from a folder of its
  own, and a run that finds the source does not count.
- **OpenRouter refuses a request when the key could not pay for the longest possible answer.** Helium was refused with more than 80 cents left. Leave
  a dollar of room for a model that is not cheap.

## Faults of the guide that the runs showed

Several models failed or lost time over the same things. None of these is fixed at commit `6f233e003c`.

1. **Landscape.** Nothing says that a page with the picture above the text must get the picture beside the text when it becomes wide, and that
   `Device16x9Landscape` is the size for phones. This cost five of the poor results.
2. **`tools/pages/add-page.mjs` gives some games no color theme**: Order Words, Drag Images to Targets, Drag Images to Shadows, Drag Letters
   to Targets and Custom Game. On Order Words, the buttons to check and to try again are then invisible. Bloom itself adds `game-theme-blue-on-white`.
3. **The same tool leaves the sentence of Order Words 90% wide** when it moves it to the right on a larger page, so the words run off the page.
4. **`format/games.md` does not warn that a click on a quiz's answers in the Edit tab changes which one is right.**
5. **It does not say to put the right answer in different places.** The quiz is not mixed for the reader, and Haiku, Kimi and Terra often had
   the right answer first on every page.
6. **It does not show the HTML of a quiz page with an answer filled in**, nor say that the class `correct-answer` is all that is stored and that empty
   answers may stay. Kimi went looking for exactly that in Bloom's code.
7. **It says little on pictures for a game**: cut the thing out of the story's pictures, and leave no large picture behind the words.
8. **`tools/snapshot/snapshot.mjs` and a comparison with a snapshot fail in Codex's sandbox**, because it may not write `index.lock`. The message says
   that another command is running and to delete the file, which is wrong there.
9. **`tools/pictures/check-fit.mjs` reports the title bar of Bloom's own games as too near the edge.** Kimi spent minutes on it, and Terra and Haiku passed the worry
   on to the teacher.
