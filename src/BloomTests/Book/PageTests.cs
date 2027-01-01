using Bloom.Book;
using Bloom.SafeXml;
using NUnit.Framework;

namespace BloomTests.Book
{
    [TestFixture]
    public sealed class PageTests
    {
        private SafeXmlDocument GetDom()
        {
            var content =
                @"<?xml version='1.0' encoding='utf-8' ?>
				<html>
					<body class='a5Portrait'>
					<div class='bloom-page' testid='pageWithJustTokPisin'>
						 <p id='0'>
							<textarea lang='tpi'> Taim yu planim gaden yu save wokim banis.</textarea>
						</p>
					</div>
				<div class='bloom-page' id='pageWithTokPisinAndEnglish'>
							<p id='1'>
								<textarea lang='en' >1en</textarea>
								<textarea lang='tpi'>1tpi</textarea>
								<textarea lang='xyz'>1tpi</textarea>
							</p>
							<p id='2'>
								<textarea lang='en'>2en</textarea>
								<textarea lang='tpi'>2tpi</textarea>
							 </p>
						</div>
				</body>
				</html>
		";
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(content);
            return dom;
        }

        [TestCase("bloom-game-media-page", "<p>Wild</p>\n<p>animals</p>", "Wild animals")]
        [TestCase(
            "bloom-game-media-page",
            "<p>W<strong>il</strong>d<span class='bloom-linebreak'></span>\u200Canimals</p>",
            "Wild animals"
        )]
        [TestCase("bloom-game-media-page", " <p></p> ", "Game Media")]
        [TestCase(
            "bloom-game-media-page",
            "<p><span class='bloom-linebreak'></span>\u200C</p>",
            "Game Media"
        )]
        // The name belongs to a Game Media page only.
        [TestCase("", "<p>Animals</p>", "Game Media")]
        public void GetCaptionOrPageNumber_GameMediaPage_IsNameThatAuthorGave(
            string pageClass,
            string name,
            string expected
        )
        {
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(
                $@"<div class='bloom-page {pageClass}' id='page1'>
                    <div class='bloom-translationGroup game-media-name-field normal-style'>
                        <div class='bloom-editable' lang='z'>Not shown</div>
                        <div class='bloom-editable bloom-visibility-code-on' lang='en'>{name}</div>
                    </div>
                    <div class='bloom-translationGroup'><div class='bloom-editable bloom-visibility-code-on' lang='en'>tiger</div></div>
                </div>"
            );
            var pageDiv = (SafeXmlElement)dom.FirstChild;
            var page = new Page(new Bloom.Book.Book(), pageDiv, "Game Media", null, _ => pageDiv);
            var pageNumber = 3;

            var caption = page.GetCaptionOrPageNumber(ref pageNumber, out var i18nId);

            Assert.That(caption, Is.EqualTo(expected));
            Assert.That(
                i18nId,
                expected == "Game Media" ? Is.Not.Null : Is.Null,
                "Bloom translates its own label, and never a name that the author gave"
            );
            Assert.That(pageNumber, Is.EqualTo(3), "a Game Media page does not count");
        }
    }
}
