---
name: picture-descriptions
description: "Write, find or tick off descriptions of pictures (alt text) in a Bloom book, for people who cannot see them."
---

# Picture descriptions

A description says in words what a picture shows, for people who cannot see it. It is text in the book that is never
printed on the page. The person types it in the Image Description Tool, and can record it with the Talking Book Tool.

## In the HTML

The description is a translation group with the class `bloom-imageDescription`, directly inside the canvas of its picture
(`bloom-canvas`, or `bloom-imageContainer` in older books), after the picture:

```html
<div class="bloom-canvas …">
  …the picture…
  <div class="bloom-translationGroup bloom-imageDescription bloom-trailingElement ImageDescriptionEdit-style">
    <div class="bloom-editable ImageDescriptionEdit-style bloom-content1 bloom-visibility-code-on" lang="tpi" contenteditable="true">
      <p>Wanpela dok i sindaun long rot.</p>
    </div>
  </div>
</div>
```

- **A missing description looks like one of two things**: there is no such group, because nobody opened the tool on that
  page, or the box of the book's first language is empty (`<p></p>`). A description in another language does not count
  for Bloom.
- **The cover's picture has one too.** Its boxes have `data-book="coverImageDescription"`, and the text is in the
  [data div](../../format/data-div.md) under that key. Change it there.
- Pictures that lie over another picture have no description of their own.
- `bloom-visibility-code-on` on such a box does not mean that a reader sees it on the page.

## "This image should not be described"

That is a tick in the Image Description Tool, for a picture that adds nothing to the text. In the HTML it is
**`aria-hidden="true"` on the canvas of the picture** (the `bloom-canvas` or `bloom-imageContainer`). Without the
attribute, nobody has ticked it, and on the cover the tick cannot be set. A picture without a description and with the tick is finished; one without either is
not.

A picture can have **both a description and the tick**. The description stays in the book. Bloom's Accessibility Checker
passes over the picture, and in an ePUB the description is not given to a screen reader as the text of the picture. The
option "Include image descriptions on page" for ePUBs, and the reading aloud of recorded descriptions on phones, do not
look at the tick. So ask the person which of the two they meant.

## Finding what is missing

`node <package>/tools/survey/whats-missing.mjs "<collection>"` lists pictures without a description, the ticks, pictures
with both, and descriptions without a recording. `extract-text.mjs` gives the descriptions themselves.
