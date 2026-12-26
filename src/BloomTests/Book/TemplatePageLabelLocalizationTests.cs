using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using Bloom;
using Bloom.Book;
using Bloom.web.controllers;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.Book
{
    /// <summary>
    /// Every page of a template book that we ship shows its label in the Add Page dialog, translated
    /// through the id "TemplateBooks.PageLabel." + the label's English text. An id that has no entry
    /// in the English XLF files never reaches Crowdin, so that name shows in English in every
    /// language (BL-17648).
    /// </summary>
    [TestFixture]
    public class TemplatePageLabelLocalizationTests
    {
        private static HashSet<string> GetEnglishXlfIds()
        {
            var ids = new HashSet<string>();
            var folder = Path.Combine(
                FileLocationUtilities.GetDirectoryDistributedWithApplication("localization"),
                "en"
            );
            foreach (
                var file in new[] { "Bloom.xlf", "BloomMediumPriority.xlf", "BloomLowPriority.xlf" }
            )
            {
                var xlf = XDocument.Load(Path.Combine(folder, file));
                foreach (var unit in xlf.Descendants().Where(e => e.Name.LocalName == "trans-unit"))
                    ids.Add((string)unit.Attribute("id"));
            }
            return ids;
        }

        [Test]
        public void TemplatePageLabels_HaveEnglishXlfEntries()
        {
            var ids = GetEnglishXlfIds();
            // The built folder, since several template books (Basic Book among them) are made from
            // pug. These folders hold pages that we do not offer users.
            var notOffered = new[] { "experiments", "UnusedTemplates" };
            var paths = PageTemplatesApi
                .GetBooksInCollectionDirectories(
                    new[] { BloomFileLocator.FactoryTemplateBookDirectory }
                )
                .Where(path =>
                    !string.IsNullOrEmpty(path)
                    && !notOffered.Contains(Path.GetFileName(Path.GetDirectoryName(path)))
                )
                .ToArray();
            // Sanity check: we are looking at the real template books, not an empty or missing folder.
            Assert.That(
                paths.Select(Path.GetFileName),
                Is.SupersetOf(new[] { "Basic Book.html", "Games.html" }),
                "Did not find the expected template books in "
                    + BloomFileLocator.FactoryTemplateBookDirectory
            );

            var missing = new SortedSet<string>();
            var checkedCount = 0;
            foreach (var path in paths)
            {
                var dom = XmlHtmlConverter.GetXmlDomFromHtmlFile(path);
                // The Add Page dialog (getPageLabel in PageChooserDialog.tsx) and Page.Caption build
                // the id from the label's text, so the test does the same. It checks the labels that
                // the template marks for localization with a data-i18n.
                foreach (
                    var label in dom.SafeSelectNodes(
                        "//div[contains(@class,'bloom-page')]/div[contains(concat(' ', @class, ' '), ' pageLabel ')][@data-i18n]"
                    )
                )
                {
                    checkedCount++;
                    var id = "TemplateBooks.PageLabel." + label.InnerText.Trim();
                    if (!ids.Contains(id))
                        missing.Add(Path.GetFileName(path) + ": " + id);
                }
            }

            Assert.That(checkedCount, Is.GreaterThan(20), "Found too few page labels to check.");
            Assert.That(
                missing,
                Is.Empty,
                "These page labels have no entry in DistFiles/localization/en, so they are never translated."
            );
        }
    }
}
