using System.Linq;
using Bloom.Book;
using Bloom.CLI;
using Bloom.SubscriptionAndFeatures;
using NUnit.Framework;

namespace BloomTests.CLI
{
    /// <summary>
    /// Tests the part of the checkBook command that needs no browser.
    /// </summary>
    [TestFixture]
    public class CheckBookCommandTests
    {
        [Test]
        public void Compare_SaysWhatShowsAndWhyPagesAreDropped()
        {
            string Page(string id, string content, string moreClasses = "") =>
                $"<div class='bloom-page {moreClasses}' id='{id}' data-page-number='{id}'>{content}</div>";
            string Box(string lang, string text, bool visible) =>
                $"<div class='bloom-editable {(visible ? "bloom-visibility-code-on" : "")}' lang='{lang}'><p>{text}</p></div>";
            HtmlDom Book(params string[] pages) =>
                new HtmlDom(
                    "<html><body><div class='bloom-page' id='cover' data-xmatter-page='frontCover'>"
                        + Box("es", "cover", true)
                        + "</div>"
                        + string.Join("", pages)
                        + "</body></html>"
                );
            var both = Page(
                "1",
                Box("en", "Hi", true) + Box("fr", "Salut", false) + Box("z", "", false)
            );
            var source = Book(
                both,
                Page("2", Box("fr", "Salut", true) + Box("en", "", false)),
                Page("3", ""),
                Page("4", Box("en", "Translate this", true), "bloom-noreader")
            );

            var report = CheckBookCommand.Compare(
                source,
                Book(both),
                Subscription.CreateTempSubscriptionForTier(SubscriptionTier.Basic),
                false
            );

            Assert.That(report.Pages.Select(p => p.Number), Is.EqualTo(new[] { "1" }));
            Assert.That(report.Pages[0].Shows, Is.EqualTo(new[] { "en" }));
            Assert.That(report.Pages[0].LanguagesWithText, Is.EqualTo(new[] { "en", "fr" }));
            Assert.That(report.Dropped.Select(p => p.Number), Is.EqualTo(new[] { "2", "3", "4" }));
            Assert.That(report.Dropped[0].WhyDropped, Does.Contain("only in fr"));
            Assert.That(report.Dropped[1].WhyDropped, Does.Contain("no text"));
            Assert.That(report.Dropped[2].WhyDropped, Does.Contain("not for readers"));
            Assert.That(report.LanguagesPublished, Is.EqualTo(new[] { "en", "fr" }));
        }
    }
}
