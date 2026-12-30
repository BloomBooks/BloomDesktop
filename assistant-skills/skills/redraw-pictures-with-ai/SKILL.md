---
name: redraw-pictures-with-ai
description: "Have Bloom's AI Image Editor redraw, sharpen, clean up or restyle the pictures of a book: blurry pictures, poor scans, line drawings, a coloring book, taking something out of a picture. It costs the person money. Not for cropping or replacing a picture (pictures)."
---

# Bloom's AI Image Editor

**When the person wants a picture redrawn, cleaned up or given another look, this is the way**, and not a program of
yours that changes its colors. **You can run it yourself**, without its window:

```
node <package>/tools/bloom/bloom.mjs estimate-pictures "<book>" --tool change_style --set styleId=print-black-and-white
node <package>/tools/bloom/bloom.mjs make-pictures "<book>" --tool change_style --set styleId=print-black-and-white
node <package>/tools/bloom/bloom.mjs use-pictures "<book>" <result id>...
```

- **Estimate the whole job before you offer it**, which spends nothing. Say in one sentence that an AI does it, what comes
  out, and the price: "I can have an AI sharpen all 12 for about 74 US cents. Would you like that?" The person's own account
  pays, so wait for their yes, however small the amount. `make-pictures` refuses more than 1 US dollar unless you add `--max-cost <dollars>` with the amount that they
  agreed to. Do not split a job to stay below it.
- **`make-pictures` leaves the book as it is** and prints the file of each new picture. For more than a few pictures, make
  one first with `--picture <file>`, look at it beside the old one, and then make the others.
- **`use-pictures` puts them in**, on every page that shows the picture, and carries over the artist, the copyright and
  the license. So `copy-credit.mjs` is not needed. The old files go when nothing uses them, so
  `lock` the book and take a snapshot first, and `refresh` it afterward, as for any change. Do not lock it while the
  pictures are being made, because that can take many minutes.
- `picture-tools "<book>"` lists the tools, what each takes, all the styles with their ids, and the book's pictures. Pick a
  style by what the list says it is for. **For printing in black and white it is `print-black-and-white`**, and not the
  woodcut or the coloring book.
- **A picture is made at the size of its place on the page.** So set the page size, have Bloom `finish` the book, and only
  then make the pictures.
- **One with a license that has `-nd`** (no derivatives) may not be shared after a change, so tell the person.
- The details are in [tools/bloom/README.md](../../tools/bloom/README.md).

What you still cannot do is draw a picture from nothing (**Create an Image**), or use a tool that needs other pictures to
go by. For those, guide the person to the editor's window.

Many people do not know the editor. Offer it also when they talk of poor scans, missing pictures,
or a picture that almost fits. The person selects a picture in the Edit tab, opens its menu and chooses **"Edit with
AI…"**. Among its tools:

- **Improve Quality** makes a picture sharp, clean and large enough for its page. This is the one for old scans.
- **Change Style** and **Coloring Book** redraw it. The style "Black & White for Printing" is for ordinary printers and
  copiers. **Create an Image**, **Custom Edit**, **Remove Object**, **Remove
  Background** and **Change Text** do what they say.

It needs a Bloom subscription of the Pro level or higher, and an account with credits at OpenRouter, from which each picture
is paid. The estimate says whether the person has connected Bloom to that account. If not, they do it once:

- **In Bloom's Assistant panel**, say in one sentence what connecting is for, and what the pictures will cost. Then write this
  line and end your turn:

  `<!--connect:OpenRouter-->`

  The person sees a button there. It leads to Bloom's settings, with the steps to get a key and a place to paste it. Bloom tells
  you when they have connected. Only your latest message has the button, so if they ask you something first, answer and write
  the line again.
- **Anywhere else**, send them to the editor's window, which asks for the key, or to Settings > Advanced > Online services in
  the Collections tab.

**Never ask for the key in the chat**, and do not look for it: Bloom keeps it for its own use. If somebody pastes it into the
chat, do not repeat or use it. Tell them to delete that key at OpenRouter and to make a new one, for the settings. If the person
wants you to call another picture service, they give you a key for that, and you agree on a limit first.

**AI redraws; it does not repair.** Compare hands, faces, the number of people and things, clothes, letters in the
picture, and whether a character looks the same from page to page. For real people, places or cultures, the person must
judge.

**A scan of a whole page, with the words in it,** has no text for Bloom: nobody can search, translate, record or resize
it. The good result is a real page, with the words typed into a text box and the drawing alone as the picture. A speaker
of the language must check what you typed.
