# How well AI models do the Assistant's jobs

To run a model through the same jobs, start with [.claude/skills/evaluate-ai-models/SKILL.md](../../.claude/skills/evaluate-ai-models/SKILL.md).
What counts as good is in [criteria.md](../../.claude/skills/evaluate-ai-models/criteria.md), which was written before any run.

Not evaluated anymore: Claude Haiku 5.5 and GPT-6.1-Terra. John ruled them out on 2026-12-26.

## Points in the eight scored jobs, 26 December 2026

Guide at commit `6f233e003c`, one try for each job. A program gives 0 to 100 points (see "The scored jobs" in the SKILL.md). The cost is at
OpenRouter's list prices of that day, without the opening of the conversation.

| Model and thinking level | small-letter | which-lack | landscape-large | bigger-text | misspellings | easy-words | one-name | eight-pages | Typical minutes | Typical cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Opus 5.6, medium | 100 | 100 | 95 | 100 | 100 | 82 | 100 | 100 | 2.7 | 61 cents |
| Claude Sonnet 5.6, medium | 100 | 100 | 95 | 100 | 98 | 91 | 98 | 100 | 2.2 | 32 cents |

- **These jobs do not tell Opus and Sonnet apart.** The largest difference, in `easy-words`, is one try, and it goes the other way.
- **Their use is to try the cheap models**, which none of them has done yet.
- `library-books`, about Bloom Library, waits until an AI can search there. No model has done it.
- `misspellings` and `one-name` have been made harder once already, after Opus got 100 in both. It got 100 again. `misspellings` was taken out on
  27 December 2026, because it asked for what the Assistant now says that it cannot do: find misspellings in a language that it does not know.
- In `easy-words` both kept the rules on every page. The points are lost in what the story no longer tells.
- In `landscape-large` both lost 5 points because the new book has the same title inside as the first one.
- All eight jobs take 21 to 24 minutes for one model, and cost 5.50 dollars for Opus and 2.55 dollars for Sonnet, with the openings.

## Results of 26 December 2026

The book is "The Moon and the Cap". ✓ is good, ~ is poor, ✗ is failed, one mark for each try.

| Model, thinking level | Landscape ebook (basic) | Quiz (intermediate) | Drag and drop game (advanced) | Typical minutes | Typical cost |
| --- | --- | --- | --- | --- | --- |
| Claude Sonnet 5.6, medium | ✓ ✓ | ✓ ✓ | ✓ ✓ | 1.4 | 24 cents |
| GPT-6.2-Sol, medium | ✓ ✓ | ✓ ✓ | ✓ ✓ | 4 | 34 cents |
| Gemini Helium, medium | ✓ ✓ | ✓ | ✓ | 3 | 26 cents |
| Kimi K3.2 Flash, medium | ~ ✓ ✓ ✓ | ✓ ✓ | ✓ ✓ | 4.5 | 5 cents |
| OpenRouter Auto among these four (picked: GPT-6.2-Sol, medium to xhigh) | | ✓ | | 3 | 23 cents |

The cost is what the tokens of the job cost at OpenRouter's list prices of that day. The times are rough, since other work ran on the computer.

The one poor result: Kimi only changed the size of the pages, so that each picture was a small stamp above the text. The good ones put the picture
beside the text.

### Each try

| Model, thinking level | Id | Paid by | Guide | Job | Score | Minutes | Cents |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Sonnet, medium | `claude-sonnet-5-6` | Claude plan | `6f233e003c` | landscape | good, good | 1.3, 1.5 | 24, 24 |
| | | | | quiz | good, good | 1.2, 1.3 | 19, 16 |
| | | | | game | good, good | 3.3, 2.5 | 57, 34 |
| Sol, medium | `gpt-6.2-sol` | ChatGPT Plus | `6f233e003c` | landscape | good, good | 5.2, 3.6 | 48, 29 |
| | | | | quiz | good, good | 2.3, 4.0 | 19, 35 |
| | | | | game | good, good | 4.8, 4.0 | 39, 33 |
| Helium, medium | `gemini-helium` | Google's free plan | `6f233e003c` | landscape | good | 4.7 | 21 |
| | `google/gemini-helium` | OpenRouter | `6f233e003c` | landscape | good | 3.7 | 28 |
| | | | | quiz | good | 1.8 | 29 |
| | | | | game | good, with only one word | 1.7 | 25 |
| Kimi, medium | `moonshotai/kimi-k3.2-flash` | OpenRouter | `6f233e003c` | landscape | poor, good, good | 1.9, 4.5, 4.5 | 2, 4, 5 |
| | | | | quiz | good, good | 2.2, 2.1 | 2, 2 |
| | | | | game | good, good | 8.2, 9.4 | 9, 12 |
| | | | `5431038ede` | landscape | good | 5.0 | 5 |
| Auto, picked Sol at medium, high and xhigh | `openrouter/auto` | OpenRouter | `5431038ede` | quiz | good | 2.8, without 4 minutes of waiting for credit | 23 |

