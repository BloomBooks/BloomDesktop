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
| Pictures without a description | A tick can say that none is needed: [../format/picture-descriptions.md](../format/picture-descriptions.md) |
| Pictures without artist, copyright or license | Bloom takes these from inside the picture file: [pictures-and-sound.md](pictures-and-sound.md) |
| Pictures with a stricter license than the book | For example `cc-by-nc` pictures in a `cc-by` book. Only the person can settle it |
| A place that still waits for a picture, a blank page | Bloom leaves a page without any content out when it publishes, without a word |
| No topic, no summary | People find a book on bloomlibrary.org by its topic. The summary is `summary` in `meta.json` |
| No title, no copyright | The "Web" page of the Publish tab does not upload such a book |

What the tool cannot tell:

- **Whether text fits and looks right**: [looking-at-pages.md](looking-at-pages.md).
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
