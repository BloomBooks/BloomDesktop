using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.ImageProcessing;
using Bloom.web.controllers;
using BloomTests.Book;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.web.controllers
{
    [TestFixture]
    public class CollectionSettingsApiTests
    {
        // A language display name is arbitrary user text. Apostrophes are common in real language
        // names, and BL-16209 showed that a user can put anything at all in there, including the
        // characters that break a hand-built JSON string.
        private const string kNastyDisplayName = "Unsafe ~!@#$%^&*()_-+={}[]\\|:;\"'<>.?/";

        /// <summary>
        /// BL-16209: the languageData reply used to be assembled by string interpolation, so a
        /// display name containing a double quote or a backslash produced invalid JSON. The
        /// collection tab then read undefined for languageName, threw, and left the user with a
        /// blank screen they could not get past.
        /// </summary>
        [Test]
        public void MakeLanguageDataJson_NameHasJsonBreakingCharacters_ProducesValidParseableJson()
        {
            // Sanity check the test data: this only proves anything if the name really does
            // contain the characters that JSON has to escape.
            Assert.That(
                kNastyDisplayName,
                Does.Contain("\"").And.Contain("\\"),
                "Test data should contain a double quote and a backslash"
            );

            var json = CollectionSettingsApi.MakeLanguageDataJson(
                kNastyDisplayName,
                "qaa-BA-x-Unsafeam"
            );

            dynamic result = JsonConvert.DeserializeObject(json);
            Assert.That((string)result.languageName, Is.EqualTo(kNastyDisplayName));
            Assert.That((string)result.languageCode, Is.EqualTo("qaa-BA-x-Unsafeam"));
        }

        /// <summary>
        /// The clients treat languageName as a string (BooksOnBlorgProgressBar asks it for its
        /// .length), and the hand-built string this replaced turned a null name into "". Keep
        /// doing that, so a null can't reintroduce the BL-16209 crash by another route.
        /// </summary>
        [Test]
        public void MakeLanguageDataJson_NullName_ProducesEmptyStringNotNull()
        {
            var json = CollectionSettingsApi.MakeLanguageDataJson(null, null);

            dynamic result = JsonConvert.DeserializeObject(json);
            Assert.That((string)result.languageName, Is.EqualTo(""));
            Assert.That((string)result.languageCode, Is.EqualTo(""));
        }

        [Test]
        public void MakeLanguageDataJson_OrdinaryName_ProducesExpectedFields()
        {
            var json = CollectionSettingsApi.MakeLanguageDataJson("Kaqchikel", "cak");

            dynamic result = JsonConvert.DeserializeObject(json);
            Assert.That((string)result.languageName, Is.EqualTo("Kaqchikel"));
            Assert.That((string)result.languageCode, Is.EqualTo("cak"));
        }

        /// <summary>
        /// BL-17409: the Collection tab's Update Book deselects the book while it rewrites it, and
        /// the pages that it loads off-screen ask for settings/languageNames. That threw a
        /// NullReferenceException for every such page, so the user got one error after another.
        /// With no book selected, the names come from the open collection's settings.
        /// </summary>
        [Test]
        public void GetLanguageNamesJson_NoBookSelected_ReturnsTheCollectionsLanguages()
        {
            using var folder = new TemporaryFolder("GetLanguageNamesJson_NoBookSelected");
            var settings = new CollectionSettings(
                CollectionSettings.GetPathForNewSettings(folder.Path, "LanguageNames")
            );
            settings.Language1.ChangeTag("fr");
            settings.Language2.ChangeTag("es");
            settings.Language3.ChangeTag("de");
            var bookSelection = new BookSelection();
            Assert.That(
                bookSelection.CurrentSelection,
                Is.Null,
                "Sanity check: the test needs no book to be selected"
            );
            Assert.That(
                settings.Language1.Name,
                Is.Not.Empty,
                "Sanity check: the first language should have a name to compare"
            );
            var api = new CollectionSettingsApi(settings, null, bookSelection, null, null);

            var result = JObject.Parse(api.GetLanguageNamesJson());

            Assert.That((string)result["language1Tag"], Is.EqualTo("fr"));
            Assert.That((string)result["language2Tag"], Is.EqualTo("es"));
            Assert.That((string)result["language3Tag"], Is.EqualTo("de"));
            Assert.That((string)result["language1Name"], Is.EqualTo(settings.Language1.Name));
            Assert.That((string)result["language2Name"], Is.EqualTo(settings.Language2.Name));
            Assert.That((string)result["language3Name"], Is.EqualTo(settings.Language3.Name));
        }

        /// <summary>
        /// The Front &amp; Back Matter page shows the QR code that books will get, so the picture
        /// that the endpoint sends has to be the one that goes into a book's folder.
        /// </summary>
        [Test]
        public void QrCodeEndpoint_LanguageTag_RepliesWithTheQrCodePngThatBooksGet()
        {
            var expectedPng = BookStorageTests.LanguageQrCodePng("xyz");
            Assert.That(
                ImageUtils.GetImageFileFormat(expectedPng),
                Is.EqualTo(ImageFileFormat.Png),
                "Sanity check: the QR code that books get should be a PNG"
            );
            Assert.That(
                expectedPng,
                Is.Not.EqualTo(BookStorageTests.LanguageQrCodePng("en")),
                "Sanity check: each language should get its own QR code"
            );
            var bookSelection = new BookSelection();
            var server = new BloomServer(bookSelection);
            try
            {
                new CollectionSettingsApi(
                    null,
                    null,
                    bookSelection,
                    null,
                    null
                ).RegisterWithApiHandler(server.ApiHandler);

                var reply = ApiTest.GetBytes(server, "collection/qrCode", "tag=xyz");

                Assert.That(reply, Is.EqualTo(expectedPng));
            }
            finally
            {
                RetiredTestServers.Retire(server);
            }
        }

        /// <summary>
        /// The dialog looks each restart path up in the values it got, so a path that named
        /// nothing would silently stop that setting ever being noticed as needing a restart.
        /// </summary>
        [Test]
        public void EveryRestartPath_ResolvesInFullyPopulatedValues()
        {
            using var folder = new TemporaryFolder("EveryRestartPath_Resolves");
            var settings = new CollectionSettings(
                CollectionSettings.GetPathForNewSettings(folder.Path, "RestartPaths")
            );
            // A new collection has no third or sign language, and those are null in the values.
            settings.Language3.ChangeTag("fr");
            settings.SignLanguage.ChangeTag("ase");
            var json = JObject.Parse(
                JsonConvert.SerializeObject(
                    new CollectionSettingsValues(settings),
                    CollectionSettingsApi.kCamelCaseSettings
                )
            );
            var restartPaths = CollectionSettingsValues.GetRestartPaths();
            Assert.That(
                restartPaths,
                Has.Member("frontBackMatter.xmatter")
                    .And.Member("subscription.code")
                    .And.Member("languages.language3.fontName")
                    .And.Member("languages.language1.lineHeight") // BL-17575
                    .And.Member("languages.signLanguage.tag")
                    .And.Member("languages.pageNumberStyle")
                    .And.Member("readerTools.letters")
                    .And.Member("experimental." + ExperimentalFeatures.kTeamCollections)
                    .And.Member("experimental." + ExperimentalFeatures.kTables)
                    .And.Member("experimental." + ExperimentalFeatures.kAssistant),
                "Sanity check: the paths should cover every group"
            );

            foreach (var path in restartPaths)
            {
                Assert.That(
                    json.SelectToken(path),
                    Is.Not.Null,
                    $"restart path '{path}' names nothing in the settings values"
                );
            }
        }
    }
}
