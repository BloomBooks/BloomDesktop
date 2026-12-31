---
name: recordings
description: "Work with the voices, music and sounds of a talking book: replace, repair, make louder or copy recordings, change text that is recorded, add music or a sound to a page, find what is not recorded. Use when the person speaks of a recording, voice, narration, audio, noise or background music."
---

# Recordings

A talking book has recordings of its text. The sound files are in the book's `audio/` folder, and **the `id` of an
element is the name of its file**: the element with `id="i7e76"` and the class `audio-sentence` plays `audio/i7e76.mp3`
(or `.wav`). Nothing else joins them. If either changes alone, the recording is lost.

## Recorded sentence by sentence

Each sentence is a `<span class="audio-sentence">` with its own file.

```html
<div class="bloom-editable normal-style …" lang="en" data-audiorecordingmode="Sentence" contenteditable="true">
  <p><span id="i5b6e2efb-3940-473d-a24f-04687f3b0c84" class="audio-sentence"
        recordingmd5="11fb6b22b8ae9ae913b3a3b957699e0d" data-duration="2.31">The dog runs.</span>
     <span id="ae7eccac-8df1-4ed8-a886-386466e08591" class="audio-sentence"
        recordingmd5="f02ee3930973b7d273dbf3e086a42ab7" data-duration="1.78">He is fast.</span></p>
</div>
```

## Recorded as a whole box

The text box itself is the `audio-sentence`, with one file. When the user has split it, each sentence is a `<span
class="bloom-highlightSegment">`, and `data-audiorecordingendtimes` says where each one ends.

```html
<div class="bloom-editable normal-style audio-sentence bloom-postAudioSplit …" lang="en"
     id="i7e7604eb-571a-4683-b4c9-0736b0ada860" data-audiorecordingmode="TextBox"
     recordingmd5="…" data-duration="4.09" data-audiorecordingendtimes="2.310 4.050" contenteditable="true">
  <p><span id="d12d904c-…" class="bloom-highlightSegment">The dog runs.</span>
     <span id="cbbbc1c6-…" class="bloom-highlightSegment">He is fast.</span></p>
</div>
```

The ids of these spans name no files. In some old books the box is in `TextBox` mode, and the spans in it are
`audio-sentence` elements with a file each.

## The attributes

| Attribute | Meaning |
| --- | --- |
| `recordingmd5` | the MD5 of the text when it was recorded, so that Bloom can tell that the text has changed. Leave it alone; the value `undefined` means none |
| `data-duration` | the length of the recording in seconds. Bloom measures it when it is missing, **but does not correct a wrong one** |
| `data-audiorecordingendtimes` | the end of each segment, in seconds from the start, divided by spaces: one for each `bloom-highlightSegment` |
| `data-audiorecordingmode` | `Sentence` or `TextBox` |

The class and ids are there as soon as the user has opened the Talking Book tool. **So a sentence that is marked up is
not always recorded.** Look for its file. And a book whose whole story is recorded can have many marked sentences without
a file: hidden languages, credits, descriptions. The survey and the validator count the story that shows by itself.

## Files

- Bloom records `.wav` files and makes an `.mp3` from each when it publishes. A folder may have both.
- When it publishes, Bloom makes the `.mp3` again if the `.wav` is **newer**. So when you replace a recording, replace
  or delete the `.wav` too. Otherwise the old voice can come back.
- An id starts with a letter: a GUID that starts with a digit gets an `i` in front.
- Bloom deletes a file in `audio/` whose id is on no element. Keep originals outside the book.

## Replacing a voice

If the new recording has the same words at the same times, as a voice changer makes, write the new file under **the same
name** and change nothing in the HTML. If its length is different:

- remove `data-duration` from the element (Bloom measures it again)
- for a whole box that is split, work out new `data-audiorecordingendtimes`; or remove the attribute,
  `bloom-postAudioSplit` and the `bloom-highlightSegment` spans, and tell the user that the box highlights as a whole
  now

Bloom does not mark who is speaking. Find a character's sentences from the story and the punctuation, and let the user
check the list before you change any.

## Changing recorded text

- **A small change** (spelling, a comma): change the text inside the span, and leave the span, its `id` and
  `recordingmd5`. The recording still plays. The validator then lists the sentence under `audio/text-changed`, and the
  user decides whether to record it again. When the user opens the Talking Book tool there, Bloom divides the text
  again, and keeps the ids by their order.
- **A sentence added**: leave it without a span. The Talking Book tool marks it up.
- **A sentence removed**: remove its span and its text together. In a split whole box, the recording still has it, so
  the times no longer fit. Tell the user.
- **A page or sentence copied**: every `audio-sentence` gets a new id, and a copy of its file under the new name. If two
  sentences on content pages have the same id, Bloom changes one and shows the user a message that the recordings had a
  problem.

The title on the cover, on the title page and in the data div is one text with one recording. There the same id in
several places is right.

## Music and sound effects

- `data-backgroundaudio="tune.mp3"` on a **page** plays music from that page on, until another page has the attribute.
  `none` stops it, and so does an empty value. `data-backgroundaudiovolume` is a number up to 1. The file is in
  `audio/`. Music needs a Pro subscription. Without one, Bloom takes the music out of the published book, except in a
  translation or other book made from somebody's book.
- For front and back matter, the attributes are also kept in the data div. See `data-xmatter-page` in
  [data-div.md](../../format/data-div.md).
- `data-sound` on an element of an activity or canvas, and `data-correct-sound` and `data-wrong-sound` on an activity
  page, name sound effects in `audio/`.

## Working with the sound itself

- **You cannot hear.** You can measure length, loudness and silence. Whether a word is said right, or the voice suits,
  the person must judge. Make it easy: a web page in your work folder with the text of each sentence and two play
  buttons, old and new.
- **Keep the originals outside the collection**, with the same file names. A voice cannot be recorded again when the
  speaker has gone home. The `.wav` is the better original.
- **Work from the original each time.** Every `.mp3` made from an `.mp3` loses a little.
- **Changed length** means changed marks in the page: see "Replacing a voice", above.
- **Uneven loudness** is what listeners complain of most, and bringing each recording to one level is the safest repair.
  Remove little noise: strong removal eats soft consonants, which matter to those who learn to read.
- **To make another voice say the same thing**, use a voice changer that works on the recording, such as ElevenLabs'
  Voice Changer. It keeps each sound, the tone and the timing. Text to speech reads the letters by the rules of some
  other language, and gets a local language wrong in ways that you cannot detect. Nobody has tried this with a Bloom
  book yet, so do one sentence first, let the person listen, and ask whether the speaker agrees.

Programs for this come with Bloom, beside `Bloom.exe` (`%LOCALAPPDATA%\Bloom\current`), and need no permission to use:

- **`ffmpeg.exe`**, a small one, changes loudness (`-af volume=6dB`), cuts and joins. It cannot write `.wav`, measure
  loudness or remove noise. The full program can (`loudnorm`, `afftdn`): ask the person, then `winget install
  Gyan.FFmpeg`.
- **A file named `.mp3` can hold another kind of sound.** Neither of these programs reads Opus, which `ffmpeg.exe` calls
  "no decoder found". Edge and Chrome do: `decodeAudioData` in a page that `tools/pictures/browser.mjs` opens.
- **`lame.exe`**: `lame --decode in.mp3 out.wav` gives plain sound that your own program can measure.
