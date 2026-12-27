using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bloom.ToPalaso;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// How far Bloom is with something that the person started on the card of an AI program.
    /// </summary>
    public class AiSetupState
    {
        /// <summary>"installing" or "signingIn"</summary>
        public string step;

        /// <summary>How much of the download is done, from 0 to 1. Null if we cannot tell.</summary>
        public double? progress;

        /// <summary>Why it did not work, or null while it goes on.</summary>
        public string problem;
    }

    /// <summary>
    /// Installs AI programs and the programs that the Assistant itself needs, and has the person sign in to their AI, at most
    /// one thing at a time for each program.
    /// Knows how far each is, for the sidebar's settings.
    /// </summary>
    public class AiSetup : IDisposable
    {
        /// <summary>What Install, Cancel and GetState take in place of the id of an AI for AssistantPrograms.</summary>
        internal const string kHelperPrograms = "helperPrograms";

        private const string kInstalling = "installing";

        // Tests replace it.
        internal AssistantPrograms HelperPrograms = AssistantPrograms.Default;

        // Nobody tells us that the person has closed the web page without signing in.
        internal TimeSpan LongestSignIn = TimeSpan.FromMinutes(15);

        private readonly Func<string, AiProgram> _getProgram;
        private readonly string _downloads;
        private readonly HttpClient _httpClient;
        private readonly Action<string> _openInBrowser;

        // Protects these three. The states are by the id of the AI, for its card, and the work is by what GetProgramId returns,
        // since several AIs can use one program. A state without a source is that of something that failed.
        private readonly object _lock = new object();
        private readonly Dictionary<string, AiSetupState> _states =
            new Dictionary<string, AiSetupState>();
        private readonly Dictionary<string, CancellationTokenSource> _running =
            new Dictionary<string, CancellationTokenSource>();

        // The latest work for each program, which can still be coming to its end after Cancel.
        private readonly Dictionary<string, Task> _latestWork = new Dictionary<string, Task>();

        /// <summary>
        /// Gets the id of an AI and its new state, which is null when there is nothing going on, and
        /// nothing that failed.
        /// </summary>
        public Action<string, AiSetupState> Changed = (id, state) => { };

        /// <summary>The person has signed in. Gets the id of the program, and the account (see AiAccount.id).</summary>
        public Action<string, string> SignedIn = (id, account) => { };

        /// <summary>For Bloom itself.</summary>
        public AiSetup()
            : this(
                AiProgram.Get,
                Path.Combine(ProjectContext.AppDataPath, "AI programs to install"),
                // AiInstaller has timeouts of its own, since a download can take hours.
                new HttpClient { Timeout = Timeout.InfiniteTimeSpan },
                url => ProcessExtra.SafeStartInFront(url)
            ) { }

        /// <param name="downloads">where to download to. It need not exist.</param>
        internal AiSetup(
            Func<string, AiProgram> getProgram,
            string downloads,
            HttpClient httpClient,
            Action<string> openInBrowser
        )
        {
            _getProgram = getProgram;
            _downloads = downloads;
            _httpClient = httpClient;
            _openInBrowser = openInBrowser;
        }

        /// <summary>How far the AI with this id is. See Changed.</summary>
        public AiSetupState GetState(string id)
        {
            lock (_lock)
                return _states.GetValueOrDefault(id);
        }

        /// <summary>
        /// Install the program of an AI. Returns at once: the task is only for tests. The cards of all AIs that use this
        /// program show how far it is.
        /// </summary>
        public Task Install(string id)
        {
            if (id == kHelperPrograms)
                return StartInstalling(
                    id,
                    "SIL",
                    HelperPrograms.Install,
                    () => HelperPrograms.AreInstalled,
                    e =>
                        AiInstaller.DescribeProblemHere(e)
                        ?? "Bloom could not download them. Check your internet connection."
                );
            var program = _getProgram(id);
            return StartInstalling(
                id,
                program.Maker,
                program.Install,
                () => program.FindExe() != null,
                e => AiInstaller.DescribeProblem(e, program.Maker)
            );
        }

        /// <param name="maker">see AiProgram.Maker</param>
        private Task StartInstalling(
            string id,
            string maker,
            Func<AiInstaller, CancellationToken, Task> install,
            Func<bool> isInstalled,
            Func<Exception, string> describeProblem
        )
        {
            var ids = GetIdsWithSameProgram(id);
            return Start(
                id,
                ids,
                kInstalling,
                async cancel =>
                {
                    var folder = GetDownloadFolder(id);
                    double? lastReported = -1;
                    var installer = new AiInstaller(
                        maker,
                        folder,
                        _httpClient,
                        progress =>
                        {
                            // The download calls this for each piece, but nobody can see so small a step.
                            if (
                                progress == lastReported
                                || Math.Abs(progress - lastReported ?? 1) < 0.005
                            )
                                return;
                            lastReported = progress;
                            SetState(
                                ids,
                                new AiSetupState { step = kInstalling, progress = progress },
                                cancel
                            );
                        }
                    );
                    await install(installer, cancel);
                    if (!isInstalled())
                        throw new ApplicationException("The program is not where it should be");
                    DeleteDownloads(folder);
                },
                describeProblem
            );
        }

        /// <summary>
        /// Have the person sign in on the maker's web page. Returns at once: the task is only for tests.
        /// </summary>
        /// <param name="account">The account that the new one takes the place of (see AiAccount.id). If null, that is
        /// the one that the person chose, or the one that the program uses by itself.</param>
        public Task SignIn(string id, string account = null)
        {
            var isReplacing = account != null;
            var program = _getProgram(id);
            return Start(
                id,
                new[] { id },
                "signingIn",
                async cancel =>
                {
                    account ??= program.ChosenAccount ?? program.GetAccountFolders()[0];
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancel);
                    timeout.CancelAfter(LongestSignIn);
                    if (
                        !await program.SignIn(
                            program.FindExe(),
                            account,
                            _openInBrowser,
                            timeout.Token
                        )
                    )
                        throw new ApplicationException("Not signed in");
                    cancel.ThrowIfCancellationRequested();
                    SignedIn(id, account);
                },
                _ =>
                    isReplacing
                        ? "You did not finish signing in, so the account is still the old one."
                        : "You are not signed in yet."
            );
        }

        private string GetProgramId(string id) =>
            id == kHelperPrograms ? id : _getProgram(id).ProgramId;

        private string[] GetIdsWithSameProgram(string id) =>
            id == kHelperPrograms ? new[] { id } : _getProgram(id).IdsOfAisWithSameProgram;

        /// <param name="ids">of the AIs whose cards show how far it is</param>
        private Task Start(
            string id,
            string[] ids,
            string step,
            Func<CancellationToken, Task> work,
            Func<Exception, string> describeProblem
        )
        {
            var programId = GetProgramId(id);
            lock (_lock)
            {
                // The person clicked twice, or on the cards of two AIs that use this program.
                if (_running.ContainsKey(programId))
                    return Task.CompletedTask;
                var source = _running[programId] = new CancellationTokenSource();
                SetState(ids, new AiSetupState { step = step }, source.Token);
                return DoAfterLatestWork(
                    programId,
                    () => Work(programId, ids, step, work, describeProblem, source.Token)
                );
            }
        }

        /// <summary>Do something when the latest work for a program has ended. Call it inside the lock.</summary>
        private Task DoAfterLatestWork(string programId, Func<Task> work)
        {
            var latest = _latestWork.GetValueOrDefault(programId, Task.CompletedTask);
            return _latestWork[programId] = Task.Run(async () =>
            {
                await latest;
                await work();
            });
        }

        private async Task Work(
            string programId,
            string[] ids,
            string step,
            Func<CancellationToken, Task> work,
            Func<Exception, string> describeProblem,
            CancellationToken cancel
        )
        {
            AiSetupState end = null;
            try
            {
                await work(cancel);
            }
            catch (Exception e) when (!cancel.IsCancellationRequested)
            {
                // Without the message, which can quote the person's account.
                Logger.WriteEvent(
                    "AI chat: {0} {1} failed: {2}\n{3}",
                    step,
                    programId,
                    e.GetType(),
                    e.StackTrace
                );
                end = new AiSetupState { step = step, problem = describeProblem(e) };
            }
            catch (Exception)
            {
                // Cancel has done the rest.
                return;
            }
            lock (_lock)
            {
                if (cancel.IsCancellationRequested)
                    return;
                _running.Remove(programId);
            }
            SetState(ids, end, CancellationToken.None);
        }

        /// <summary>Remember and tell how far we are, unless the person has cancelled it.</summary>
        private void SetState(string[] ids, AiSetupState state, CancellationToken cancel)
        {
            lock (_lock)
            {
                if (cancel.IsCancellationRequested)
                    return;
                foreach (var id in ids)
                {
                    if (state == null)
                        _states.Remove(id);
                    else
                        _states[id] = state;
                    Changed(id, state);
                }
            }
        }

        /// <summary>
        /// Stop what goes on for an AI, or forget what failed, and delete what it downloaded.
        /// </summary>
        /// <returns>only for tests</returns>
        public Task Cancel(string id)
        {
            var programId = GetProgramId(id);
            lock (_lock)
            {
                var state = GetState(id);
                // It has ended in the meantime.
                if (state == null)
                    return Task.CompletedTask;
                StopWork(programId);
                SetState(
                    state.step == kInstalling ? GetIdsWithSameProgram(id) : new[] { id },
                    null,
                    CancellationToken.None
                );
                return DoAfterLatestWork(
                    programId,
                    () =>
                    {
                        DeleteDownloads(GetDownloadFolder(id));
                        return Task.CompletedTask;
                    }
                );
            }
        }

        private void StopWork(string programId)
        {
            lock (_lock)
                if (_running.Remove(programId, out var source))
                    source.Cancel();
        }

        private string GetDownloadFolder(string id) => Path.Combine(_downloads, GetProgramId(id));

        private static void DeleteDownloads(string folder)
        {
            try
            {
                if (Directory.Exists(folder))
                    RobustIO.DeleteDirectoryAndContents(folder);
            }
            catch (Exception e)
            {
                // The next installation uses the same folder, so it does not pile up.
                Logger.WriteError("AI chat could not delete a download", e);
            }
        }

        /// <summary>
        /// Stop everything, such as when the collection closes. What we have downloaded stays, so that the next
        /// attempt can go on from there.
        /// </summary>
        public void Dispose()
        {
            lock (_lock)
                foreach (var programId in _running.Keys.ToList())
                    StopWork(programId);
        }
    }
}
