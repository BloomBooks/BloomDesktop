# Pictures and sound

How pictures sit on a page is in [../format/canvas.md](../format/canvas.md), and how a recording belongs to its text in
[../format/talking-books.md](../format/talking-books.md).

## Changing a picture file

1. **Carry the credit over.** Bloom reads the artist, the copyright and the license from inside the picture file, and
   writes them over what the page says. If the new file has none, the artist's name disappears from the book. Most
   programs drop it, Bloom's `gm.exe` too when it writes a PNG or changes the type of a file. So run
   `tools/pictures/copy-credit.mjs <original> <new>` for each file, and at the end `check-credits.mjs`, because the
   comparison does not see inside the files.
2. **Give the new file a new name**, and change every place that names it: the page, and for the cover the data div too
   ([../format/data-div.md](../format/data-div.md)). Keep the original outside the collection if the person wants it.
   Bloom deletes a picture that no page uses.
3. **Keep the shape**, the ratio of width to height, and nothing on the page moves. For another shape, replace the whole
   frame and have Bloom finish the book: [what-bloom-does.md](what-bloom-does.md).
4. **Look at the license.** One with `-nd` (no derivatives) does not allow changed pictures to be shared, so tell the
   person.

A picture that is printed looks sharp from near by at 150 dots per inch, and well printed books use 300.
`list-pictures.mjs` gives the number for each picture on its page, and lists the places that still wait for a picture.

## Programs that come with Bloom

They are in the install folder, beside `Bloom.exe` (`%LOCALAPPDATA%\Bloom\current`). They cost nothing and need no
permission to use.

- **`gm\gm.exe`** (GraphicsMagick) resizes, crops, straightens (`-rotate 1.5`), changes light and color (`-normalize`),
  removes dots (`-despeckle`). It reads and writes PNG and JPEG. **It cannot open a path with letters such as ŋ, ɔ or
  Cyrillic ones**, which many book folders have. So copy the picture to a plain name in your work folder, run `gm`
  there, and copy the result back with Node.
- **`ffmpeg.exe`**, a small one, changes loudness (`-af volume=6dB`), cuts and joins. It cannot write `.wav`, measure
  loudness or remove noise. The full program can (`loudnorm`, `afftdn`): ask the person, then `winget install
  Gyan.FFmpeg`.
- **A file named `.mp3` can hold another kind of sound.** Neither of these programs reads Opus, which `ffmpeg.exe` calls
  "no decoder found". Edge and Chrome do: `decodeAudioData` in a page that `tools/pictures/browser.mjs` opens.
- **`lame.exe`**: `lame --decode in.mp3 out.wav` gives plain sound that your own program can measure.
- **`fonts\`** has Andika and other fonts that books name and the computer may lack. The page tools use them by
  themselves.

## Bloom's AI Image Editor

**When the person wants a picture drawn, redrawn, cleaned up or given another look, this is the way**, and not a program
of yours that changes its colors. Unless you have a tool that makes pictures, say at once that you cannot draw, and guide
them to this editor before you do anything else. If they have no account for it yet, tell them how to set it up.

Bloom 6.5 and later has it, and many people do not know it. Offer it also when they talk of poor scans, missing pictures,
or a picture that almost fits. The person selects a picture in the Edit tab, opens its menu and chooses **"Edit with
AI…"**. Among its tools:

- **Improve Quality** makes a picture sharp, clean and large enough for its page. This is the one for old scans.
- **Change Style** and **Coloring Book** redraw it. The style "Black & White for Printing" is for ordinary printers and
  copiers. **Create an Image**, **Custom Edit**, **Remove Object**, **Remove
  Background** and **Change Text** do what they say.

It needs a Bloom subscription of the Pro level or higher, and an account with credits at OpenRouter, from which each picture
is paid. The editor says when it is not connected, and has a box to paste the key from OpenRouter. You cannot see whether
that is done, so ask. It shows an estimate before each run, and can do several of a book's pictures in one run.

It is a window for a person, and no other program can start a run in it. Your part is around it: find the pictures that
need it, suggest the tool and the words to type, and check afterwards. Bloom keeps the OpenRouter key for its own use,
so do not look for it. If the person wants you to call a picture service yourself, they give you a key for that, and you
agree on a limit first.

**AI redraws; it does not repair.** Compare hands, faces, the number of people and things, clothes, letters in the
picture, and whether a character looks the same from page to page. For real people, places or cultures, the person must
judge.

**A scan of a whole page, with the words in it,** has no text for Bloom: nobody can search, translate, record or resize
it. The good result is a real page, with the words typed into a text box and the drawing alone as the picture. A speaker
of the language must check what you typed.

## Recordings

- **You cannot hear.** You can measure length, loudness and silence. Whether a word is said right, or the voice suits,
  the person must judge. Make it easy: a web page in your work folder with the text of each sentence and two play
  buttons, old and new.
- **A `.wav` may lie beside the `.mp3`.** Bloom records a `.wav` and makes the `.mp3` from it, again whenever the `.wav`
  is newer. So when you replace or change an `.mp3`, replace or take away its `.wav` too, or the old voice comes back
  when the book is published.
- **Keep the originals outside the collection**, with the same file names. A voice cannot be recorded again when the
  speaker has gone home. The `.wav` is the better original.
- **Work from the original each time.** Every `.mp3` made from an `.mp3` loses a little.
- **Changed length** means changed marks in the page: see "Replacing a voice" in
  [../format/talking-books.md](../format/talking-books.md).
- **Uneven loudness** is what listeners complain of most, and bringing each recording to one level is the safest repair.
  Remove little noise: strong removal eats soft consonants, which matter to those who learn to read.
- **To make another voice say the same thing**, use a voice changer that works on the recording, such as ElevenLabs'
  Voice Changer. It keeps each sound, the tone and the timing. Text to speech reads the letters by the rules of some
  other language, and gets a local language wrong in ways that you cannot detect. Nobody has tried this with a Bloom
  book yet, so do one sentence first, let the person listen, and ask whether the speaker agrees.
