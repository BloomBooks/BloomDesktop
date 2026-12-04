using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Velopack;

namespace Bloom
{
    /// <summary>
    /// The one thing ApplicationUpdateSupport asks of Velopack's UpdateManager: look for an update,
    /// download it, and hand it over to be installed when Bloom exits. Everything Bloom decides
    /// around an update (whether to look, what to tell the user, whether to wait for approval, what
    /// to do when a download fails) is on Bloom's side of this interface, so a test can drive those
    /// decisions with a fake on the other side.
    /// </summary>
    internal interface IUpdateManager
    {
        /// <summary>
        /// Null when this Bloom is the newest on its channel; otherwise what there is to download.
        /// </summary>
        Task<UpdateInfo> CheckForUpdatesAsync();

        /// <summary>
        /// Download <paramref name="update"/>, saying how far along it is (0-100) as it goes.
        /// Throws OperationCanceledException when <paramref name="cancel"/> stops it.
        /// </summary>
        Task DownloadUpdatesAsync(
            UpdateInfo update,
            Action<int> progress,
            CancellationToken cancel
        );

        /// <summary>
        /// Install the downloaded update once Bloom has exited, and start the new Bloom afterwards
        /// when <paramref name="restart"/> is true. <paramref name="silent"/> hides Velopack's own
        /// progress window.
        /// </summary>
        void WaitExitThenApplyUpdates(VelopackAsset toApply, bool silent, bool restart);

        /// <summary>
        /// False for a manager that only pretends to install, so Bloom keeps no record of an
        /// update attempt that the next launch would report as failed.
        /// </summary>
        bool InstallsUpdates { get; }
    }

    /// <summary>
    /// Where ApplicationUpdateSupport finds out where to look for updates, and gets the
    /// IUpdateManager that looks there. Normally Velopack and the upgrade table on bloomlibrary.org
    /// (<see cref="VelopackUpdateSource"/>); in an e2e run that asks for one, or in a unit test, a
    /// <see cref="FakeUpdateSource"/>.
    /// </summary>
    internal interface IUpdateSource
    {
        /// <summary>
        /// Where this Bloom's updates are, from the upgrade table. <paramref name="forceReload"/>
        /// asks for the table again rather than a copy read earlier this session, because the user
        /// asked to check and is owed an answer about whether Bloom is online now.
        /// </summary>
        UpdateVersionTable.UpdateTableLookupResult LookupUpdateUrl(bool forceReload);

        /// <summary>
        /// The manager that looks for updates at <paramref name="updateUrl"/>.
        /// </summary>
        IUpdateManager MakeUpdateManager(string updateUrl, UpdateOptions options);
    }

    /// <summary>
    /// The real thing: the upgrade table on bloomlibrary.org, and Velopack's own UpdateManager.
    /// </summary>
    internal class VelopackUpdateSource : IUpdateSource
    {
        public UpdateVersionTable.UpdateTableLookupResult LookupUpdateUrl(bool forceReload)
        {
            if (Debugger.IsAttached)
            {
                // The url can actually also just be a path to where the deltas and RELEASES file are found.
                // When debugging this function we want this to be the directory where we build installers.
                var location = Assembly.GetExecutingAssembly().Location; // typically in output\debug
                var output = Path.GetDirectoryName(Path.GetDirectoryName(location));
                return new UpdateVersionTable.UpdateTableLookupResult
                {
                    URL = Path.Combine(output, "installer\\result"),
                };
            }
            return InstallerSupport.LookupUrlOfVelopackUpdate(forceReload);
        }

        public IUpdateManager MakeUpdateManager(string updateUrl, UpdateOptions options) =>
            new VelopackUpdateManager(new UpdateManager(updateUrl, options));

        private class VelopackUpdateManager : IUpdateManager
        {
            private readonly UpdateManager _manager;

            public VelopackUpdateManager(UpdateManager manager)
            {
                _manager = manager;
            }

            public Task<UpdateInfo> CheckForUpdatesAsync() => _manager.CheckForUpdatesAsync();

            public Task DownloadUpdatesAsync(
                UpdateInfo update,
                Action<int> progress,
                CancellationToken cancel
            ) => _manager.DownloadUpdatesAsync(update, progress, cancel);

            public void WaitExitThenApplyUpdates(
                VelopackAsset toApply,
                bool silent,
                bool restart
            ) => _manager.WaitExitThenApplyUpdates(toApply, silent, restart);

            public bool InstallsUpdates => true;
        }
    }

    /// <summary>
    /// What a <see cref="FakeUpdateSource"/> pretends the update server says.
    /// </summary>
    internal enum FakeUpdateScenario
    {
        /// There is nothing newer on this channel.
        UpToDate,

        /// There is a newer Bloom (<see cref="FakeUpdateSource.kVersionOffered"/>), and it downloads.
        UpdateAvailable,

