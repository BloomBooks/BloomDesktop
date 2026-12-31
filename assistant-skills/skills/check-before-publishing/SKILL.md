---
name: check-before-publishing
description: "Find what is missing or unfinished in Bloom books, and what readers would get: pages or languages left out when Bloom publishes, missing recordings, credits or topic, the Accessibility Checker. Use before a book is published, shared or uploaded, or when a page does not show on a phone."
---

# What a reader would miss in a book

Read this when the person asks what is unfinished or missing, and before a book is published or uploaded.

```
node <package>/tools/survey/whats-missing.mjs "<collection>"                     page by page, on the screen
node <package>/tools/survey/whats-missing.mjs "<collection>" --out missing.xlsx  a row for each, to work on
```

It lists what the files do not have. It states facts, and the person knows which of them are mistakes.

| What readers trip over | Good to know |
| --- | --- |
| Story text without a recording | It matters in a book that has recordings. Hidden languages, credits and picture descriptions are often left without on purpose, so the tool counts the story in the languages that show |
| Pictures without a description | A tick in the Image Description Tool can say that none is needed |
| Pictures without artist, copyright or license | Bloom takes these from inside the picture file. `tools/pictures/copy-credit.mjs` puts them there |
| Pictures with a stricter license than the book | For example `cc-by-nc` pictures in a `cc-by` book. Only the person can settle it |
| A place that still waits for a picture, a blank page | Bloom leaves a page without any content out when it publishes, without a word |
| No topic, no summary | People find a book on bloomlibrary.org by its topic. The summary is `summary` in `meta.json` |
| No title, no copyright | The "Web" page of the Publish tab does not upload such a book |

What the tool cannot tell:

- **Whether text fits and looks right**: [looking-at-pages.md](../../core/looking-at-pages.md).
- **Whether a page would be published**: `bloom.mjs check`.
- **Whether a recording is silent, or says something else than the text.** `audio/text-changed` in the validator lists
  texts that changed after they were recorded. `lame --decode` gives you the sound to measure for silence.
- **Whether a picture, a word or a description is the right one.** Look at the pages, and ask somebody who knows the
  language.

Copyright and license are statements that the person makes. Point out what is missing, and do not fill it in by guessing.

## Bloom's own check

Bloom has an **Accessibility Checker**, which a team can use to see that its work is done. It is in the Publish tab under
**ePUB**: the link "Accessibility Checker" in the group "Accessibility". On its page "Accessibility Checklist" it reports,
by the numbers printed on the pages:

- "Missing image description on page 5": no description in the book's first language, and not ticked as needing none.
- "Some text is missing a recording on page 5": text that shows, on the front and back pages too, without a sound file.
  It also counts text that was never marked up for recording.
- "Some text is missing a recording for an image description on page 5".

It says nothing about credits, topic, summary or blank pages.

## What a reader would get

Publishing works on a copy and leaves things out, without a word. `bloom.mjs check` publishes a temporary copy as Bloom would
for phones and bloomlibrary.org, and lists the pages and languages that come out.

**The languages** are chosen in `publish-settings.json`, under `bloomLibrary.textLangs`, for the website and for phones:
`Include` and `IncludeByDefault` are in, `Exclude` and `ExcludeByDefault` are out. The person ticks them under Text Languages in
the Publish tab. In the same way, `bloomLibrary.audioLangs` says which languages keep their recordings, and `bloomPUB.motion`
whether pictures move. The survey shows it.

### Why Bloom leaves a page out

- **The page has the class `bloom-noreader`**, as instructions to translators do.
- **It is an old question page** (class `questions`), and the collection has a Pro subscription or higher. Readers get its
  questions as a quiz.
- **It needs a higher subscription than the collection has.** Without a Pro subscription, a widget page is left out of every
  book. A game or a quiz page is left out too, but stays in a translation or another book made from somebody's book, which Bloom knows by
  the original copyright or license in it.
- **It cannot work where the book is published.** An ePUB and a video lose games, quizzes and widgets, and a PDF loses
  widgets. Phones and bloomlibrary.org can show every kind of page.
- **It has no text, picture or video.** A place that still waits for a picture does not count as a picture.
- **It has no picture or video, and its text is only in languages that are not ticked** under Text Languages. This happens
  easily to a page that you add in a second language.

Games, quizzes, widgets and pages with the class `bloom-force-publish` are never left out for being empty, and neither is any
page of a template.

**The Publish tab refuses a whole book** when the collection has no Pro subscription and a numbered page has a table, or anything on a
picture's canvas besides the main picture: a speech bubble, a caption, a second picture. Game and widget pages do not count for this. It does not refuse a
book made from somebody's book, as above. `bloom.mjs check` does not say that a book would be refused.

A book made from Bloom's Playground can use everything, whatever the subscription, and the Publish tab does not publish it.

## Which skill to open

| The person wants | Skill |
| --- | --- |
| to put books on bloomlibrary.org | [upload-to-bloom-library](../upload-to-bloom-library/SKILL.md) |