With the guide at `6f233e003c`, a conversation began with a reading of the guide before the person asked for anything. That is not in these numbers: it cost
under 1 cent for Kimi, 3 for Sol, 4 for Helium and up to 11 for Sonnet. Since `868f1bf125` the AI reads the guide with the first request, so the numbers of
`5431038ede` have it.

The earlier jobs, one try each at medium: Sonnet did all six well. Kimi did the four that it was given well: the question, the small change, the blank strips
and the French quiz.

## What decides, and what does not

- **Offer** Sonnet, Sol and Helium, and Kimi as the choice for little money, each at medium. Tell people that Kimi takes about ten minutes for a game.
- **The speech bubbles never decide.** They depend on seeing where a mouth is, which is much harder than the rest, and few people need them. The right
  rule is that a tail points at the mouth and stops clear of the face.
- **The account decides which models there are.** On the same day, one ChatGPT account had only GPT-6-Luna and GPT-5.6-Luna to choose from in Codex, and
  after a new sign-in there were Sol, Terra and Astra. Bloom must not promise a model by the name of the program.
- **Google's free plan is small**: one landscape book took 10 percent of the week. Its server also had no capacity for a while, which made up part of the minutes.
- **An AI looks for Bloom's source when it is near.** Kimi did, to find out how Bloom marks a right answer. So the trial Bloom runs from a folder of its
  own, and a run that finds the source does not count.
- **OpenRouter refuses a request when the key or the account could not pay for the longest possible answer.** Helium was refused with more than 80 cents left,
  and the Auto Router's requests had to wait two minutes several times. A person with little credit left will meet this in Bloom too.
- **OpenRouter's Auto Router saves nothing so far.** It picks a model and a thinking level for each request, and takes our level only as a hint. Free to choose, it
  took DeepSeek V4.1 Flash and then GPT-6.1-Terra, both at high. Among the four models above it took Sol for the whole quiz, for 23 cents, and with
  its cost set to "low" it began with Sonnet. It never took Kimi. Bloom could only limit its choice with a relay such as `relay.mjs`, or the person in the settings of
  their account, because Codex cannot send the list of models.

## Faults of the guide that the runs showed

Several models failed or lost time over the same things at `6f233e003c`. The guide has been corrected since for these:

1. **Landscape**: a page with the picture above the text must get the picture beside the text when it becomes wide.
2. **`tools/pages/add-page.mjs` gave some games no color theme**, so that on Order Words the buttons to check and to try again could not be seen.
3. **A click on a quiz's answers in the Edit tab changes which one is right**, so a quiz is only tried in the preview.
4. **`format/games.md` did not show a quiz page with its answers filled in.** Kimi went looking for that in Bloom's code.
5. **The sentence of Order Words ran off a larger page**, because `add-page.mjs` left it 90% wide when it moved it to the right.
6. **Nothing said to put the right answer in different places.** The quiz is not mixed for the reader, and Kimi often had it first on every page.
7. **Nothing said that a quiz has no "Check" button.** One model told the teacher of one.
8. **`tools/pictures/check-fit.mjs` reported the title of Bloom's own games and quizzes** as too near the edge. Models spent minutes on it.
9. **`tools/snapshot/snapshot.mjs` could fail in Codex's sandbox**, which does not let it write `index.lock`, with a message that was wrong there.

Look whether this is still true before you work on it:

10. `format/games.md` says little on pictures for a game: cut the thing out of the story's pictures, and leave no large picture behind the words.
