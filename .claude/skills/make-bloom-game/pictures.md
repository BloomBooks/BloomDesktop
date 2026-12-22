# Generating a picture for a game

`node genImage.mjs <out.png> "<prompt>" [ref ...]` sends the prompt and the reference pictures
(for the style) to OpenRouter, model `google/gemini-nano-banana-3` (about 4 US cents a picture).
John permits this key, and his Codex subscription, for new pictures. Nobody has yet worked out how to make pictures with Codex. It reads the key `OPENROUTER_IMAGES` from the Windows User environment through PowerShell and never
prints it. Give one of the book's illustrations as the reference, say "same illustration style as
the attached picture", ask for a plain white background and no text, and pick colours that
contrast with what will sit on it. Look at the result and regenerate when it is poor. Then cut the
background: `magick in.png -alpha set -fuzz 6% -fill none -draw "color 0,0 floodfill" ... -trim
+repage out.png` (flood from each corner). Record copyright and licence the way Bloom reads them,
as XMP in the file (Bloom copies it into the img's `data-copyright`, `data-creator`,
`data-license` on save): copy the source picture's XMP and put it in a PNG iTXt chunk
`XML:com.adobe.xmp` (PIL `PngInfo.add_itxt`), with the creator saying it was AI-generated from the
book's art. The source XMP is UTF-8: decode it as UTF-8, or the © arrives as "Â©". Bloom reads the
file's XMP again each time the book opens. For a character from the book (Mouse), crop it from
one of the book's pictures and ask for "the mouse in the attached picture exactly as it is drawn
... remove everything else, plain pure white background": the result keeps the book's drawing. A
new scene matches better when the prompt names one book picture as the page to imitate ("a new
page for the same picture book ... flat collage shapes, no realistic detail"). After the flood
fill, look for white enclosed by the drawing (inside a curled tail) and flood it too. Three independent generations can run at once (`&`
and `wait`); a clear prompt usually succeeds the first time.
