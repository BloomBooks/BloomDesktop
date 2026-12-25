using System;
using System.Collections.Generic;
using System.Linq;
using Bloom;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
using Bloom.web.controllers;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.Collection
{
    /// <summary>
    /// Covers the save half of the React Collection Settings dialog: the values it posts, applied
    /// to a collection by CollectionSettingsUpdater.
    /// </summary>
    [TestFixture]
    public class CollectionSettingsUpdaterTests
    {
        private TemporaryFolder _folder;
        private XMatterPackFinder _xmatterPackFinder;
        private string _originalEnabledFeatures;
        private bool _originalAutoUpdate;
        private bool _originalSendAiTranscripts;
        private List<string> _renameRequests;
        private List<string> _teamCollectionRequests;

        [OneTimeSetUp]
        public void FixtureSetup()
        {
            SIL.Reporting.ErrorReport.IsOkToInteractWithUser = false;
            _folder = new TemporaryFolder("CollectionSettingsUpdaterTests");
            _xmatterPackFinder = new XMatterPackFinder(
                new[] { BloomFileLocator.GetFactoryXMatterDirectory() }
            );
        }

        [OneTimeTearDown]
        public void FixtureTeardown()
        {
            _folder.Dispose();
        }

        /// <summary>
        /// Apply writes user-level settings (the experimental features and auto-update) as well as
        /// the collection, and those outlive the test, so put back whatever we found.
        /// </summary>
        [SetUp]
        public void SetUp()
        {
            _originalEnabledFeatures = Settings.Default.EnabledExperimentalFeatures;
            _originalAutoUpdate = Settings.Default.AutoUpdate;
            _originalSendAiTranscripts = Settings.Default.SendAiTranscripts;
            _renameRequests = new List<string>();
            _teamCollectionRequests = new List<string>();
        }

        [TearDown]
        public void TearDown()
        {
            Settings.Default.EnabledExperimentalFeatures = _originalEnabledFeatures;
            Settings.Default.AutoUpdate = _originalAutoUpdate;
            Settings.Default.SendAiTranscripts = _originalSendAiTranscripts;
            Settings.Default.Save();
        }

        /// <summary>
        /// A collection of its own for each test, so that one test's Save cannot affect another.
        /// </summary>
        private CollectionSettings CreateCollectionSettings(string collectionName)
        {
            return new CollectionSettings(
                CollectionSettings.GetPathForNewSettings(_folder.Path, collectionName)
            );
        }

        /// <summary>
        /// The values as the GET sends them, which is also what the dialog posts back when the
        /// user changed nothing.
        /// </summary>
        private static JObject CurrentValuesJson(CollectionSettings settings)
        {
            return JObject.FromObject(
                new CollectionSettingsValues(settings),
                JsonSerializer.Create(CollectionSettingsApi.kCamelCaseSettings)
            );
        }

        /// <summary>
        /// Apply, recording any rename or Team Collection it asks for. onCreateTeamCollection also
        /// runs when it makes a Team Collection, to look at the collection at that moment.
        /// </summary>
        private void Apply(
            JObject postedValues,
            CollectionSettings settings,
            bool currentCollectionIsTeamCollection = false,
            Action<string> onCreateTeamCollection = null
        )
        {
            CollectionSettingsUpdater.Apply(
                postedValues,
                settings,
                currentCollectionIsTeamCollection,
                _xmatterPackFinder,
                newName => _renameRequests.Add(newName),
                folder =>
                {
                    _teamCollectionRequests.Add(folder);
                    onCreateTeamCollection?.Invoke(folder);
                }
            );
        }

        [Test]
        public void Apply_SendAiTranscripts_IsKeptForTheUserAndNotInTheCollection()
        {
            Settings.Default.SendAiTranscripts = false;
            var settings = CreateCollectionSettings("ApplySendAiTranscripts");
            var values = CurrentValuesJson(settings);
            Assert.That((bool)values["advanced"]["sendAiTranscripts"], Is.False, "sanity check");
            values["advanced"]["sendAiTranscripts"] = true;

            Apply(values, settings);

            Assert.That(Settings.Default.SendAiTranscripts, Is.True);
            Assert.That(
                System.IO.File.ReadAllText(settings.SettingsFilePath),
                Does.Not.Contain("SendAiTranscripts").IgnoreCase
            );
        }

        [Test]
        public void Apply_ChangedValues_WrittenToSettingsAndSaved()
        {
            var settings = CreateCollectionSettings("ApplyWritesEverything");
            // Sanity check: the values we are about to set must really be new, or the test proves nothing.
            Assert.That(
                settings.Country,
                Is.Not.EqualTo("Papua New Guinea"),
                "Sanity check: the country should not already be the one we are setting"
            );
            Assert.That(
                settings.PageNumberStyle,
                Is.EqualTo("Decimal"),
                "Sanity check: a new collection numbers its pages with Decimal"
            );
            Assert.That(
                settings.Language1.Tag,
                Is.Not.EqualTo("fr"),
                "Sanity check: Language1 should not already be French"
            );

            var values = CurrentValuesJson(settings);
            values["frontBackMatter"]["country"] = "Papua New Guinea";
            values["frontBackMatter"]["district"] = "Lae";
            values["languages"]["pageNumberStyle"] = "Devanagari";
            values["frontBackMatter"]["xmatter"] = "SuperPaperSaver";
            values["languages"]["language1"]["tag"] = "fr";
            values["languages"]["language1"]["name"] = "Français";
            values["languages"]["language1"]["isCustomName"] = true;
            values["languages"]["language1"]["fontName"] = "Andika";

            Apply(values, settings);

            Assert.That(settings.Country, Is.EqualTo("Papua New Guinea"));
            Assert.That(settings.District, Is.EqualTo("Lae"));
            Assert.That(settings.PageNumberStyle, Is.EqualTo("Devanagari"));
            Assert.That(settings.XMatterPackName, Is.EqualTo("SuperPaperSaver"));
            Assert.That(settings.Language1.Tag, Is.EqualTo("fr"));
            Assert.That(settings.Language1.Name, Is.EqualTo("Français"));
            Assert.That(settings.Language1.FontName, Is.EqualTo("Andika"));

            var reloaded = new CollectionSettings(settings.SettingsFilePath);
            Assert.That(
                reloaded.Country,
                Is.EqualTo("Papua New Guinea"),
                "Apply should have saved the collection to disk"
            );
            Assert.That(reloaded.Language1.Tag, Is.EqualTo("fr"));
        }

        /// <summary>
        /// Removing Language 3 empties the third slot, but the collection keeps the old language,
        /// font included, among its other languages, so books that still use it keep their font.
        /// </summary>
        [Test]
        public void Apply_Language3Removed_ItsFontKeptAmongOtherLanguages()
        {
            var settings = CreateCollectionSettings("ApplyLanguage3Removed");
            settings.Language3.ChangeTag("de");
            settings.Language3.FontName = "Charis SIL";
            settings.Save();
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["languages"]["language3"]["tag"],
                Is.EqualTo("de"),
                "Sanity check: the collection should start with German as Language 3"
            );

            values["languages"]["language3"] = null;
            Apply(values, settings);

            Assert.That(settings.Language3.Tag, Is.Empty);
            Assert.That(settings.Language3.FontName, Is.Empty);
            var reloaded = new CollectionSettings(settings.SettingsFilePath);
            var german = reloaded.AllLanguages.Skip(3).SingleOrDefault(l => l.Tag == "de");
            Assert.That(
                german,
                Is.Not.Null,
                "the removed language should be kept after the first three"
            );
            Assert.That(german.FontName, Is.EqualTo("Charis SIL"));
        }

        /// <summary>
        /// The React dialog posts every value back on OK, changed or not. Applying them must leave
        /// the collection as it was, and must not ask for a rename.
        /// </summary>
        [Test]
        public void Apply_UnchangedValues_NothingChanges()
        {
            var settings = CreateCollectionSettings("ApplyUnchanged");
            var before = CurrentValuesJson(settings);

            Apply((JObject)before.DeepClone(), settings);

            var after = CurrentValuesJson(settings);
            Assert.That(
                JToken.DeepEquals(before, after),
                Is.True,
                $"The values should not have moved.\nBefore: {before}\nAfter: {after}"
            );
            Assert.That(_renameRequests, Is.Empty);
            Assert.That(_teamCollectionRequests, Is.Empty);
            Assert.That(
                RobustFile.Exists(
                    DecodableReaderToolSettings.GetReaderToolsSettingsFilePath(settings)
                ),
                Is.False,
                "Showing the reader tools' default alphabet must not make their settings file"
            );
        }

        /// <summary>
        /// The alphabet and sentence punctuation share their file with the stages and levels,
        /// which only Reader Setup edits; saving the dialog must change just the two values.
        /// </summary>
        [Test]
        public void Apply_ChangedReaderToolsValues_WrittenIntoTheirFileKeepingTheRest()
        {
            var settings = CreateCollectionSettings("ApplyReaderTools");
            var path = DecodableReaderToolSettings.GetReaderToolsSettingsFilePath(settings);
            RobustFile.WriteAllText(
                path,
                "{\"letters\":\"a b c\",\"sentencePunct\":\"\",\"moreWords\":\"cab\",\"stages\":[{\"letters\":\"a b\",\"sightWords\":\"the\"}]}"
            );
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["readerTools"]["letters"],
                Is.EqualTo("a b c"),
                "Sanity check: the dialog should be shown the alphabet in the file"
            );
            values["readerTools"]["letters"] = "a b c ch d";
            values["readerTools"]["sentencePunct"] = "\\U0020";

            Apply(values, settings);

            var saved = JObject.Parse(RobustFile.ReadAllText(path));
            Assert.That((string)saved["letters"], Is.EqualTo("a b c ch d"));
            Assert.That((string)saved["sentencePunct"], Is.EqualTo("\\U0020"));
            Assert.That((string)saved["moreWords"], Is.EqualTo("cab"));
            Assert.That((string)saved["stages"][0]["letters"], Is.EqualTo("a b"));
            Assert.That((string)saved["stages"][0]["sightWords"], Is.EqualTo("the"));
        }

        /// <summary>
        /// With no reader tools file yet, saving an alphabet makes one from the reader tools'
        /// defaults.
        /// </summary>
        [Test]
        public void Apply_ReaderToolsValuesWithNoFile_FileMadeFromTheDefaults()
        {
            var settings = CreateCollectionSettings("ApplyReaderToolsNoFile");
            var path = DecodableReaderToolSettings.GetReaderToolsSettingsFilePath(settings);
            Assert.That(
                RobustFile.Exists(path),
                Is.False,
                "Sanity check: a new collection has no reader tools settings yet"
            );
            var values = CurrentValuesJson(settings);
            values["readerTools"]["letters"] = "a b c d";

            Apply(values, settings);

            var saved = JObject.Parse(RobustFile.ReadAllText(path));
            Assert.That((string)saved["letters"], Is.EqualTo("a b c d"));
            Assert.That(saved["levels"], Is.Not.Null);
        }

        /// <summary>
        /// A damaged reader tools file must not stop the user saving their other settings, and
        /// must not be written over.
        /// </summary>
        [Test]
        public void Apply_DamagedReaderToolsFile_OtherSettingsSavedAndFileLeftAlone()
        {
            var settings = CreateCollectionSettings("ApplyDamagedReaderTools");
            var path = DecodableReaderToolSettings.GetReaderToolsSettingsFilePath(settings);
            const string damaged = "{\"letters\":\"a b";
            RobustFile.WriteAllText(path, damaged);
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["readerTools"]["letters"],
                Is.EqualTo(""),
                "Sanity check: a damaged file's values show as empty"
            );
            Assert.That(
                (bool)values["readerTools"]["isUnreadable"],
                Is.True,
                "The dialog must be told not to offer the damaged file's values for editing"
            );
            values["frontBackMatter"]["country"] = "Kenya";

            Apply(values, settings);

            Assert.That(settings.Country, Is.EqualTo("Kenya"));
            Assert.That(RobustFile.ReadAllText(path), Is.EqualTo(damaged));
        }

        [Test]
        public void Apply_NewCollectionName_QueuesSanitizedRename()
        {
            var settings = CreateCollectionSettings("ApplyRename");
            var values = CurrentValuesJson(settings);
            values["advanced"]["collectionName"] = "New: Name";

            Apply(values, settings);

            Assert.That(_renameRequests, Is.EqualTo(new[] { "New- Name" }));
            Assert.That(
                settings.CollectionName,
                Is.EqualTo("ApplyRename"),
                "the rename moves the folder later; Apply only queues it"
            );
        }

        /// <summary>
        /// The GET reports a missing third language as null, so posting null back means the
        /// collection should have none.
        /// </summary>
        [Test]
        public void Apply_Language3Null_RemovesThirdLanguage()
        {
            var settings = CreateCollectionSettings("ApplyRemovesLanguage3");
            var setup = CurrentValuesJson(settings);
            setup["languages"]["language3"] = JObject.FromObject(
                new LanguageValues { Tag = "fr", Name = "French" },
                JsonSerializer.Create(CollectionSettingsApi.kCamelCaseSettings)
            );
            Apply(setup, settings);
            Assert.That(
                settings.Language3.Tag,
                Is.EqualTo("fr"),
                "Sanity check: the collection should start with a third language"
            );

            var values = CurrentValuesJson(settings);
            Assert.That(
                values["languages"]["language3"].Type,
                Is.EqualTo(JTokenType.Object),
                "Sanity check: the GET should report the third language"
            );
            values["languages"]["language3"] = JValue.CreateNull();
            Apply(values, settings);

            Assert.That(settings.Language3.Tag, Is.Empty);
            Assert.That(
                CurrentValuesJson(settings)["languages"]["language3"].Type,
                Is.EqualTo(JTokenType.Null)
            );
        }

        /// <summary>
        /// The GET reports a missing sign language as null, so posting null back means the
        /// collection should have none.
        /// </summary>
        [Test]
        public void Apply_SignLanguageNull_RemovesSignLanguage()
        {
            var settings = CreateCollectionSettings("ApplyRemovesSignLanguage");
            var setup = CurrentValuesJson(settings);
            setup["languages"]["signLanguage"] = JObject.FromObject(
                new SignLanguageValues { Tag = "ase", Name = "American Sign Language" },
                JsonSerializer.Create(CollectionSettingsApi.kCamelCaseSettings)
            );
            Apply(setup, settings);
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["languages"]["signLanguage"]?["tag"],
                Is.EqualTo("ase"),
                "Sanity check: the GET should report the sign language"
            );

            values["languages"]["signLanguage"] = JValue.CreateNull();
            Apply(values, settings);

            Assert.That(settings.SignLanguage.Tag, Is.Empty);
            Assert.That(
                CurrentValuesJson(settings)["languages"]["signLanguage"].Type,
                Is.EqualTo(JTokenType.Null)
            );
        }

        /// <summary>
        /// No point in letting them have the Nat lang 2 be the same as 1.
        /// </summary>
        [Test]
        public void Apply_Language3SameAsLanguage2_ClearsLanguage3()
        {
            var settings = CreateCollectionSettings("ApplyClearsDuplicateLanguage3");
            var values = CurrentValuesJson(settings);
            values["languages"]["language2"]["tag"] = "fr";
            values["languages"]["language3"] = JObject.FromObject(
                new LanguageValues { Tag = "fr", Name = "French" },
                JsonSerializer.Create(CollectionSettingsApi.kCamelCaseSettings)
            );

            Apply(values, settings);

            Assert.That(settings.Language2.Tag, Is.EqualTo("fr"));
            Assert.That(settings.Language3.Tag, Is.Empty);
            Assert.That(settings.Language3.Name, Is.Empty);
        }

        /// <summary>
        /// A pack that is no longer available gets replaced while saving.
        /// </summary>
        [Test]
        public void Apply_UnavailableXmatter_IsReplaced()
        {
            var settings = CreateCollectionSettings("ApplyXmatterCorrected");
            var values = CurrentValuesJson(settings);
            values["frontBackMatter"]["xmatter"] = "NoSuchXmatterPack";

            Apply(values, settings);

            Assert.That(settings.XMatterPackName, Is.Not.EqualTo("NoSuchXmatterPack"));
        }

        /// <summary>
        /// CollectionSettings leaves the places null for a collection whose file never carried
        /// them; the dialog gets empty strings instead, and posting those back saves them.
        /// </summary>
        [Test]
        public void Apply_PlacesAreNull_SavesThemAsEmptyStrings()
        {
            var settings = CreateCollectionSettings("ApplyNullPlaces");
            settings.Country = null;
            settings.Province = null;
            settings.District = null;
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["frontBackMatter"]["country"],
                Is.Empty,
                "Sanity check: the GET should send a string, not a null"
            );

            Apply(values, settings);

            Assert.That(settings.Country, Is.Empty);
            Assert.That(settings.Province, Is.Empty);
            Assert.That(settings.District, Is.Empty);
        }

        /// <summary>
        /// With an expired subscription the collection remembers its bookshelf only in memory
        /// (ExpiredBookshelf); saving any setting must still write it to the file, or the
        /// bookshelf is gone when the subscription is renewed (BL-15056).
        /// </summary>
        [Test]
        public void Apply_ExpiredSubscriptionBookshelf_StaysInTheFile()
        {
            var settings = CreateCollectionSettings("ApplyKeepsExpiredBookshelf");
            // What loading a collection with an expired subscription and a bookshelf leaves.
            settings.DefaultBookshelf = "";
            settings.ExpiredBookshelf = "rememberedShelf";

            Apply(CurrentValuesJson(settings), settings);

            Assert.That(
                RobustFile.ReadAllText(settings.SettingsFilePath),
                Does.Contain("bookshelf:rememberedShelf"),
                "the saved file should still carry the bookshelf"
            );
            Assert.That(
                settings.DefaultBookshelf,
                Is.Empty,
                "in memory it should stay hidden while the subscription is expired"
            );
            Assert.That(settings.ExpiredBookshelf, Is.EqualTo("rememberedShelf"));
        }

        /// <summary>
        /// The file is checked rather than a reloaded collection, because loading keeps the
        /// bookshelf only for an Enterprise subscription, which a test collection has not got.
        /// </summary>
        [Test]
        public void Apply_ChangedBookshelf_SavedToTheFile()
        {
            var settings = CreateCollectionSettings("ApplySavesBookshelf");
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["bloomLibrary"]["defaultBookshelf"],
                Is.Empty,
                "Sanity check: a new collection should have no bookshelf"
            );
            values["bloomLibrary"]["defaultBookshelf"] = "chosenShelf";

            Apply(values, settings);

            Assert.That(settings.DefaultBookshelf, Is.EqualTo("chosenShelf"));
            Assert.That(
                RobustFile.ReadAllText(settings.SettingsFilePath),
                Does.Contain("bookshelf:chosenShelf")
            );
        }

        [Test]
        public void Apply_NewSubscriptionCode_SavedToTheFile()
        {
            const string kTestEnterpriseCode = "Test-727011-1339";
            var settings = CreateCollectionSettings("ApplySavesSubscription");
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["subscription"]["code"],
                Is.Empty,
                "Sanity check: a new collection should have no subscription code"
            );
            values["subscription"]["code"] = kTestEnterpriseCode;

            Apply(values, settings);

            Assert.That(settings.Subscription.Code, Is.EqualTo(kTestEnterpriseCode));
            Assert.That(settings.Subscription.Tier, Is.EqualTo(SubscriptionTier.Enterprise));
            Assert.That(
                new CollectionSettings(settings.SettingsFilePath).Subscription.Code,
                Is.EqualTo(kTestEnterpriseCode),
                "Apply should have saved the new code to disk"
            );
        }

        /// <summary>
        /// A book downloaded from Bloom Library for editing gets its subscription with the right to
        /// its branding even when expired, which the code alone does not say. Posting the same code
        /// back must not replace that subscription with one made from the code.
        /// </summary>
        [Test]
        public void Apply_UnchangedSubscriptionCode_KeepsTheCollectionsSubscription()
        {
            var settings = CreateCollectionSettings("ApplyKeepsSubscription");
            var downloadedForEditing = Subscription.FromCollectionSettingsInfo(
                "Test-Expired-005691-4935",
                "Default",
                editingABlorgBook: true
            );
            settings.Subscription = downloadedForEditing;
            Assert.That(
                new Subscription(downloadedForEditing.Code).EditingBlorgBook,
                Is.False,
                "Sanity check: a subscription made from the code alone should lose the editing right"
            );

            Apply(CurrentValuesJson(settings), settings);

            Assert.That(settings.Subscription, Is.SameAs(downloadedForEditing));
        }

        /// <summary>
        /// A bookshelf belongs to a subscription, so a code for a different subscription clears it
        /// (BL-16904), even when its descriptor extends the old one. A code with the same
        /// descriptor (renewed), or a mistyped code that looks like the same subscription, keeps it.
        /// </summary>
        [TestCase(
            "Test-727011-1339",
            "Sample-361769-1209",
            "",
            TestName = "DifferentSubscription_ClearsBookshelf"
        )]
        [TestCase(
            "Fake-009926-0521",
            "Fake-LC-009926-1483",
            "",
            TestName = "ValidCodeWhoseDescriptorExtendsTheOld_ClearsBookshelf"
        )]
        [TestCase(
            "Test-727011-1339",
            "Test-727011-1338",
            "oldShelf",
            TestName = "SameDescriptor_KeepsBookshelf"
        )]
        [TestCase(
            "Test-727011-1339",
            "Test-727011-133",
            "oldShelf",
            TestName = "MistypedCodeForTheSameSubscription_KeepsBookshelf"
        )]
        public void Apply_ChangedSubscriptionCode_Bookshelf(
            string originalCode,
            string newCode,
            string expectedShelf
        )
        {
            var settings = CreateCollectionSettings("ApplyChangedSubscriptionBookshelf");
            settings.Subscription = new Subscription(originalCode);
            settings.DefaultBookshelf = "oldShelf";
            settings.Save();
            Assert.That(
                RobustFile.ReadAllText(settings.SettingsFilePath),
                Does.Contain("bookshelf:oldShelf"),
                "Sanity check: the file should start with a bookshelf"
            );
            Assert.That(
                settings.Subscription.GetIntegrityLabel(),
                Is.EqualTo("ok"),
                "Sanity check: the original code should be well-formed"
            );
            var values = CurrentValuesJson(settings);
            values["subscription"]["code"] = newCode;

            Apply(values, settings);

            Assert.That(settings.Subscription.Code, Is.EqualTo(newCode));
            Assert.That(settings.DefaultBookshelf, Is.EqualTo(expectedShelf));
            var savedFile = RobustFile.ReadAllText(settings.SettingsFilePath);
            if (expectedShelf == "")
                Assert.That(savedFile, Does.Not.Contain("bookshelf:"));
            else
                Assert.That(savedFile, Does.Contain("bookshelf:" + expectedShelf));
        }

        [Test]
        public void Apply_BookshelfSetToNone_RemovedFromTheFile()
        {
            var settings = CreateCollectionSettings("ApplyRemovesBookshelf");
            settings.DefaultBookshelf = "oldShelf";
            settings.Save();
            Assert.That(
                RobustFile.ReadAllText(settings.SettingsFilePath),
                Does.Contain("bookshelf:oldShelf"),
                "Sanity check: the file should start with a bookshelf"
            );
            var values = CurrentValuesJson(settings);
            values["bloomLibrary"]["defaultBookshelf"] = "";

            Apply(values, settings);

            Assert.That(settings.DefaultBookshelf, Is.Empty);
            Assert.That(
                RobustFile.ReadAllText(settings.SettingsFilePath),
                Does.Not.Contain("bookshelf:")
            );
        }

        [Test]
        public void Apply_ChangedAdministratorsInATeamCollection_SavedToTheFile()
        {
            var settings = CreateCollectionSettings("ApplySavesAdministrators");
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["teamCollection"]["administrators"],
                Is.Empty,
                "Sanity check: a new collection has no administrators"
            );
            values["teamCollection"]["administrators"] = "someone@example.com another@example.com";

            Apply(values, settings, currentCollectionIsTeamCollection: true);

            Assert.That(
                new CollectionSettings(settings.SettingsFilePath).AdministratorsDisplayString,
                Is.EqualTo("someone@example.com, another@example.com")
            );
        }

        /// <summary>
        /// Making a Team Collection copies the settings file into the shared folder, so it comes
        /// after the save; and it saves the settings again (ConnectToTeamCollection), so it comes
        /// before an expired subscription's bookshelf is hidden in memory (BL-15056).
        /// </summary>
        [Test]
        public void Apply_CreateInFolder_CreatesTeamCollectionAfterSavingAndBeforeHidingTheBookshelf()
        {
            const string kSharedFolder = @"C:\Dropbox";
            var settings = CreateCollectionSettings("ApplyCreatesTeamCollection");
            // What loading a collection with an expired subscription and a bookshelf leaves.
            settings.DefaultBookshelf = "";
            settings.ExpiredBookshelf = "rememberedShelf";
            var values = CurrentValuesJson(settings);
            Assert.That(
                (string)values["teamCollection"]["createInFolder"],
                Is.Empty,
                "Sanity check: the GET should not ask for a Team Collection"
            );
            values["frontBackMatter"]["country"] = "Kenya";
            values["teamCollection"]["createInFolder"] = kSharedFolder;
            string countryInFileWhenCreated = null;
            string fileAfterCreating = null;

            Apply(
                values,
                settings,
                onCreateTeamCollection: folder =>
                {
                    countryInFileWhenCreated = new CollectionSettings(
                        settings.SettingsFilePath
                    ).Country;
                    // As ConnectToTeamCollection does.
                    settings.Save();
                    fileAfterCreating = RobustFile.ReadAllText(settings.SettingsFilePath);
                }
            );

            Assert.That(_teamCollectionRequests, Is.EqualTo(new[] { kSharedFolder }));
            Assert.That(
                countryInFileWhenCreated,
                Is.EqualTo("Kenya"),
                "the collection should have been saved before the Team Collection was made"
            );
            Assert.That(
                fileAfterCreating,
                Does.Contain("bookshelf:rememberedShelf"),
                "the save made while creating the Team Collection should keep the bookshelf"
            );
            Assert.That(
                settings.DefaultBookshelf,
                Is.Empty,
                "in memory it should stay hidden while the subscription is expired"
            );
        }

        /// <summary>
        /// Pro tier is not allowed in a Team Collection, so a collection becoming one in the same
        /// save keeps its old subscription.
        /// </summary>
        [Test]
        public void Apply_ProSubscriptionWhileCreatingTeamCollection_IsRefused()
        {
            const string kProCode = "Fake-Pro-009926-2146";
            var settings = CreateCollectionSettings("ApplyProWhileCreatingTeamCollection");
            Assert.That(
                new Subscription(kProCode).Tier,
                Is.EqualTo(SubscriptionTier.Pro),
                "Sanity check: the code should be a Pro one"
            );
            var values = CurrentValuesJson(settings);
            values["subscription"]["code"] = kProCode;
            values["teamCollection"]["createInFolder"] = @"C:\Dropbox";

            Apply(values, settings);

            Assert.That(settings.Subscription.Code, Is.Not.EqualTo(kProCode));
            Assert.That(_teamCollectionRequests, Is.EqualTo(new[] { @"C:\Dropbox" }));
        }

        /// <summary>
        /// Pro tier is not allowed in a Team Collection; elsewhere it is applied.
        /// </summary>
        [TestCase(true, false)]
        [TestCase(false, true)]
        public void ApplySubscriptionAndBookshelf_ProSubscription_RefusedOnlyInATeamCollection(
            bool isTeamCollection,
            bool expectApplied
        )
        {
            var settings = CreateCollectionSettings("ApplyProSubscription" + isTeamCollection);
            var pro = Subscription.ForUnitTestWithOverrideTierOrDescriptor(
                SubscriptionTier.Pro,
                "Test-Pro-Subscription"
            );
            Assert.That(
                settings.Subscription.Descriptor,
                Is.Not.EqualTo(pro.Descriptor),
                "Sanity check: the collection should not already have this subscription"
            );

            CollectionSettingsUpdater.ApplySubscriptionAndBookshelf(
                pro,
                settings,
                isTeamCollection
            );

            Assert.That(
                settings.Subscription.Descriptor == pro.Descriptor,
                Is.EqualTo(expectApplied)
            );
        }

        /// <summary>
        /// The default QR caption follows the UI language, so posting it back unchanged must not
        /// store it, or it would stay in that language.
        /// </summary>
        [Test]
        public void Apply_UnchangedQrCaption_IsNotStored()
        {
            var settings = CreateCollectionSettings("ApplyQrCaption");
            Assert.That(
                settings.BadgeQrCodeLabel,
                Is.Null.Or.Empty,
                "Sanity check: a new collection has no caption of its own"
            );

            Apply(CurrentValuesJson(settings), settings);

            Assert.That(settings.BadgeQrCodeLabel, Is.Null.Or.Empty);
        }
    }
}
