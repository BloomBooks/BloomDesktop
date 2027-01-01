using Bloom.AiChat;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    [TestFixture]
    public class AiPictureProgramTests
    {
        private const string kImageMagick = "ImageMagick";
        private const string kGraphicsMagick = "GraphicsMagick";

        [TestCase("magick a.png -crop 10x10 b.png", kImageMagick)]
        [TestCase(
            "cd /c/books; O=\"C:/out\"\nmagick a.png -scale 50% \"$O/new b.png\"",
            kImageMagick
        )]
        [TestCase("ls && magick a.png \\\n  -scale 50% b.png 2>/dev/null", kImageMagick)]
        [TestCase("for f in *.png; do magick \"$f\" -trim \"out/$f\"; done", kImageMagick)]
        [TestCase("\"C:/Program Files/ImageMagick/magick.exe\" a.png b.jpg", kImageMagick)]
        [TestCase("magick a.png -format '%w' info: && magick a.png b.png", kImageMagick)]
        [TestCase("convert a.png b.jpg", kImageMagick)]
        [TestCase("gm mogrify -resize 50% *.png", kGraphicsMagick)]
        [TestCase("GM=\"/c/Bloom 6/gm/gm.exe\"\n\"$GM\" convert a.png b.png", kGraphicsMagick)]
        [TestCase("GM=$(find $A -name gm.exe | head -1); $GM convert a.png b.png", kGraphicsMagick)]
        [TestCase("$gm = 'C:\\Bloom\\gm\\gm.exe'; & $gm convert a.png b.png", kGraphicsMagick)]
        [TestCase("& 'C:\\Program Files\\Bloom\\gm\\gm.exe' convert a.png b.png", kGraphicsMagick)]
        // These only look at a picture.
        [TestCase("magick identify a.png", null)]
        [TestCase("magick a.png -format '%wx%h\\n' info:", null)]
        [TestCase("magick a.png -depth 8 txt:- | awk '{print $3}'", null)]
        [TestCase("GM=C:/Bloom/gm/gm.exe; $GM identify a.png", null)]
        // These do not use it.
        [TestCase("which python magick; python -c \"print(1)\"", null)]
        [TestCase("magick -version", null)]
        [TestCase("convert D: /fs:ntfs", null)]
        [TestCase("echo 'how to convert a.png'", null)]
        [TestCase("node resize.mjs a.png b.png", null)]
        [TestCase("ls", null)]
        public void Find_NamesOnlyAProgramThatMakesPictures(string command, string expected) =>
            Assert.That(AiPictureProgram.Find(command), Is.EqualTo(expected));
    }
}
