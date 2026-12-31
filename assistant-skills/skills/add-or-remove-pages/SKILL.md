---
name: add-or-remove-pages
description: "Add, copy, move or delete pages of a Bloom book, also a page of questions, a video page, a page from Bloom's templates or from another book. For what goes into a game or quiz page, use games."
---

# Adding, copying and deleting a page

## Adding a page

The easiest good start is a **copy of a page of the same book** that has the layout you want. It has the right size, the
right languages and the markup of the book's own version of Bloom. If the book has none, look for one in the other books
of the collection, since a page of questions may be there already. Then change these things in the copy:

1. **`id` of the page**: a new GUID.
2. **`id` of every `<img>`, `<p>` and `<textarea>`**: a new GUID, or remove the attribute. If two are the same, Bloom
   refuses the book.
3. **Recordings**: remove them from text that you replace. Take off the `<span class="audio-sentence">` wrappers, and
   remove `id`, `audio-sentence`, `bloom-postAudioSplit`, `recordingmd5`, `data-audiorecordingmode`,
   `data-audiorecordingendtimes` and `data-duration` from the text boxes. If you keep the text and its recording, give
   each id a new value and copy the audio file to match. Look at every
   language in every box, and at the picture descriptions: they hold the old page's text too.
4. **`data-pagelineage`**: add `;` and the old page's id at the end.
5. **`data-page`**: empty.
6. **The text**, in every language. See below.
7. **The pictures**: change the `src`, and remove `data-copyright`, `data-creator` and `data-license`. Bloom reads them
   from the new file. For no picture, use `src="placeHolder.png"`.
8. **Music**: remove `data-backgroundaudio` if the new page should not start it again.

Put the new page after the end tag of the page that it follows, as a direct child of `<body>`. An added page goes
**after the front matter and before the back matter**: never before the last page with `bloom-frontMatter`, or after the
first one with `bloom-backMatter`. A page with questions for readers belongs after the last content page.

Keep the classes `bloom-page`, `numberedPage`, `customPage` and the page size. Leave out the `side-…` class and
`data-page-number`, or let them be wrong: Bloom sets them, on this page and on all those after it. Until then, a picture
of the page shows its number missing or in the wrong place.

A book that is printed as a booklet is folded from sheets of four pages, so one more page can add blank ones. Mention
it.

## A page from Bloom's template books

`node <package>/tools/pages/add-page.mjs "<book>" "Just Video" --after 7 --write` adds what "Add Page" in Bloom adds, with the
styles, stylesheets, pictures and sounds that the page needs. `--list` names the pages: picture and text in other
arrangements, video, games, quizzes, tables of contents. Then change the texts and pictures in it. Copy no page out of
Bloom's folder by hand, because a page without its stylesheet looks right in the file and wrong to a reader.

- **A video**: copy it to `video/<new GUID>.mp4` (H.264). In the `.bloom-videoContainer` of the page, take off the class
  `bloom-noVideoSelected` and put `<video><source src="video/<name>.mp4"></source></video>`. Large videos should be made smaller first; Bloom
  does that only to those that the person imports.
- **"Translation Instructions"** is a page for translators that shows only in Bloom's Edit tab. Its text goes in the box
  with `lang="*"`.

## A page of text, from nothing

If no page of the book suits, this is Bloom's own "Just Text" page. Use the size class that the other pages have.

```html
<div class="bloom-page numberedPage customPage A5Portrait" data-page="" id="NEW-GUID"
     data-pagelineage="a31c38d8-c1cb-4eb9-951b-d2840f6a8bdb" lang="">
  <div class="pageLabel" lang="en" data-i18n="TemplateBooks.PageLabel.Just Text">Just Text</div>
  <div class="pageDescription" lang="en"></div>
  <div class="marginBox">
    <div class="split-pane-component-inner">
      <div class="bloom-translationGroup bloom-trailingElement normal-style" data-default-languages="auto">
        <div class="bloom-editable normal-style" lang="tpi" contenteditable="true">
          <p>First question?</p>
          <p>Second question?</p>
        </div>
        <div class="bloom-editable normal-style" lang="z" contenteditable="true"><p></p></div>
      </div>
    </div>
  </div>
</div>
```

