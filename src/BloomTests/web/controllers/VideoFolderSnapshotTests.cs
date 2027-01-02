using System;
using System.IO;
using Bloom.web.controllers;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// Tests for how SignLanguageApi tells which of a book's videos were changed in another program
    /// while Bloom's window was inactive (VideoFolderSnapshot).
    /// </summary>
    [TestFixture]
    public class VideoFolderSnapshotTests
    {
        private TemporaryFolder _bookFolder;
        private string _videoFolder;

        /// <summary>Makes a book folder with an empty video folder.</summary>
        [SetUp]
        public void Setup()
        {
            _bookFolder = new TemporaryFolder("VideoFolderSnapshotTests");
            _videoFolder = Path.Combine(_bookFolder.Path, "video");
            Directory.CreateDirectory(_videoFolder);
        }

        /// <summary>Deletes the book folder.</summary>
        [TearDown]
        public void TearDown()
        {
            _bookFolder.Dispose();
        }

        private string MakeVideo(string name, string content, DateTime time)
        {
            var path = Path.Combine(_videoFolder, name);
            File.WriteAllText(path, content);
            File.SetCreationTimeUtc(path, time);
            File.SetLastWriteTimeUtc(path, time);
            return path;
        }

        /// <summary>
        /// A video that Bloom adds while the window is inactive, such as the copy that a paste
        /// makes (BL-17570), was not there when the window was deactivated, so it is no outside
        /// edit, however new its times are.
        /// </summary>
        [Test]
        public void ChangedFiles_VideoAddedSinceSnapshot_IsNotChanged()
        {
            MakeVideo("old.mp4", "old video", DateTime.UtcNow.AddHours(-1));
            var snapshot = VideoFolderSnapshot.Take(_bookFolder.Path);

            MakeVideo("old-1.mp4", "pasted video", DateTime.UtcNow);
            MakeVideo("imported.webm", "imported video", DateTime.UtcNow);

            Assert.That(snapshot.ChangedFiles(), Is.Empty);
        }

        /// <summary>
        /// A video that another program wrote while the window was inactive is changed.
        /// </summary>
        [TestCase("edited.mp4")]
        [TestCase("edited.webm")]
        public void ChangedFiles_VideoWrittenSinceSnapshot_IsChanged(string name)
        {
            var path = MakeVideo(name, "original", DateTime.UtcNow.AddHours(-1));
            MakeVideo("untouched.mp4", "untouched", DateTime.UtcNow.AddHours(-1));
            var snapshot = VideoFolderSnapshot.Take(_bookFolder.Path);

            File.WriteAllText(path, "edited in another program");

            Assert.That(snapshot.ChangedFiles(), Is.EqualTo(new[] { path }));
        }

        /// <summary>
        /// A video that the user replaced with another file that is older (a copy in File
        /// Explorer keeps the copied file's write time) is changed too, though none of its times
        /// is later than when the window was deactivated.
        /// </summary>
        [Test]
        public void ChangedFiles_VideoReplacedByOlderFile_IsChanged()
        {
            var path = MakeVideo("replaced.mp4", "original", DateTime.UtcNow.AddHours(-1));
            var snapshot = VideoFolderSnapshot.Take(_bookFolder.Path);

            File.WriteAllText(path, "another video");
            File.SetLastWriteTimeUtc(path, DateTime.UtcNow.AddDays(-30));

            Assert.That(snapshot.ChangedFiles(), Is.EqualTo(new[] { path }));
        }

        /// <summary>
        /// A video that was deleted while the window was inactive is not on any page that could
        /// show a newer version of it, so it is not changed.
        /// </summary>
        [Test]
        public void ChangedFiles_VideoDeletedSinceSnapshot_IsNotChanged()
        {
            var path = MakeVideo("deleted.mp4", "original", DateTime.UtcNow.AddHours(-1));
            var snapshot = VideoFolderSnapshot.Take(_bookFolder.Path);

            File.Delete(path);

            Assert.That(snapshot.ChangedFiles(), Is.Empty);
        }

        /// <summary>
        /// A book without a video folder has no videos to change, and taking its snapshot does
        /// not make the folder.
        /// </summary>
        [Test]
        public void Take_BookWithoutVideoFolder_RecordsNothingAndMakesNoFolder()
        {
            Directory.Delete(_videoFolder);
            var snapshot = VideoFolderSnapshot.Take(_bookFolder.Path);

            Assert.That(Directory.Exists(_videoFolder), Is.False);
            Directory.CreateDirectory(_videoFolder);
            MakeVideo("new.mp4", "new video", DateTime.UtcNow);
            Assert.That(snapshot.ChangedFiles(), Is.Empty);
        }
    }
}
