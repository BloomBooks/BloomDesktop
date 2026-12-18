using System.IO;
using System.Reflection;
using Bloom;
using Bloom.TeamCollection;
using Bloom.Utils;
using BloomTemp;
using BloomTests.DataBuilders;
using Moq;
using NUnit.Framework;

namespace BloomTests.TeamCollection
{
    /// <summary>
    /// Whether constructing the TeamCollectionApi starts monitoring the collection's repo for a
    /// teammate's changes.
    /// </summary>
    [TestFixture]
    public class TeamCollectionApiMonitoringTests
    {
        /// <summary>
        /// In the running Bloom the API starts the repo watchers and handles their changes on idle.
        /// Under a console verb it starts neither: nothing would ever raise idle to handle the
        /// changes, and a teammate's change must not be applied in the middle of an unattended
        /// command.
        /// </summary>
        [TestCase(false, true, TestName = "Running Bloom: monitors the repo")]
        [TestCase(true, false, TestName = "Console verb: does not monitor the repo")]
        public void Constructor_StartsMonitoringOnlyOutsideConsoleMode(
            bool runningInConsoleMode,
            bool expectMonitoring
        )
        {
            var originalConsoleMode = Program.RunningInConsoleMode;
            using (var localFolder = new TemporaryFolder("TeamCollectionApiMonitoring_Local"))
            using (var repoFolder = new TemporaryFolder("TeamCollectionApiMonitoring_Repo"))
            {
                Directory.CreateDirectory(Path.Combine(repoFolder.FolderPath, "Books"));
                var tcManager = new Mock<ITeamCollectionManager>();
                var tc = new FolderTeamCollection(
                    tcManager.Object,
                    localFolder.FolderPath,
                    repoFolder.FolderPath
                );
                tcManager.SetupGet(m => m.CurrentCollection).Returns(tc);
                var ui = new NoUiThread();
                try
                {
                    Program.RunningInConsoleMode = runningInConsoleMode;
                    using (UiThread.ReplaceForTests(ui))
                    {
                        Assert.That(ui.HasIdleHandlers, Is.False, "SANITY: no idle handler yet");
                        Assert.That(IsMonitoring(tc), Is.False, "SANITY: not monitoring yet");

                        var builder = new TeamCollectionApiBuilder().WithDefaultMocks();
                        builder.MockTeamCollectionManager = tcManager;
                        builder.Build();

                        Assert.That(
                            ui.HasIdleHandlers,
                            Is.EqualTo(expectMonitoring),
                            expectMonitoring
                                ? "the running Bloom should handle repo changes on idle"
                                : "under a console verb nothing raises idle, so no handler should wait for it"
                        );
                        Assert.That(
                            IsMonitoring(tc),
                            Is.EqualTo(expectMonitoring),
                            expectMonitoring
                                ? "the running Bloom should watch the repo"
                                : "under a console verb the repo watchers should not start"
                        );

                        tc.Dispose();
                        Assert.That(
                            ui.HasIdleHandlers,
                            Is.False,
                            "disposing the collection should leave no idle handler"
                        );
                    }
                }
                finally
                {
                    Program.RunningInConsoleMode = originalConsoleMode;
                }
            }
        }

        /// <summary>
        /// Whether the collection's watchers are running. TeamCollection keeps this in a private
        /// field with no accessor, so this reads the field.
        /// </summary>
        private static bool IsMonitoring(Bloom.TeamCollection.TeamCollection tc)
        {
            var field = typeof(Bloom.TeamCollection.TeamCollection).GetField(
                "_monitoring",
                BindingFlags.Instance | BindingFlags.NonPublic
            );
            Assert.That(
                field,
                Is.Not.Null,
                "test setup: TeamCollection should still record whether it is monitoring"
            );
            return (bool)field.GetValue(tc);
        }
    }
}