Here `tpi` stands for the book's own language. Bloom adds the classes that make the box visible
(`bloom-visibility-code-on` and those that start with `bloom-content`) when it brings the book up to date, and takes off
any that you add. So leave them out. Until then the page looks blank in a picture of the file, and **`check-fit.mjs` finds
no words on it and nothing wrong**. Give both `--show tpi`, or `--show tpi,fr` for two languages.

For a picture above text, take the split from the skill [page-layout](../page-layout/SKILL.md).

## Text in a language that the book does not show

A page shows only the book's own languages. Suppose that the book is in Tok Pisin (`tpi`), and the person wants a page
of questions in French. A box with `lang="fr"` in an ordinary group stays hidden. Choose by what the collection has:

| Situation | What to do |
| --- | --- |
| The book already shows French | An ordinary group with a box `lang="fr"` |
| French is the collection's second or third language | `data-default-languages="N1"` (second) or `"N2"` (third) on the group |
| French is neither, or only this one box is to show it | `data-default-languages="fr"` on the group |
| French should show through the whole book | The person turns it on with the language menu in the Edit tab |

With `N1`, Bloom shows only the second language on that page, and adds an empty box for the first. (Tried with Bloom
6.4.5.) The whole page:

```html
<div class="bloom-page numberedPage customPage A5Portrait" data-page="" id="NEW-GUID"
     data-pagelineage="a31c38d8-c1cb-4eb9-951b-d2840f6a8bdb" lang="">
  <div class="pageLabel" lang="en" data-i18n="TemplateBooks.PageLabel.Just Text">Just Text</div>
  <div class="pageDescription" lang="en"></div>
  <div class="marginBox">
    <div class="split-pane-component-inner">
      <div class="bloom-translationGroup bloom-trailingElement" data-default-languages="N1">
        <div class="bloom-editable Questions-style" lang="fr" contenteditable="true">
          <p>Où va le chien ?</p>
        </div>
        <div class="bloom-editable Questions-style" lang="z" contenteditable="true"><p></p></div>
      </div>
    </div>
  </div>
</div>
```

Do not put French text into the box of the local language to make it show. It would be listed, sorted and read aloud as
that language.

**Publishing drops the page when its language is not chosen for publishing**, and Bloom says nothing. With `"fr": "ExcludeByDefault"`
under `bloomLibrary.textLangs` in `publish-settings.json`, the page was missing from the published book, and with `Include` it
came back. The person ticks French in the Publish tab. `tools/bloom/bloom.mjs check` says which pages a reader gets, and
"Why Bloom leaves a page out" in the skill [check-before-publishing](../check-before-publishing/SKILL.md#why-bloom-leaves-a-page-out) has the other reasons.

**The size of the text** may differ from the story's, because questions for a teacher or an older reader can be smaller
than the words of a book for beginners. Give them a style of their own, with its rule in
`userModifiedStyles`.

## Copying a page inside the book

As above, but keep the text, and give every recorded sentence a new id with a copy of its audio file. "Duplicate Page"
in Bloom does this without mistakes.

## Copying a page from another book

Also copy its pictures, recordings and videos (watch for a different file with the same name), and the rules in
`userModifiedStyles` for the styles it uses, if this book lacks them. Change the size class to this book's.

## Deleting a page

Remove the page's whole `<div>`. Leave its files, because Bloom deletes files that nothing uses. Check that no link
(`href="#<id>"`) leads to it, and do not delete front or back matter, which Bloom puts back.

## After any of these

Run the validator. `page/unique-id`, `structure/unique-ids` and `audio/unique-id` catch a copied id.
