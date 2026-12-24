# Pictures

For poor scans, black and white versions, replacing pictures, and everything about their credits. How pictures sit on a page is in `format/canvas.md`,
and what Bloom does with the files is in `format/book-folder.md`.

## Three rules for any change to a picture

1. **The credit is inside the picture file.** Bloom reads the copyright, the artist and the license from the file, and writes them over what the page says. If your new
   file has none, the artist's name disappears from the book. So carry it over, and check. A license with "no derivatives" (`-nd`) does
   not allow changed pictures to be shared: tell the person when you see one.
2. **Give the new file a new name**, change every place that names it, and keep the original outside the collection. Bloom deletes pictures that no page uses. The cover's
   picture is also named in the data div. The copy that you saved before the job has the originals too.
3. **Keep the shape**, the ratio of width to height. Then nothing on the page moves. Otherwise Bloom must lay out the page again.

## What you can do without cost: Bloom's own picture program

Bloom comes with GraphicsMagick: `gm\gm.exe`, beside `Bloom.exe` in the install folder. It resizes, crops, straightens, and changes light and color. Work on copies in
your work folder, look at the result, and only then put it in the book.

### Turning pictures black and white

We tried these on two pictures from real books:

| Picture | Command | Result |
| --- | --- | --- |
| Drawing with dark outlines, flat colors | `gm convert in.png -background white -flatten -colorspace GRAY -threshold "25%" out.png` | clean line art, white inside. Best for printing |
| The same | `gm convert in.png -colorspace GRAY -gamma 2.2 out.png` | light gray areas, soft outlines |
| Painted picture | `gm convert in.jpg -colorspace GRAY -gamma 2.2 -quality 90 out.jpg` | light, readable gray |
| Painted picture | with `-threshold` | useless: a few black patches |
| Any | only `-colorspace GRAY` | dark gray areas that swallow ink |

The right threshold depends on the drawing. Raise it when thin lines break, and lower it when dark colors fill in. **Two colors that a story depends on can become the same gray.**
Faces deserve a close look: with a threshold, dark skin can turn black or white.

### Keeping the credit

A JPEG made from a JPEG with `gm` keeps its credit. **A PNG made from a PNG loses it**, and so does a change from one type to the other. For PNG to PNG, put it back with this
(save it in your work folder; `node copy-credit.mjs original.png new.png`):

```js
import fs from "node:fs";
const [from, to] = process.argv.slice(2);
const chunks = (png) => {
    const list = [];
    for (let at = 8; at < png.length; ) {
        const end = at + 12 + png.readUInt32BE(at);
        list.push({ type: png.toString("latin1", at + 4, at + 8), bytes: png.subarray(at, end) });
        at = end;
    }
    return list;
};
const isCredit = (c) => c.type === "iTXt" && c.bytes.toString("latin1", 8, 25) === "XML:com.adobe.xmp";
const credit = chunks(fs.readFileSync(from)).filter(isCredit);
if (!credit.length) throw new Error(`${from} has no credit in it`);
const made = fs.readFileSync(to);
const [header, ...rest] = chunks(made).filter((c) => !isCredit(c));
const parts = [header, ...credit, ...rest].map((c) => c.bytes);
fs.writeFileSync(to, Buffer.concat([made.subarray(0, 8), ...parts]));
```

To see a file's credit, search it for the text between `<x:xmpmeta` and `</x:xmpmeta>`. Keep PNG as PNG and JPEG as JPEG, so that this works. If an original has no
credit in the file, the new one needs none: say so to the person, who can enter one in Bloom ("Edit image credits, copyright, & license" on the picture).

## Poor scans

Look first at what the scan is of, for the cure differs:

- **A picture that is only pale, yellowed or crooked.** Often `gm` is enough: `-normalize` stretches light and dark, `-despeckle` takes out dots,
  and `-rotate 1.5` straightens. Try it before anything that costs.
- **A small or blurred picture**, or one with stains and print dots. The AI Image Editor, below.
- **A whole page as one picture**, with the words in it. The words are not text for Bloom: they cannot be searched, translated, recorded or resized. The good result
  is a real page: the words typed into a text box, and the drawing alone as a picture. Propose that. You can read the words from the picture and type them, but
  have a speaker of the language check each one, above all with handwriting. Also ask whether they still have the original drawings: a new scan beats any repair.

## Bloom's AI Image Editor

Bloom 6.5 and later has one. The person selects a picture in the Edit tab, opens its menu and chooses **"Edit with AI…"**. Tell the person about it when they talk
of poor scans, missing pictures, or a picture that almost fits; they may not know that it is there. Among its tools:

- **Improve Quality**: makes a picture sharp, clean and large enough for its page. This is the one for old scans.
- **Change Style**, **Coloring Book**, for a black and white version. Newer versions have a style called "Black & White for Printing".
- **Create an Image**, **Custom Edit**, **Remove Object**, **Remove Background**, **Change Text**.

It needs a Bloom subscription of the Pro level or higher, and an account at OpenRouter, which the person pays for each picture. It shows an estimate of the cost before each run.

**What you can do with it, and what you cannot.** It is a window for a person. Bloom's source has no way for another program to start a run in it: its addresses inside
Bloom only open the window, pass files, and put the chosen results in the book. So your part is around it: find the pictures that need it, sort them by kind, suggest the tool
and the words to type, and check afterwards. The person clicks. Bloom keeps the OpenRouter key locked for its own use. Do not go looking for it. If the person wants
you to call a picture service yourself, they give you a key for that purpose, and you agree on a limit first.

**Costs.** Do one page first. Show it beside the original. Then say what the rest will cost, from what the first one really cost, and wait for a yes:
"That one cost 5 cents. The other 23 would be a little over a dollar. Shall I go on?" The editor can do several of a book's pictures in one run: the person ticks them.

**What to look for in the result.** AI redraws; it does not repair. Compare hands, faces, the number of people and things, clothes, letters in the picture, and
whether a character still looks the same from page to page. For pictures of real people, places or cultures, the person must judge.

## Before you call it done

- The comparison says that the pictures you meant changed, and **no copyright, artist or license did**.
- No page names a file that is not there: the validator checks.
- You looked at every changed picture at full size, not only on the page.
- The person knows where the originals are.
