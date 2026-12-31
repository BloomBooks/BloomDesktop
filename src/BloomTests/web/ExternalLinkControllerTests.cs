using Bloom.web;
using NUnit.Framework;
using SIL.Reporting;

namespace BloomTests.web
{
    [TestFixture]
    public class ExternalLinkControllerTests
    {
        [TestCase("https://bloomlibrary.org/book/x?lang=fr#top", true)]
        [TestCase("http://example.com", true)]
        [TestCase("HTTPS://example.com/setup.exe", true)] // The browser asks before it does anything with it.
        [TestCase("mailto:someone@example.com?subject=Hi", true)]
        [TestCase(@"C:\Windows\System32\calc.exe", false)]
        [TestCase("C:/Windows/System32/calc.exe", false)]
        [TestCase("c:/work/a.lnk", false)]
        [TestCase("  C:/work/a.bat", false)]
        [TestCase("file:///C:/work/a.bat", false)]
        [TestCase("file:///C:/work/a.html", false)]
        [TestCase(@"\\server\share\a.exe", false)]
        [TestCase("//server/share/a.exe", false)]
        [TestCase("file://server/share/a.exe", false)]
        [TestCase("ms-settings:display", false)]
        [TestCase("search-ms:query=x", false)]
        [TestCase("javascript:alert(1)", false)]
        [TestCase("calc.exe", false)]
        [TestCase("https.exe", false)]
        [TestCase("", false)]
        public void MayOpen_OnlyWebPagesAndEmailAddresses(string href, bool expected)
        {
            Assert.That(ExternalLinkController.MayOpen(href), Is.EqualTo(expected));
        }

        [Test]
        public void MayOpen_BloomsLog()
        {
            Logger.Init();
            Assert.That(Logger.LogPath, Is.Not.Null.And.Not.Empty, "sanity check");
            Assert.That(ExternalLinkController.MayOpen("file:///" + Logger.LogPath), Is.True);
        }
    }
}
