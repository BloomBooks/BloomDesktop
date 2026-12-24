# Recordings

For talking books: cleaning up sound, replacing a voice, checking what is recorded. How a recording belongs to its text is in `format/talking-books.md`. In short: the
`id` of a sentence, or of a whole text box, is the name of its sound file.

> **What nobody has tried yet.** The voice changer below, and putting its results into a book, are written from ElevenLabs' documentation and Bloom's source. No
> voice was changed to test this page, because that costs money. So be extra careful with the first recording.

## You cannot hear

You can measure a recording: its length, its loudness, whether it is silent. You cannot tell whether it sounds like a little girl, or whether a
word is said right. So the person must listen, and your work is to make that easy: a few recordings at a time, named by page and sentence, old and new next to each other. A
simple web page in your work folder, with the text and two play buttons for each sentence, works well.

## Changing the voice of a character

"The voice for Myra is supposed to be a little girl, but it sounds like an adult woman."

**Use a voice changer that works on the recording, not text to speech.** A voice changer keeps what the speaker did (each sound, the tone, the pace, the feeling) and
changes only who seems to be speaking. Text to speech reads the letters by itself, and for a local language it has never heard the language: it
guesses with the rules of another one, and may be wrong in ways that you cannot detect. Tone languages suffer most. A voice changer also keeps the timing, so
the highlighting of words still fits.

1. **Find Myra's sentences.** Bloom does not record who speaks. Go by the story: quotation marks, dashes, "Myra said". Show the person the list with page numbers, and let
   them correct it.
2. **See how the box was recorded.** When each sentence has its own file, you change just hers. When a whole box is one file, the narrator and Myra are in it together, and
   changing the file changes both. Then cut the file at the times in `data-audiorecordingendtimes`, change her part and join it again at the same length, or
   ask the person to record that box sentence by sentence.
3. **Ask before any cost**, and choose the voice with one sentence. Offer two or three voices. Say what the whole job costs once you know from the first.
   Mention that the recordings are sent to that company, and ask whether the speaker agrees to have their voice changed.
4. **Change the rest, and listen again** to all of them, not to a sample: the person can do it in minutes, and one spoiled word is found by ear only.

With ElevenLabs this is the Voice Changer: `POST https://api.elevenlabs.io/v1/voice-changer/{voice_id}` with the sound file, and a `model_id` whose entry in `/v1/models` has
`can_do_voice_conversion`. Setting `remove_background_noise` cleans it at the same time. Read their current documentation first, since such details change. The person's key is
like a password: keep it out of files, messages and command lines that get saved, and use it only for this.

## Putting a new recording in the book

- **Same words, same length: use the same file name** and change nothing in the page. If the new length differs by more than a few hundredths of a second, follow "Replacing a
  voice" in `format/talking-books.md`: Bloom does not correct a wrong length by itself.
- **There may be a `.wav` as well as an `.mp3`.** Bloom records a `.wav` and makes the `.mp3` from it. If a `.wav` is newer than its `.mp3`, Bloom makes the `.mp3`
  again when it publishes, **and the old voice is back**. So take the old `.wav` out of the book, or replace it too. If you have only a new `.mp3`, that is enough.
- **Keep the originals outside the collection**, in a folder named for the book, with the same file names. Bloom deletes files in `audio/` that nothing uses, so an
  `original-….mp3` there will vanish. If a `.wav` exists, it is the better original. Tell the person where they are: a voice cannot be recorded again if
  the speaker has gone home.
- The title may be recorded once and used on the cover and the title page. It is one file.

## Noise and loudness

Common complaints: some pages are much louder than others, there is hiss or a rooster, or a long silence before the first word.

- **Even loudness** is the safest repair and the one that listeners notice most. Measure all the recordings, then bring them to one level: one amount for each recording, so
  that a whisper stays softer than a shout within it. Leave room at the top, or loud sounds crackle.
- **Noise**: remove little. Strong noise removal makes voices sound as if under water, and eats soft consonants, which matter for learning to read. Try one, and let the person listen.
- **Silence at the start or end**: cutting it changes the length and all the times after it. Do it only for files with a single sentence, or correct the times.
- Work from the original each time. Every new `.mp3` made from an `.mp3` loses a little.

**Tools.** Beside `Bloom.exe` in the install folder there are `lame.exe` and a small `ffmpeg.exe`. With `lame --decode in.mp3 out.wav` you get plain sound that a short program can measure.
This `ffmpeg` can change loudness (`-af volume=6dB`), cut and join, but it cannot write `.wav`, measure loudness or remove noise. For those you need the full ffmpeg:
ask the person first, then `winget install Gyan.FFmpeg`. Its `loudnorm` and `afftdn` do both jobs.

## Finding what is missing

This costs nothing and people are glad of it. For each text that shows, ask: is there a sound file for it? Is the file longer than a moment? Has the text changed since? The validator lists
`audio/file-missing` and `audio/text-changed`. A sentence that is marked up without a file may never have been recorded, so say "has no recording", not "lost its recording".

## Before you call it done

- The comparison shows changed recordings for the sentences on the list, and for no others, and no changed text.
- Each replaced sentence has no old `.wav` beside it.
- The lengths match, or the lengths and times in the page were corrected.
- The person listened to the changed pages in Bloom, where the highlighting shows too.