        /// The upgrade table cannot be reached, as when the computer is offline.
        CannotConnect,

        /// There is a newer Bloom, but its download fails partway through.
        DownloadFails,
    }

    /// <summary>
    /// An update server that answers as a test asks, so a test can see what Bloom does with each
    /// answer without installing Bloom or reaching the internet. It is its own update manager, and
    /// it never installs anything: WaitExitThenApplyUpdates only records that Bloom asked for it.
    ///
    /// An e2e run chooses one with BLOOM_E2E_FAKE_UPDATES (see
    /// ApplicationUpdateSupport.UpdateSource); a unit test sets it directly.
    /// </summary>
    internal class FakeUpdateSource : IUpdateSource, IUpdateManager
    {
        /// <summary>
        /// The version that <see cref="FakeUpdateScenario.UpdateAvailable"/> and
        /// <see cref="FakeUpdateScenario.DownloadFails"/> offer: newer than any real Bloom, so it
        /// can never be mistaken for one.
        /// </summary>
        internal const string kVersionOffered = "99.9.9";

        /// <summary>
        /// How far <see cref="FakeUpdateScenario.DownloadFails"/> gets before it fails.
        /// </summary>
        internal const int kPercentReachedBeforeFailure = 40;

        private const string kFakeUpdateUrl = "https://fake-updates.invalid/bloom";

        /// <summary>
        /// The words of the exception that <see cref="FakeUpdateScenario.DownloadFails"/> throws.
        /// </summary>
        internal const string kDownloadFailureMessage =
            "Fake update download failed partway through";

        public FakeUpdateScenario Scenario { get; }

        /// <summary>
        /// True once Bloom has handed the downloaded update over to be installed on exit.
        /// </summary>
        public bool AskedToApplyUpdates { get; private set; }

        /// <summary>
        /// The restart argument of the last WaitExitThenApplyUpdates call.
        /// </summary>
        public bool AskedToRestartAfterApplying { get; private set; }

        public FakeUpdateSource(FakeUpdateScenario scenario)
        {
            Scenario = scenario;
        }

        /// <summary>
        /// The scenario that <paramref name="name"/> names, ignoring case ("upToDate",
        /// "updateAvailable", "cannotConnect", "downloadFails"). Throws for any other name, so a
        /// misspelled scenario fails the test at once rather than quietly reaching the real server.
        /// </summary>
        public static FakeUpdateSource FromName(string name)
        {
            // TryParse also accepts any number, so check that the result is a real scenario.
            if (
                !Enum.TryParse<FakeUpdateScenario>(name, true, out var scenario)
                || !Enum.IsDefined(scenario)
            )
                throw new ArgumentException($"Unknown fake update scenario '{name}'");
            return new FakeUpdateSource(scenario);
        }

        public UpdateVersionTable.UpdateTableLookupResult LookupUpdateUrl(bool forceReload)
        {
            if (Scenario == FakeUpdateScenario.CannotConnect)
            {
                return new UpdateVersionTable.UpdateTableLookupResult
                {
                    Error = new WebException(
                        "Fake update server: no connection",
                        WebExceptionStatus.NameResolutionFailure
                    ),
                };
            }
            return new UpdateVersionTable.UpdateTableLookupResult { URL = kFakeUpdateUrl };
        }

        public IUpdateManager MakeUpdateManager(string updateUrl, UpdateOptions options) => this;

        public Task<UpdateInfo> CheckForUpdatesAsync()
        {
            if (Scenario == FakeUpdateScenario.UpToDate)
                return Task.FromResult<UpdateInfo>(null);
            var target = new VelopackAsset
            {
                PackageId = "Bloom",
                Version = NuGet.Versioning.SemanticVersion.Parse(kVersionOffered),
                Type = VelopackAssetType.Full,
                FileName = $"Bloom-{kVersionOffered}-full.nupkg",
                Size = 90 * 1024 * 1024,
            };
            return Task.FromResult(
                new UpdateInfo(target, false, null, Array.Empty<VelopackAsset>())
            );
        }

        public Task DownloadUpdatesAsync(
            UpdateInfo update,
            Action<int> progress,
            CancellationToken cancel
        )
        {
            cancel.ThrowIfCancellationRequested();
            progress(0);
            if (Scenario == FakeUpdateScenario.DownloadFails)
            {
                progress(kPercentReachedBeforeFailure);
                throw new IOException(kDownloadFailureMessage);
            }
            progress(100);
            return Task.CompletedTask;
        }

        public void WaitExitThenApplyUpdates(VelopackAsset toApply, bool silent, bool restart)
        {
            AskedToApplyUpdates = true;
            AskedToRestartAfterApplying = restart;
        }

        public bool InstallsUpdates => false;
    }
}
