using System.IO;
using Bloom.Book;
using Bloom.ImageProcessing;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.ImageProcessing
{
    /// <summary>
    /// BL-17610: a cropped or turned SVG picture on a canvas must still look cropped or turned
    /// in a BloomPUB or ePUB. Publishing cannot bake an SVG into a new file, so either the
    /// file changes or the img keeps the style that crops or turns it.
    /// </summary>
    [TestFixture]
    public class ReallyCropSvgTests
    {
        private const string kSvg =
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"200\" height=\"100\">"
            + "<rect width=\"100\" height=\"100\" fill=\"red\"/>"
            + "<rect x=\"100\" width=\"100\" height=\"100\" fill=\"blue\"/></svg>";

        [TestCase("width: 280px; left: -80px; top: -20px")]
        [TestCase("transform: scale(-1, 1)")]
        public void ReallyCropImages_ForPublishing_CroppedOrTurnedSvg_StillShowsCroppedOrTurned(
            string imgStyle
        )
        {
            using (var folder = new TemporaryFolder("ReallyCropSvgTests"))
            {
                var svgPath = Path.Combine(folder.Path, "shapes.svg");
                RobustFile.WriteAllText(svgPath, kSvg);
                var dom = new HtmlDom(
                    "<html><head></head><body><div class=\"bloom-page\" id=\"page1\"><div class=\"marginBox\"><div class=\"bloom-canvas\">"
                        + ReallyCropImagesTests.MakeImageCanvasElement(
                            "svg1",
                            "shapes.svg",
                            "height: 100px; left: 10px; top: 6px; width: 140px;",
                            imgStyle
                        )
                        + "</div></div></div></body></html>"
                );
                var img = dom.SelectSingleNode("//img[@id='svg1']");
                Assert.That(img.GetAttribute("style"), Is.EqualTo(imgStyle), "sanity check");

                // As PublishHelper calls it for BloomPUB and ePUB.
                ImageUtils.ReallyCropImages(dom.RawDom, folder.Path, folder.Path, true);

                img = dom.SelectSingleNode("//img[@id='svg1']");
                var shownPath = Path.Combine(folder.Path, img.GetAttribute("src"));
                var fileChanged =
                    !RobustFile.Exists(shownPath) || RobustFile.ReadAllText(shownPath) != kSvg;
                var styleKept = !string.IsNullOrEmpty(img.GetAttribute("style"));
                Assert.That(
                    fileChanged || styleKept,
                    Is.True,
                    "The published SVG is the whole, unchanged file with no style to crop or turn it,"
                        + " so the reader shows it uncropped and unturned."
                );
            }
        }
    }
}
