using System;
using System.IO;
using Bloom;
using Bloom.Properties;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.Registration
{
    /// <summary>
    /// Where Bloom keeps the user's registration (Registration.json). A Bloom that names a user
    /// settings folder (--user-settings-folder, which the e2e launch fixture gives every Bloom it
    /// starts) keeps it there, so that registering in that Bloom never replaces the registration of
    /// whoever runs it (BL-17201).
    /// </summary>
    [TestFixture]
    public class RegistrationTests
    {
        private TemporaryFolder _folder;
        private string _usersOwnRegistrationFile;
        private byte[] _usersOwnRegistrationBefore;

        [SetUp]
        public void Setup()
        {
            // Settings.Default fixes its location when a setting is first read; make sure that
            // happened before a folder is named, so the test run's own settings stay put.
            var _ = Settings.Default.ShowExperimentalFeatures;
            _folder = new TemporaryFolder("RegistrationTests");
            _usersOwnRegistrationFile = Path.Combine(
                ProjectContext.AppDataPath,
                "Registration.json"
            );
            _usersOwnRegistrationBefore = File.Exists(_usersOwnRegistrationFile)
                ? File.ReadAllBytes(_usersOwnRegistrationFile)
                : null;
        }

        [TearDown]
        public void TearDown()
        {
            BloomSettingsProvider.SetUserSettingsFolder(null);
            _folder.Dispose();
        }

        [Test]
        public void GetRegistrationPath_NoFolderNamed_IsInTheUsersOwnBloomFolder()
        {
            BloomSettingsProvider.SetUserSettingsFolder(null);

            Assert.That(
                BloomSettingsProvider.GetRegistrationPath(),
                Is.EqualTo(_usersOwnRegistrationFile)
            );
            Assert.That(BloomSettingsProvider.MayBringInOlderSettings, Is.True);
        }

        [Test]
        public void GetRegistrationPath_FolderNamed_IsInThatFolder()
        {
            BloomSettingsProvider.SetUserSettingsFolder(_folder.Path);

            Assert.That(
                BloomSettingsProvider.GetRegistrationPath(),
                Is.EqualTo(Path.Combine(_folder.Path, "Registration.json"))
            );
            Assert.That(BloomSettingsProvider.MayBringInOlderSettings, Is.False);
        }

        [Test]
        public void Save_FolderNamed_WritesThereAndLeavesTheUsersOwnRegistrationAlone()
        {
            BloomSettingsProvider.SetUserSettingsFolder(_folder.Path);
            var registrationFile = Path.Combine(_folder.Path, "Registration.json");

            var registration = MakeRegistration();
            registration.FirstName = "Regina";
            registration.Surname = "Testwright";
            registration.Email = "regina.testwright@example.com";
            registration.Save();

            Assert.That(
                File.Exists(registrationFile),
                Is.True,
                "Registration.json was not written to the named folder"
            );
            Assert.That(File.ReadAllText(registrationFile), Does.Contain("Testwright"));
            AssertUsersOwnRegistrationUnchanged();

            // A new Bloom using the same folder reads back what this one saved.
            var reread = MakeRegistration();
            Assert.That(reread.FirstName, Is.EqualTo("Regina"));
            Assert.That(reread.Email, Is.EqualTo("regina.testwright@example.com"));
        }

        [Test]
        public void Constructor_FolderNamedAndEmpty_StartsUnregistered()
        {
            BloomSettingsProvider.SetUserSettingsFolder(_folder.Path);

            var registration = MakeRegistration();

            // Nothing is brought in from the user's own registration or from older Blooms'.
            Assert.That(registration.FirstName, Is.Empty);
            Assert.That(registration.Surname, Is.Empty);
            Assert.That(registration.Email, Is.Empty);
            Assert.That(registration.Organization, Is.Empty);
            Assert.That(registration.HowUsing, Is.Empty);
            Assert.That(registration.LaunchCount, Is.EqualTo(-1));
            AssertUsersOwnRegistrationUnchanged();
        }

        private static Bloom.Registration.Registration MakeRegistration()
        {
            var registration = new Bloom.Registration.Registration();
            // Its finalizer saves, which would write into a folder that TearDown has deleted.
            GC.SuppressFinalize(registration);
            return registration;
        }

        private void AssertUsersOwnRegistrationUnchanged()
        {
            if (_usersOwnRegistrationBefore == null)
            {
                Assert.That(
                    File.Exists(_usersOwnRegistrationFile),
                    Is.False,
                    "a Registration.json appeared in the user's own Bloom folder"
                );
            }
            else
            {
                Assert.That(
                    File.ReadAllBytes(_usersOwnRegistrationFile),
                    Is.EqualTo(_usersOwnRegistrationBefore),
                    "the user's own Registration.json changed"
                );
            }
        }
    }
}
