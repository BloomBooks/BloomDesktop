# Generating a picture for a new game

For a game that you write from nothing. A conversion uses the original's own pictures, and makes none.

`node genImage.mjs <out.png> "<prompt>" [ref ...]` sends the prompt and the reference pictures
(for the style) to OpenRouter, model `google/gemini-nano-banana-3` (about 4 US cents a picture).
John permits this key, and his Codex subscription, for new pictures. Nobody has yet worked out how to make pictures with Codex. It reads the key `OPENROUTER_IMAGES` from the Windows User environment through PowerShell and never
prints it. Give one of the book's illustrations as the reference, say "same illustration style as
the attached picture", ask for a plain white background and no text, and pick colours that
contrast with what will sit on it. Look at the result and regenerate when it is poor. Then cut the
background: `magick in.png -alpha set -fuzz 6% -fill none -draw "color 0,0 floodfill" ... -trim
+repage out.png` (flood from each corner). Write no copyright, licence
or credit into it, and say in your report which pictures were generated and with what. Generate one
object first, and give it as the style of the rest. Draw words, letters and numbers with code, and
never generate a hand that shows a sign. For a character from the book (Mouse), crop it from
one of the book's pictures and ask for "the mouse in the attached picture exactly as it is drawn
... remove everything else, plain pure white background": the result keeps the book's drawing. A
new scene matches better when the prompt names one book picture as the page to imitate ("a new
page for the same picture book ... flat collage shapes, no realistic detail"). After the flood
fill, look for white enclosed by the drawing (inside a curled tail) and flood it too. Three independent generations can run at once (`&`
and `wait`); a clear prompt usually succeeds the first time.
