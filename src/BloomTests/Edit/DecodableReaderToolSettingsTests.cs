using System;
using System.IO;
using Bloom;
using Bloom.Collection;
using Bloom.Edit;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.Edit
{
    [TestFixture]
    public class DecodableReaderToolSettingsTests
    {
        // A private-use tag, so that the file this test puts in Bloom's app data folder can never
        // be one that a developer's own Bloom uses.
        private const string kTag = "qaa-x-bl16079";

        private TemporaryFolder _folder;
        private string _appDataSettingsPath;

        [SetUp]
        public void SetUp()
        {
            _folder = new TemporaryFolder("DecodableReaderToolSettingsTests");
            _appDataSettingsPath = Path.Combine(
                ProjectContext.GetBloomAppDataFolder(),
                DecodableReaderToolSettings.ReaderToolsSettingsPrefix + kTag + ".json"
            );
        }

        [TearDown]
        public void TearDown()
        {
            foreach (var file in Directory.GetFiles(_folder.Path, "*", SearchOption.AllDirectories))
                File.SetAttributes(file, FileAttributes.Normal);
            _folder.Dispose();
            if (RobustFile.Exists(_appDataSettingsPath))
                RobustFile.Delete(_appDataSettingsPath);
        }

        /// <summary>
        /// BL-16079: a collection whose reader tools settings file is read-only, while Bloom's app
        /// data folder holds a newer one for the same language (from a reader tools BloomPack),
        /// must still open. Opening a collection calls CopyRelevantNewReaderSettings, and an
        /// exception from it stops the collection from opening.
        /// </summary>
        [Test]
        public void CopyRelevantNewReaderSettings_CollectionFileReadOnly_DoesNotThrowAndKeepsFile()
        {
            var settings = new CollectionSettings(
                new NewCollectionSettings()
                {
                    PathToSettingsFile = CollectionSettings.GetPathForNewSettings(
                        _folder.Path,
                        "ReadOnlyReaderSettings"
                    ),
                    Language1Tag = kTag,
                }
            );
            var collectionSettingsPath = DecodableReaderToolSettings.GetReaderToolsSettingsFilePath(
                settings
            );
            const string collectionJson = "{\"letters\":\"a b c\"}";
            RobustFile.WriteAllText(collectionSettingsPath, collectionJson);
            File.SetLastWriteTime(collectionSettingsPath, DateTime.Now.AddDays(-2));
            File.SetAttributes(collectionSettingsPath, FileAttributes.ReadOnly);

            RobustFile.WriteAllText(_appDataSettingsPath, "{\"letters\":\"x y z\"}");
            File.SetLastWriteTime(_appDataSettingsPath, DateTime.Now.AddDays(-1));

            Assert.DoesNotThrow(() =>
                DecodableReaderToolSettings.CopyRelevantNewReaderSettings(settings)
            );
            Assert.That(RobustFile.ReadAllText(collectionSettingsPath), Is.EqualTo(collectionJson));
        }
    }
}
