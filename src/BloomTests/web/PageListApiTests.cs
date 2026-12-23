using Bloom.Book;
using Bloom.SafeXml;
using Bloom.web;
using Moq;
using NUnit.Framework;

namespace BloomTests.web
{
    [TestFixture]
    public class PageListApiTests
    {
        /// <summary>
        /// Builds a one-page DOM containing a single img with the given (already URL-encoded)
        /// src, runs MarkImageNodesForThumbnail over it, and returns the resulting src.
        /// </summary>
        private static string GetThumbnailSrc(string originalSrc)
        {
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(
                $"<div class='bloom-page'><div class='marginBox'><img src='{originalSrc}'/></div></div>"
            );
            var pageElement = (SafeXmlElement)dom.FirstChild;
            // Sanity check: we really did get the src we meant to start from.
            var img = (SafeXmlElement)pageElement.SafeSelectNodes(".//img")[0];
            Assert.AreEqual(
                originalSrc,
                img.GetAttribute("src"),
                "Setup failed: the img did not start out with the src we specified."
            );

            PageListApi.MarkImageNodesForThumbnail(pageElement);

            return ((SafeXmlElement)pageElement.SafeSelectNodes(".//img")[0]).GetAttribute("src");
        }

        [Test]
        public void MarkImageNodesForThumbnail_SimpleName_AddsThumbnailQuery()
        {
            Assert.AreEqual("picture.jpg?thumbnail=1", GetThumbnailSrc("picture.jpg"));
        }

        // BL-16658: the src of a thumbnail image must stay URL-encoded. If the encoding is lost,
        // characters like # and ? in the file name make the browser request the wrong thing
        // (or nothing at all), and the page list shows a broken image.
        [Test]
        public void MarkImageNodesForThumbnail_NameWithSpecialCharacters_KeepsPathEncoded()
        {
            // This is the encoding of the real file name: This Image !@#$%^&()2.jpg
            const string encodedName = "This%20Image%20!%40%23%24%25%5e%26()2.jpg";

            var result = GetThumbnailSrc(encodedName);

            Assert.AreEqual(
                encodedName + "?thumbnail=1",
                result,
                "The path must remain URL-encoded and the query must remain literal."
            );
        }

        [Test]
        public void MarkImageNodesForThumbnail_ExistingQuery_AppendsThumbnailAndKeepsPathEncoded()
        {
            const string encodedName = "This%20Image%20!%40%23%24%25%5e%26()2.jpg";

            var result = GetThumbnailSrc(encodedName + "?optional=true");

            Assert.AreEqual(encodedName + "?optional=true&thumbnail=1", result);
        }

        // A src that is genuinely a path, not a bare file name, must keep its separators usable.
        // "/api/" srcs are skipped earlier, but other rooted srcs (e.g. branding) are not.
        [Test]
        public void MarkImageNodesForThumbnail_RootedPathSrc_KeepsSeparatorsUnescaped()
        {
            Assert.AreEqual(
                "/bloom/branding/Some-Brand/logo.png?thumbnail=1",
                GetThumbnailSrc("/bloom/branding/Some-Brand/logo.png"),
                "Path separators must not be escaped to %2f, or the server can't resolve the src."
            );
        }

        [Test]
        public void MarkImageNodesForThumbnail_ApiUrl_LeftAlone()
        {
            const string brandingUrl = "/bloom/api/branding/image?id=cover-lower-left.png";

            Assert.AreEqual(brandingUrl, GetThumbnailSrc(brandingUrl));
        }

        [Test]
        public void MarkImageNodesForThumbnail_BackgroundImage_KeepsPathEncoded()
        {
            const string encodedName = "This%20Image%20!%40%23%24%25%5e%26()2.jpg";
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(
                $"<div class='bloom-page'><div class='marginBox' style=\"background-image:url('{encodedName}')\"/></div>"
            );
            var pageElement = (SafeXmlElement)dom.FirstChild;

            PageListApi.MarkImageNodesForThumbnail(pageElement);

            var marginBox = (SafeXmlElement)
                pageElement.SafeSelectNodes(".//*[contains(@style,'background-image')]")[0];
            Assert.AreEqual(
                $"background-image:url('{encodedName}?thumbnail=1')",
                marginBox.GetAttribute("style")
            );
        }

        // BL-17612: a widget must not run in a thumbnail, where it has no size: some then use up
        // all the memory of the process that shows Bloom's window. The container stays, because
        // its background is the picture that stands for the widget.
        [Test]
        public void GetPageContentForThumbnail_PageWithWidget_HasNoWidget()
        {
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(
                "<div class='bloom-page' id='page1' data-activity='iframe'><div class='bloom-widgetContainer'><iframe src='activities/game/index.html'> </iframe></div></div>"
            );
            var pageElement = (SafeXmlElement)dom.FirstChild;
            Assert.That(
                pageElement.SafeSelectNodes(".//iframe").Length,
                Is.EqualTo(1),
                "Sanity check: the page starts with its widget"
            );
            var page = new Mock<IPage>();
            page.Setup(p => p.GetDivNodeForThisPage()).Returns(pageElement);

            var content = PageListApi.GetPageContentForThumbnail(page.Object);

            Assert.That(content, Does.Not.Contain("<iframe"));
            Assert.That(content, Does.Contain("bloom-widgetContainer"));
            Assert.That(
                pageElement.SafeSelectNodes(".//iframe").Length,
                Is.EqualTo(1),
                "The book's own page must keep its widget"
            );
        }
    }
}
