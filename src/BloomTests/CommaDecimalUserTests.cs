using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using Bloom;
using Bloom.Book;
using Bloom.FontProcessing;
using Bloom.Publish;
using Bloom.web;
using BloomTemp;
using BloomTests.Book;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// Manual test case TC-68, "Comma Decimal Number Parsing": a user whose Windows regional format
    /// is English (Sweden), where the decimal symbol is a comma. Bloom runs in the invariant culture
    /// and keeps the user's format in UserCulture.Current, for the few places that show numbers,
    /// lists and sorted names to the user (BL-16981). These tests run the way such a user's Bloom
    /// does, with UserCulture sv-SE and the process culture invariant, and check that those places
    /// follow the user's format rather than the process's. culture-sweep.yml reruns the whole C#
    /// suite under comma-decimal cultures, which covers the machine data that Bloom parses.
    /// </summary>
    [TestFixture]
    public class CommaDecimalUserTests
    {
        private const string kFontName = "TC68 Embedded Font";
        private static readonly string[] kSortedFontNames =
        {
            "TC68 Apple",
            "TC68 Zebra",
            "TC68 Åland",
        };

        private CultureInfo _originalUserCulture;
        private readonly List<string> _fontMetadataAdded = new List<string>();

        /// <summary>
        /// Makes the user's regional format English (Sweden), as on the computer of the manual case.
        /// </summary>
        [SetUp]
        public void Setup()
        {
            _originalUserCulture = UserCulture.Current;
            UserCulture.SetForTests(new CultureInfo("sv-SE"));
        }

        /// <summary>
        /// Puts back the user's format, the font metadata that the test added, and the license checker's settings.
        /// </summary>
        [TearDown]
        public void TearDown()
        {
            UserCulture.SetForTests(_originalUserCulture);
            foreach (var name in _fontMetadataAdded)
                FontsApi.AvailableFontMetadataDictionary.Remove(name);
            _fontMetadataAdded.Clear();
            PublishHelper.ClearFontMetadataMapForTests();
            LicenseChecker.SetAllowInternetAccess(true);
            LicenseChecker.SetOfflineFolder(null);
        }

        /// <summary>
        /// Without this, the tests below would pass for nothing: they only show something if the
        /// user's format really differs from the invariant one in each way that they check, and if
        /// the process really is invariant, as it is in Bloom.
        /// </summary>
        private static void AssertUserFormatDiffersFromProcessFormat()
        {
            Assert.That(
                CultureInfo.CurrentCulture.Name,
                Is.EqualTo(""),
                "The process culture should be invariant, as it is in Bloom"
            );
            Assert.That(
                UserCulture.Current.NumberFormat.NumberDecimalSeparator,
                Is.EqualTo(","),
                "sv-SE should have a comma as its decimal symbol"
            );
            Assert.That(
                UserCulture.Current.TextInfo.ListSeparator,
                Is.Not.EqualTo(CultureInfo.InvariantCulture.TextInfo.ListSeparator),
                "sv-SE's list separator should differ from the invariant culture's"
            );
        }

        private void AddFontMetadata(string name, FontGroup group)
        {
            var meta = new FontMetadata(name, group);
            meta.SetSuitabilityForTest(FontMetadata.kOK);
            FontsApi.AvailableFontMetadataDictionary[name] = meta;
            _fontMetadataAdded.Add(name);
        }

        /// <summary>
        /// Publishing reports the size of each font that it embeds; a comma-decimal user sees it with a decimal comma.
        /// </summary>
        [Test]
        public void EmbeddingFont_ForACommaDecimalUser_ReportsSizeWithDecimalComma()
        {
            AssertUserFormatDiffersFromProcessFormat();
            using (var folder = new TemporaryFolder("CommaDecimalUserTests"))
            {
                var fontPath = Path.Combine(folder.FolderPath, "TC68 Embedded Font R.ttf");
                File.WriteAllBytes(fontPath, new byte[1234567]); // 1.23 MB
                var group = new FontGroup { Normal = fontPath };
                AddFontMetadata(kFontName, group);
                var finder = new StubFontFinder();
                finder.FilesForFont[kFontName] = fontPath;
                finder.FontGroups[kFontName] = group;
                PublishHelper.ClearFontMetadataMapForTests();
                var progress = new MessageRecordingProgress();
                var fontsWanted = new HashSet<PublishHelper.FontInfo>
                {
                    new PublishHelper.FontInfo
                    {
                        fontFamily = kFontName,
                        fontStyle = "normal",
                        fontWeight = "400",
                    },
                };

                PublishHelper.CheckFontsForEmbedding(
                    progress,
                    fontsWanted,
                    finder,
                    out var filesToEmbed,
                    out var badFonts
                );

                Assert.That(filesToEmbed, Is.EqualTo(new[] { fontPath }));
                Assert.That(badFonts, Is.Empty);
                Assert.That(
                    progress.Messages,
                    Has.Member($"Embedding font {kFontName} at a cost of 1,23 megs")
                );
            }
        }

        /// <summary>
        /// The font list that Bloom offers is sorted by the user's collation, which in Swedish puts Å after Z.
        /// </summary>
        [Test]
        public void FontMetadata_ForASwedishUser_IsSortedBySwedishCollation()
        {
            AssertUserFormatDiffersFromProcessFormat();
            Assert.That(
                CultureInfo.InvariantCulture.CompareInfo.Compare("TC68 Åland", "TC68 Zebra"),
                Is.LessThan(0),
                "The invariant culture should sort Å with A, before Z, or this test shows nothing"
            );
            string[] names;
            using (var folder = new TemporaryFolder("CommaDecimalUserTests"))
            {
                // Add them in an order that is neither the Swedish nor the invariant one.
                foreach (var name in new[] { "TC68 Zebra", "TC68 Åland", "TC68 Apple" })
                {
                    var fontPath = Path.Combine(folder.FolderPath, name + " R.ttf");
                    File.WriteAllText(fontPath, "This is a phony font");
                    AddFontMetadata(name, new FontGroup { Normal = fontPath });
                }

                names = FontsApi
                    .AvailableFontMetadata.Select(m => m.name)
                    .Where(n => n.StartsWith("TC68 ", System.StringComparison.Ordinal))
                    .ToArray();
            }

            // Swedish puts Å after Z.
            Assert.That(names, Is.EqualTo(kSortedFontNames));
        }

        /// <summary>
        /// The message about languages that a book's license does not cover joins their names with the user's list separator.
        /// </summary>
        [Test]
        public void UnlicensedLanguages_ForASwedishUser_AreJoinedWithTheUsersListSeparator()
        {
            AssertUserFormatDiffersFromProcessFormat();
            var separator = UserCulture.Current.TextInfo.ListSeparator;
            var dom = LicenseCheckerTests.MakeDomWithLicenseMeta();
            using (LicenseCheckerTests.SetupDefaultOfflineLicenseInfo("CommaDecimalUserTests"))
            {
                var message = new LicenseChecker().CheckBook(dom, new[] { "en", "fr" });

                Assert.That(
                    message,
                    Is.EqualTo(
                        string.Format(
                            LicenseChecker.kUnlicenseLanguageMessage,
                            "English" + separator + " français"
                        )
                    )
                );
            }
        }

        /// <summary>
        /// A progress that keeps each message, formatted, so that a test can read what the user would see.
        /// </summary>
        private class MessageRecordingProgress : WebSocketProgress
        {
            public readonly List<string> Messages = new List<string>();

            /// <summary>Keeps the message.</summary>
            public override void MessageWithoutLocalizing(string message, ProgressKind kind)
            {
                Messages.Add(message);
            }

            /// <summary>Keeps the English message.</summary>
            public override void Message(
                string idSuffix,
                string comment,
                string message,
                ProgressKind progressKind,
                bool useL10nIdPrefix = true
            )
            {
                Messages.Add(message);
            }

            /// <summary>Keeps the English message with its parameters filled in.</summary>
            public override void MessageWithParams(
                string id,
                string comment,
                string message,
                ProgressKind kind,
                params object[] parameters
            )
            {
                Messages.Add(string.Format(message, parameters));
            }
        }

        /// <summary>
        /// A font finder that knows only the fonts that a test gives it.
        /// </summary>
        private class StubFontFinder : IFontFinder
        {
            public readonly Dictionary<string, string> FilesForFont =
                new Dictionary<string, string>();
            public readonly Dictionary<string, FontGroup> FontGroups =
                new Dictionary<string, FontGroup>();

            /// <summary>The file that the test gave for the font, or null.</summary>
            public string GetFileForFont(string fontName, string fontStyle, string fontWeight)
            {
                FilesForFont.TryGetValue(fontName, out var result);
                return result;
            }

            /// <summary>Whether to note fonts that cannot be installed; this stub notes none.</summary>
            public bool NoteFontsWeCantInstall { get; set; }

            /// <summary>Fonts that cannot be installed; always empty here.</summary>
            public HashSet<string> FontsWeCantInstall { get; } = new HashSet<string>();

            /// <summary>The font group that the test gave for the font, or null.</summary>
            public FontGroup GetGroupForFont(string fontName)
            {
                FontGroups.TryGetValue(fontName, out var result);
                return result;
            }
        }
    }
}
