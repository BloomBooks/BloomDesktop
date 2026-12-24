# Adding, copying and deleting a page

## Adding a page

The easiest good start is a **copy of a page of the same book** that has the layout you want. It has the right
size, the right languages and the markup of the book's own version of Bloom. Then change these things in the
copy:

1. **`id` of the page**: a new GUID.
2. **`id` of every `<img>`, `<p>` and `<textarea>`**: a new GUID, or remove the attribute. If two are the same,
   Bloom refuses the book.
3. **Recordings**: remove them from text that you replace. Take off the `<span class="audio-sentence">` wrappers,
   and remove `id`, `audio-sentence`, `bloom-postAudioSplit`, `recordingmd5`, `data-audiorecordingmode`,
   `data-audiorecordingendtimes` and `data-duration` from the text boxes. If you keep the text and its recording,
   give each id a new value and copy the audio file to match. See [talking-books.md](talking-books.md).
4. **`data-pagelineage`**: add `;` and the old page's id at the end.
5. **`data-page`**: empty.
6. **The text**, in every language. See below.
7. **The pictures**: change the `src`, and remove `data-copyright`, `data-creator` and `data-license`. Bloom reads
   them from the new file. For no picture, use `src="placeHolder.png"`.
8. **Music**: remove `data-backgroundaudio` if the new page should not start it again.

Put the new page after the end tag of the page that it follows, as a direct child of `<body>`. An added page
goes **after the front matter and before the back matter**: never before the last page with
`bloom-frontMatter`, or after the first one with `bloom-backMatter`. A page with questions for readers belongs
after the last content page.

Keep the classes `bloom-page`, `numberedPage`, `customPage` and the page size. Leave out the `side-…` class
and `data-page-number`, or let them be wrong: Bloom sets them, on this page and on all those after it.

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
        <div class="bloom-editable normal-style bloom-content1 bloom-visibility-code-on" lang="tpi" contenteditable="true">
          <p>First question?</p>
          <p>Second question?</p>
        </div>
        <div class="bloom-editable normal-style" lang="z" contenteditable="true"><p></p></div>
      </div>
    </div>
  </div>
</div>
```

For a picture above text, take the split from [origami.md](origami.md).

## Text in a language that the book does not show

A page shows only the book's own languages. Suppose that the book is in Tok Pisin (`tpi`), and the user wants a
page of questions in French. A box with `lang="fr"` in an ordinary group stays hidden, because French is not one of
the book's languages. The language classes will not help, because Bloom works them out again. There are three ways:

- **`data-default-languages="fr"` on the group**. A language code there means "always show this language". This fits
  a single page in another language. Bloom's source accepts it, and Bloom's Template Starter uses it. We have not
  tried how the Edit tab treats such a box.
- **`data-default-languages="N1"`** (or `N2`), if the language is the collection's second (or third) one. Bloom uses
  these itself on pages with a different language above and below the picture, so this is the best way when it fits.
- **Make French one of the book's languages**. Then it shows on every page that has French text. The user does this
  with the language menu in the Edit tab.

See [translation-groups.md](translation-groups.md). Afterwards, look at the page in Bloom.

## Copying a page inside the book

As above, but keep the text, and give every recorded sentence a new id with a copy of its audio file.
"Duplicate Page" in Bloom does this without mistakes.

## Copying a page from another book

Also copy its pictures, recordings and videos (watch for a different file with the same name), and the rules in
`userModifiedStyles` for the styles it uses, if this book lacks them. Change the size class to this book's.

## Deleting a page

Remove the page's whole `<div>`. Leave its files: Bloom deletes files that nothing uses. Check that no link
(`href="#<id>"`) leads to it, and do not delete front or back matter, which Bloom puts back.

## After any of these

Run the validator. `page/unique-id`, `structure/unique-ids` and `audio/unique-id` catch a copied id.

For maintainers: `Book.InsertPageAfter`, `BookStarter.SetupPage`, `SetupIdAndLineage` and `UniqueifyIds`.
