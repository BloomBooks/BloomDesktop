using System.Diagnostics;
using BloomFreezeDoctor.Gathering;
using BloomFreezeDoctor.Outbox;
using SIL.IO;
// Aliased rather than imported plainly, so uses below still read as Protocol.DoctorSignals - it is worth
// saying at each use that this is the shared wire format, not something local to the Doctor.
using Protocol = BloomFreezeDoctor.Protocol;

namespace BloomFreezeDoctor;

/// <summary>
/// What came of a person pressing "Report now".
///
/// Three distinct answers, and the middle one is the reason this is not just a string: a report can be
/// safely gathered and queued without being filed yet — offline, over the daily cap, or another process
/// is draining the queue — and telling somebody that FAILED, when their report is sitting on disk about
/// to go, is a good way to have them try again and again.
/// </summary>
/// <param name="IssueId">The card, if the tracker accepted it there and then.</param>
/// <param name="Queued">True if it is safely on disk and will be sent later.</param>
/// <param name="BloomHadGone">
/// True if nothing was gathered because the Bloom the person asked about is no longer the one running.
/// </param>
public readonly record struct ReportNowResult(
    string? IssueId,
    bool Queued,
    bool BloomHadGone = false
);

/// <summary>What the window needs to render, published by the supervisor as things change.</summary>
public sealed record DoctorStatus
{
    /// <summary>One line per watched Bloom, in the card's own vocabulary: Running, Frozen, and so on.</summary>
    public required IReadOnlyList<string> BloomLines { get; init; }

    /// <summary>A line about the outbox when it is not empty, or null.</summary>
    public string? OutboxLine { get; init; }

    /// <summary>The most recent thing that happened, for the bottom of the window.</summary>
    public string? LastEvent { get; init; }
}

/// <summary>
/// The Doctor's brain: finds Blooms, watches each one, and when a watcher asks for a report, gathers it,
/// queues it, and tries to file it.
///
/// Everything here runs off the UI thread. That is a hard requirement rather than a preference: the
/// Doctor has a visible window, and a Freeze Doctor whose own window goes white while it diagnoses a
/// freeze would be its own worst advertisement.
/// </summary>
public sealed class DoctorSupervisor : IDisposable
{
    /// <summary>The process name we look for unless told otherwise. See <see cref="_targetProcessNames"/>.</summary>
    public const string DefaultTargetProcessName = "Bloom";

    /// <summary>How often to look for Blooms that have started or gone away.</summary>
    private static readonly TimeSpan DiscoveryInterval = TimeSpan.FromSeconds(5);

    /// <summary>How often to try the outbox again while we are running and it is not empty.</summary>
    private static readonly TimeSpan DrainInterval = TimeSpan.FromMinutes(5);

    /// <summary>
    /// How long to stay alive after the last Bloom has gone, if reports are still waiting to be sent.
    /// The Doctor is never *pinned* by this — it is a courtesy window in case the network comes back, not
    /// a dependency.
    /// </summary>
    private static readonly TimeSpan LingerForOutbox = TimeSpan.FromMinutes(10);

    private readonly ReportOutbox _outbox;
    private readonly string _project;
    private readonly string _targetProcessName;

    /// <summary>
    /// Every process name that might BE Bloom, because "Bloom" alone is wrong for most of our users:
    /// Bloom's installer renames the executable per channel (`Bloom$(channel).exe` in build/Bloom.proj), so
    /// an Alpha install runs as `BloomAlpha` and a Beta one as `BloomBeta`. Matching only "Bloom" would
    /// find nothing on those channels - which are precisely where we most want the Doctor, and the only
    /// ones where the freeze simulator is allowed - and discovery would then treat the Bloom it had just
    /// adopted as gone and drop its watcher.
    ///
    /// So the set starts from what we were told and LEARNS: adopting a process adds that process's own name,
    /// which needs no list kept up to date and cannot go stale. The seeded channel names below only matter
    /// for a Doctor started by hand with no Bloom to adopt, and `--target-name` narrows that when a
    /// developer's machine also runs a real Bloom of another channel.
    ///
    /// **A deliberate consequence:** because the set is not narrowed to the channel that started us, a
    /// Doctor Bloom launched will, once that Bloom has gone, adopt whatever other Bloom it finds - including
    /// an install of a different channel, whose freezes it will then file real cards about. That reads like
    /// a bug and is a decision: a freeze we notice by accident is still a freeze we would otherwise never
    /// have heard about, and that is the whole point of the tool. Do not narrow this to the starting
    /// executable without new information.
    /// </summary>
    private readonly HashSet<string> _targetProcessNames = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// The process names this Doctor will watch. Exposed so a test can assert on the scoping, which is
    /// otherwise only observable by running a Doctor next to a real Bloom of another channel and seeing
    /// whether it adopts it — not a thing to discover the hard way, since with `--force` it would then be
    /// willing to file cards about somebody's real work.
    /// </summary>
    public IReadOnlyCollection<string> TargetProcessNamesForTests
    {
        get
        {
            lock (_lock)
                return _targetProcessNames.ToList();
        }
    }
    private readonly bool _forceFiling;

    /// <summary>
    /// The one Bloom this Doctor watches, or null when it is watching none.
    ///
    /// **One, deliberately.** End users run a single Bloom - the channels share a single-instance mutex, so
    /// running two at once takes either the Ctrl-key trick or `--automation`. Watching several would mean
    /// bookkeeping keyed by process id, where every stale entry is a place for a report to be silenced or
    /// duplicated, all for a case almost nobody is in. A second Bloom is simply not adopted; the Doctor
    /// says so in its log rather than pretending it never saw it.
    ///
    /// What this costs: if a second Bloom is running and holds the single-instance token, the Doctor
    /// cannot see it, so "Restart Bloom" may end the Bloom it watches and still fail to start a new one.
    /// </summary>
    private BloomTargetWatcher? _watcher;

    /// <summary>
    /// For each of the last few Blooms adopted, oldest first, the dump taken when it first looked frozen,
    /// for a report gathered after it has gone. See <see cref="EarlyFreezeDump"/>.
    ///
    /// Not just the watched Bloom's: a user who ends a frozen Bloom often starts it again at once, and the
    /// new one can be adopted before the report about the old one, still reading the Event Log, claims its
    /// dump. Guarded by <see cref="_lock"/>.
    /// </summary>
    private readonly List<EarlyFreezeDump> _earlyDumps = new();

    /// <summary>
    /// How many Blooms' <see cref="_earlyDumps"/> are kept: enough for a quick restart or two while the
    /// report about the first is gathered. An unclaimed dump is held on disk until it drops off the end.
    /// </summary>
    private const int EarlyDumpsKept = 3;

    /// <summary>Where the Doctor puts its working files: early dumps and reports being gathered.</summary>
    private static string TempRoot => Path.Combine(Path.GetTempPath(), "BloomFreezeDoctor");

    /// <summary>Whether we have already said in the log that a second Bloom is going unwatched.</summary>
    private bool _notedASecondBloom;

    /// <summary>
    /// Each watched Bloom's probe, kept beside its watcher for two reasons: so the discovery sweep can
    /// examine an exit itself rather than only hoping the watcher gets one more tick first (see
    /// <see cref="Discover"/>), and so the handle each probe holds has a definite owner.
    ///
    /// **An entry here means nobody has claimed that Bloom's death yet.** Claiming it removes the entry
    /// and takes over releasing the handle, because the handle is what supplies a dead process's exit code
    /// and must outlive the death by as long as the examination takes.
    /// </summary>
    private WindowsTargetProbe? _probe;
    private readonly object _lock = new();
    private readonly CancellationTokenSource _stopping = new();

    // Explicitly System.Threading timers, not System.Windows.Forms ones. The distinction is the whole
    // point: these must tick on the thread pool, because a Doctor that did its work on the UI thread
    // would freeze its own window while diagnosing a freeze.
    private System.Threading.Timer? _discovery;
    private System.Threading.Timer? _drain;

    /// <summary>
    /// The event Bloom sets when it starts, so we look immediately instead of at the next sweep. Held for
    /// the Doctor's lifetime because we create it: Bloom announces into it whether or not anyone is
    /// listening, and a handle of ours is what makes sure there is something to announce into.
    /// </summary>
    private EventWaitHandle? _bloomStarted;

    /// <summary>Registration for the wait above, so it can be undone on the way out.</summary>
    private RegisteredWaitHandle? _bloomStartedWait;

    // The flags below describe the ONE watched Bloom, and are reset when a new one is adopted. With a
    // single target there is nothing to key by process id and nothing to go stale.

    /// <summary>
    /// A duration rounded hard, so that repeated slow sweeps read as the same shape of slowness and get
    /// reported once rather than every five seconds with a different number of milliseconds.
    /// </summary>
    private static string Bucket(long milliseconds)
    {
        if (milliseconds < 100)
            return "fast";
        if (milliseconds < 1000)
            return "sub-second";
        return $"{milliseconds / 1000}s";
    }

    /// <summary>A command line cut to a length that belongs in a log line.</summary>
    private static string Shorten(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
            return "(no command line)";
        return text!.Length <= 120 ? text : text.Substring(0, 120) + "...";
    }

    /// <summary>
    /// Asked at the end of every gather what identifies this problem, and answers only for a crash whose
    /// verdict did not already know.
    ///
    /// The crash-dump path is why this is resolved late rather than up front: it begins gathering while
    /// Bloom is still alive and blocked waiting for its dump, so the event naming the exception does not
    /// exist yet. It does by the time the collectors have finished.
    ///
    /// Returns null for a freeze without touching the event log - there is nothing there to find, and a
    /// scan of the Application log is not free. See <see cref="MayHaveALateCrashIdentity"/>.
    /// </summary>
    private static string? LateCrashIdentity(GatherContext context)
    {
        if (!MayHaveALateCrashIdentity(context.Verdict))
            return null;
        return WindowsExitEvidenceCollector.CrashSignatureFor(
            context.Target.ProcessId,
            DateTime.Now,
            SafeFileName(context.Target.ExePath)
        );
    }

    /// <summary>
    /// Whether a report may be identified by the crash that ended Bloom. Only a death can be, and not a death
    /// during a freeze: that report joins the freeze's card, which is identified by its UI thread (see
    /// ReportFingerprint.FamilyOf), even when an exception was what finally ended the process.
    /// </summary>
    internal static bool MayHaveALateCrashIdentity(DetectorVerdict verdict) =>
        verdict.State == TargetState.Exited
        && ReportFingerprint.FamilyOf(verdict.Report) != ReportFingerprint.FreezeFamily;

    /// <summary>
    /// What we have already said about a process we could not describe, so that it is said once rather than
    /// every sweep. See <see cref="DeclineNotes"/>.
    /// </summary>
    private readonly DeclineNotes _declined = new();

    /// <summary>
    /// The same, for things the sweep says about ITSELF rather than about a particular process - finding no
    /// candidates at all, or failing outright. A separate instance because each one remembers a single
    /// subject: sharing one would have the two kinds of note evicting each other, so a run that alternated
    /// between them would report both every five seconds.
    /// </summary>
    private readonly DeclineNotes _sweepNotes = new();

    /// <summary>True once we have started its crash dump, so one crash produces one dump.</summary>
    private bool _dumpRequested;

    /// <summary>True once its zombie evidence is gathered, which is what unlocks ending it.</summary>
    private bool _zombieReported;

    /// <summary>True once we have tried to end it, so we do not keep hammering at it.</summary>
    private bool _zombieEnded;

    /// <summary>
    /// Blooms we asked to stop - whether by our own zombie policy or because somebody pressed "Restart
    /// Bloom". Their deaths are our doing, so they are not news and must not be reported.
    ///
    /// Without this the Doctor files a second card about a death it caused itself: a frozen Bloom is
    /// reported, somebody presses Restart, the button ends that Bloom, and the exit examination then
    /// dutifully reports "UI froze, then the process died" as a fresh problem - two cards for one incident,
    /// the second of them describing our own action as a bug. See ExitExamination.WeCausedIt.
    /// </summary>
    private bool _weAskedItToStop;

    /// <summary>
    /// True once its death has been claimed, so one death produces one examination.
    ///
    /// Claimed under the same lock that reads <see cref="_weAskedItToStop"/>, because the watcher keeps
    /// ticking until it is disposed: a tick arriving between "the sweep noticed the process had gone" and
    /// "the sweep examined it" would otherwise find the asked-to-stop flag already cleared and file a card
    /// about a death we had caused ourselves.
    /// </summary>
    private bool _exitExamined;

    /// <summary>
    /// How many gathers or examinations are in flight. The Doctor must not decide it has nothing left to do
    /// while it is still busy: a crash is precisely when it has least left to watch and most left to do, so
    /// without this it would notice the process was gone, conclude there was nothing to watch, and exit -
    /// cancelling the examination of the very crash it had just seen.
    /// </summary>
    private int _workInFlight;

    /// <summary>Set by `--never-end-zombies`, for anyone who would rather we only ever observed.</summary>
    private readonly bool _neverEndZombies;
    private DateTimeOffset? _lastBloomSeenAt;
    private string? _lastEvent;

    /// <summary>
    /// Creates the supervisor.
    /// </summary>
    /// <param name="project">Tracker project to file into — `AUT` while testing, `BL` in earnest.</param>
    /// <param name="targetProcessName">
    /// Process name to watch, "Bloom" in production. Overridable so the freeze stub can stand in for
    /// Bloom during testing, which is the only way to exercise this without breaking a real Bloom.
    /// </param>
    /// <param name="forceFiling">
    /// Files reports even from developer builds. For deliberate end-to-end tests only; without it a
    /// developer machine gathers to disk and never files, which is what keeps our own work off the
    /// tracker.
    /// </param>
    public DoctorSupervisor(
        string project = "BL",
        string targetProcessName = DefaultTargetProcessName,
        bool forceFiling = false,
        ReportOutbox? outbox = null,
        bool neverEndZombies = false,
        bool targetNameWasGiven = false
    )
    {
        _project = project;
        _targetProcessName = targetProcessName;
        _targetProcessNames.Add(targetProcessName);
        // Only when nobody named a specific target: `--target-name` exists so the freeze stub can stand in
        // for Bloom, and widening that would have us adopt a real Bloom in the middle of a test.
        //
        // The test is whether the flag was GIVEN, not whether its value differs from the default - only the
        // former expresses "nobody named a specific target". `--target-name Bloom` equals the default, so a
        // value comparison would widen to every channel; on a developer's machine that also runs a real
        // Alpha - an ordinary arrangement, and exactly where the simulator is used - the Doctor would then
        // watch that real Bloom, and with `--force` would be willing to file cards about it.
        if (!targetNameWasGiven && targetProcessName == DefaultTargetProcessName)
        {
            // Every installed channel, from the one list StatusForm's restart search also uses. The default
            // name added above is Release's, so this mostly adds the suffixed channels.
            foreach (var name in BloomChannel.InstalledBloomProcessNames)
                _targetProcessNames.Add(name);
        }
        _forceFiling = forceFiling;
        _outbox = outbox ?? new ReportOutbox();
        _neverEndZombies = neverEndZombies;
    }

    /// <summary>Raised after an attempt to end a stuck Bloom, so the window can say what happened.</summary>
    public event EventHandler<ZombieEndOutcome>? ZombieEnded;

    /// <summary>Raised whenever the status changes, so the window can redraw. Fires on a background thread.</summary>
    public event EventHandler<DoctorStatus>? StatusChanged;

    /// <summary>Raised when a report has been filed, so the window can say so and offer a restart.</summary>
    public event EventHandler<string>? ReportFiled;

    /// <summary>
    /// Raised when a report was gathered and deliberately NOT filed - a developer or automation build, or
    /// a Bloom under a debugger. Carries the folder it was saved in.
    ///
    /// A separate event from <see cref="ReportFiled"/> rather than a flag on it, because the two need
    /// quite different words: "the tracker has been told" versus "nothing was sent, and here is where to
    /// look". Without it the Doctor does all of its work and then shows nothing - on precisely the runs a
    /// developer uses to test it. Silence reads as failure.
    /// </summary>
    public event EventHandler<string>? ReportSavedWithoutFiling;

    /// <summary>
    /// Raised with the full path of each Bloom we start watching, so the window knows which Bloom to
    /// restart.
    ///
    /// Raised from here rather than from the `--adopt` path in Program.Main, because every route into a
    /// watcher passes through this one place: a Doctor started by hand, or watching a second Bloom it found
    /// by discovery, would otherwise learn no path at all and fall back to scanning the installed layouts -
    /// where "Restart Bloom" relaunches an installed Release build instead of the developer build that just
    /// froze.
    /// </summary>
    public event EventHandler<string>? WatchingBloomAt;

    /// <summary>Raised when the Doctor has nothing left to do and should exit.</summary>
    public event EventHandler? NothingLeftToDo;

    /// <summary>The queue of reports waiting to be sent.</summary>
    public ReportOutbox Outbox => _outbox;

    /// <summary>
    /// Ends a Bloom because a person asked us to - the "Restart Bloom" button clearing the way for a new
    /// one. Goes through the supervisor rather than straight to <see cref="ZombieEnder"/> so that the death
    /// is recorded as our own doing and is not then reported as a problem; see
    /// <see cref="_weAskedItToStop"/>.
    /// </summary>
    public ZombieEndOutcome EndBloomAtSomebodysRequest(ProcessIdentity bloom)
    {
        // A Bloom we are NOT watching is refused outright. This is the one path in the Doctor that kills a
        // process a person named, and by the time the click arrives the Bloom may already have gone - and
        // its id passed to another process, even one the Doctor has since adopted, which the person was
        // never asked about. Killing on that basis is how you end somebody's unrelated program.
        lock (_lock)
        {
            if (!IsWatching(bloom))
                return ZombieEndOutcome.AlreadyGone;
            _weAskedItToStop = true;
        }
        return ZombieEnder.End(bloom);
    }

    /// <summary>
    /// The Blooms we are watching that are still running, and what state each is in.
    ///
    /// The window needs this because Bloom is single-instance: a new one cannot start while an old one
    /// still holds the token, so "Restart Bloom" without this check starts a process that exits a few
    /// seconds later. What the user then sees is "Bloom will not start" - which is the very complaint
    /// that brought them to the Doctor in the first place.
    /// </summary>
    public IReadOnlyList<LiveBloom> LiveWatchedBlooms()
    {
        // A list, though it holds at most one: the callers want "is anything in my way", which reads the
        // same whether the answer can be several or only ever one, and RestartBlockers takes a sequence.
        //
        // Two steps, and the split is deliberate: asking Windows whether the process is still running and
        // reading the Bloom's session file (whether it holds the single-instance token) both wait on
        // the system, and waiting under the supervisor lock stalls the watchdog. Snapshot under the
        // lock, ask outside it.
        List<(ProcessIdentity Bloom, TargetState State)> snapshot = new();
        lock (_lock)
        {
            if (_watcher != null)
                snapshot.Add((_watcher.Target.Identity, _watcher.State));
        }

        return snapshot
            .Where(watched => watched.Bloom.IsStillRunning())
            .Select(watched => new LiveBloom(
                watched.Bloom,
                watched.State,
                // Null when the Bloom wrote no session file, which RestartBlockers reads as possibly
                // blocking - see there for why that is the safe direction.
                Protocol.DoctorSessionStore.TryRead(watched.Bloom.Id)?.OwnsSingleInstanceToken
            ))
            .ToList();
    }

    /// <summary>Starts watching. Drains the outbox first, which is the moment that matters most.</summary>
    public void Start()
    {
        // Drain on startup, because the most likely next event after a freeze is the user restarting
        // Bloom — which starts us — so this is the reliable route by which yesterday's report gets out.
        _ = Task.Run(() => DrainAsync(_stopping.Token));

        _discovery = new System.Threading.Timer(
            _ => Discover(),
            null,
            TimeSpan.Zero,
            DiscoveryInterval
        );

        // And listen for Bloom saying so, which turns a five-second wait into a few milliseconds. An
        // accelerator, not a replacement for the timer: a Bloom too old to announce itself is found only by
        // sweeping.
        //
        // A pulse, not a latch - see DoctorSignals.TryCreatePulse. A manual-reset event re-arms this wait
        // faster than the callback can reset it, so one announcement produces a storm of needless sweeps.
        _bloomStarted = Protocol.DoctorSignals.TryCreatePulse(
            Protocol.DoctorSignals.BloomStartedName()
        );
        if (_bloomStarted != null)
        {
            _bloomStartedWait = ThreadPool.RegisterWaitForSingleObject(
                _bloomStarted,
                (_, _) => ABloomHasAnnouncedItself(),
                state: null,
                millisecondsTimeOutInterval: -1,
                executeOnlyOnce: false
            );
        }
        _drain = new System.Threading.Timer(
            _ => _ = DrainAsync(_stopping.Token),
            null,
            DrainInterval,
            DrainInterval
        );
    }

    /// <summary>
    /// Adopts a specific process, as Bloom asks us to when it launches us. Also used by `--report-now`.
    /// </summary>
    public void Adopt(int processId)
    {
        var facts = GatherContextBuilder.DescribeRunningProcess(processId, out var whyNot);
        if (facts == null)
        {
            // Worth a line: this is Bloom telling us which process it is, the one adoption route that is not
            // a guess, and failing silently would leave a Doctor that Bloom started watching nothing with
            // no explanation in the log.
            Note(
                $"asked to watch process {processId}, but cannot read it: {whyNot ?? "no reason recorded"}"
            );
            return;
        }
        // Learn this Bloom's actual process name before the first discovery tick, or that tick will look
        // for the wrong name, conclude this Bloom is gone, and take the Doctor down with it. See
        // _targetProcessNames.
        RememberProcessName(facts.ExePath);
        var refused = AdoptFacts(facts);
        if (refused is { Length: > 0 })
            Note($"asked to watch Bloom {processId}, but {refused}");
    }

    /// <summary>
    /// Adds the executable's own name to the set discovery searches, so a channel-renamed Bloom
    /// (`BloomAlpha`, `BloomBeta`, or anything future) is found without anyone maintaining a list.
    /// </summary>
    private void RememberProcessName(string exePath)
    {
        try
        {
            var name = Path.GetFileNameWithoutExtension(exePath);
            if (string.IsNullOrWhiteSpace(name))
                return;
            lock (_lock)
                _targetProcessNames.Add(name);
        }
        catch (Exception)
        {
            // A malformed path is not worth failing an adoption over; the seeded names still apply.
        }
    }

    /// <summary>
    /// Whether a report about this Bloom may be filed, honouring `--force`.
    ///
    /// **Every path that files goes through here**, including the two that run when Bloom has *died* — the
    /// crash dump and the exit examination. Applying `--force` per-path instead would leave those two
    /// ignoring it, and they are the paths most in need of it: `--force` exists to exercise filing on a
    /// machine that would otherwise decline, and a deliberately simulated crash is the obvious way to test
    /// the crash path. One place decides, for the same reason the guards themselves live in one place.
    /// </summary>
    private bool MayFile(BloomTargetWatcher watcher) => watcher.MayFileAReport() || _forceFiling;

    /// <summary>
    /// Why a report about this Bloom would not normally be filed, in words fit to show someone. Empty
    /// when nothing stands in the way.
    ///
    /// "Report now" files regardless — see <see cref="BloomTargetWatcher.ReasonsFilingWouldNormallyBeBlocked"/>
    /// for why that is deliberate — so this exists to let the window say what is being overridden before
    /// it happens, rather than to prevent it.
    /// </summary>
    public IReadOnlyList<string> WhyFilingWouldNormallyBeBlocked(ProcessIdentity bloom)
    {
        lock (_lock)
        {
            return IsWatching(bloom)
                ? _watcher!.ReasonsFilingWouldNormallyBeBlocked()
                : Array.Empty<string>();
        }
    }

    /// <summary>
    /// Whether <paramref name="bloom"/> is the process we are watching. Callers hold <see cref="_lock"/>,
    /// and usually go on to act on the watcher under the same lock.
    /// </summary>
    private bool IsWatching(ProcessIdentity bloom) =>
        _watcher != null && _watcher.Target.Identity == bloom;

    /// <summary>
    /// Gathers and files a report for a process right now, whatever state it is in. This is how support
    /// gets a snapshot of a Bloom that is merely slow rather than frozen (<c>--report-now</c>), where all
    /// anyone has to name the process is its id.
    /// </summary>
    public Task<ReportNowResult> ReportNowAsync(int processId, CancellationToken cancellation) =>
        ReportNowAsync(GatherContextBuilder.DescribeRunningProcess(processId), cancellation);

    /// <summary>
    /// As above, for the "Report now" button, which names the Bloom it asked the person about. The
    /// confirmation dialog can stay open for as long as the person likes, so gathers nothing, and says
    /// <see cref="ReportNowResult.BloomHadGone"/>, unless that same process is still the one we watch: by
    /// now its id may belong to another process, even a Bloom we have since adopted, which the person
    /// was not asked about.
    /// </summary>
    public Task<ReportNowResult> ReportNowAsync(
        ProcessIdentity bloom,
        CancellationToken cancellation
    )
    {
        bool watching;
        lock (_lock)
            watching = IsWatching(bloom);
        var hadGone = new ReportNowResult(null, Queued: false, BloomHadGone: true);
        if (!watching)
            return Task.FromResult(hadGone);
        // Compared again on the facts, because the watcher can still hold a Bloom that has just died.
        // No facts at all is "could not be gathered", not "gone": the process may be running but
        // unreadable.
        var facts = GatherContextBuilder.DescribeRunningProcess(bloom.Id);
        if (facts != null && facts.Identity != bloom)
            return Task.FromResult(hadGone);
        return ReportNowAsync(facts, cancellation);
    }

    /// <summary>Files a person-requested report about <paramref name="facts"/>; nothing when null.</summary>
    private async Task<ReportNowResult> ReportNowAsync(
        BloomTargetFacts? facts,
        CancellationToken cancellation
    )
    {
        if (facts == null)
            return new ReportNowResult(null, Queued: false);
        var verdict = new DetectorVerdict
        {
            State = TargetState.Healthy,
            // Deliberately NOT ReportReason.Frozen: this Bloom may be perfectly healthy, and a card
            // titled "UI frozen" about a healthy Bloom would send someone hunting a freeze that never
            // happened.
            Report = ReportReason.RequestedByPerson,
            Explanation =
                "a person asked for this report deliberately (the Report now button, or --report-now); "
                + "Bloom was not necessarily frozen",
        };
        var outcome = await GatherFileAndRecordAsync(facts, verdict, mayFile: true, cancellation)
            .ConfigureAwait(false);
        return new ReportNowResult(outcome.IssueId, outcome.StillQueued);
    }

    /// <summary>
    /// Guards against a second discovery sweep starting while one is still running.
    ///
    /// The timer fires every five seconds whether or not the previous callback has returned, and a sweep can
    /// take much longer than that: it asks WMI about each candidate, which costs seconds (see
    /// WebView2Processes.ReadCommandLine). Overlapping sweeps would compete for the same slow resource and
    /// make each other slower, a pile-up that gets worse the longer it lasts.
    ///
    /// Skipping a tick costs nothing: the work it would have done is exactly what the sweep already running
    /// is doing.
    /// </summary>
    private int _sweepInProgress;

    /// <summary>
    /// How many discovery sweeps have actually run. Logged so that a Bloom sitting unadopted can be
    /// diagnosed from the log alone: "found nothing" is said once and then suppressed as a repeat, so
    /// without a count there is no telling a sweep that runs and finds nothing from a sweep that is not
    /// running, and the two call for completely different fixes. If Bloom was up for fifty seconds and the
    /// sweep number advanced by ten, the timer was fine and the search itself is wrong; if it advanced by
    /// one, the timer stalled.
    /// </summary>
    private int _sweepsRun;

    /// <summary>How often to repeat "still nothing", in sweeps. Twelve is about a minute.</summary>
    private const int HeartbeatEverySweeps = 12;

    /// <summary>
    /// Bloom has just started and said so. Look now.
    ///
    /// The event is auto-reset, so one announcement wakes this exactly once. A second Bloom announcing
    /// itself while this runs sets it again and wakes it again, which is what should happen.
    ///
    /// If the sweep is already running, its re-entrancy guard turns this into a no-op - which is correct
    /// rather than a missed chance, since the sweep in flight is doing exactly the work this asked for. The
    /// five-second timer remains the backstop for the remaining case: an announcement arriving in the
    /// moment between a sweep listing the processes and finding ours not yet among them.
    /// </summary>
    private void ABloomHasAnnouncedItself()
    {
        try
        {
            // No Reset here: the event is auto-reset, so waking IS the reset and the kernel does it
            // atomically. Resetting by hand races with the wait re-arming.
            Note("a Bloom has just started and said so; looking now rather than at the next sweep");
            Discover();
        }
        catch (Exception)
        {
            // The sweep will find it in a few seconds regardless. Nothing here is worth risking the
            // Doctor for.
        }
    }

    /// <summary>Looks for Blooms we are not yet watching, and forgets ones that have gone.</summary>
    internal void Discover()
    {
        if (Interlocked.Exchange(ref _sweepInProgress, 1) == 1)
            return;
        var sweep = Interlocked.Increment(ref _sweepsRun);
        // Timed in two halves, because when a sweep is slow the two halves have completely different
        // suspects: LOOKING for Bloom, and the bookkeeping afterwards, which reads and deserialises every
        // file in the outbox on every tick and has nothing to do with discovery.
        var lookingWatch = System.Diagnostics.Stopwatch.StartNew();
        long lookingMs = 0;
        try
        {
            // Two quite different jobs, and only one of them needs to look at every process on the
            // machine. While we have a target, all we need to know is whether IT is still there; hunting
            // for Blooms we would refuse to adopt anyway would be work for nothing, every five seconds,
            // for as long as the Doctor lives.
            var watchedIsStillWithUs = false;
            ProcessIdentity? watched;
            lock (_lock)
                watched = _watcher?.Target.Identity;

            if (watched != null)
            {
                // By identity, not merely by id: an id we are holding can have been handed to something
                // else, and "still running" would then be about a stranger. See ProcessIdentity.
                watchedIsStillWithUs = watched.Value.IsStillRunning();
            }
            else
            {
                // Nothing to watch, so go looking. Take the ids and let the Process objects go at once:
                // each holds an OS handle, and accumulating those in the one process that must stay
                // healthy enough to diagnose everything else is the wrong kind of leak.
                string[] namesToSearch;
                lock (_lock)
                    namesToSearch = _targetProcessNames.ToArray();

                var ids = new List<int>();
                foreach (var name in namesToSearch)
                {
                    var running = Process.GetProcessesByName(name);
                    try
                    {
                        ids.AddRange(running.Select(p => p.Id));
                    }
                    finally
                    {
                        foreach (var process in running)
                            process.Dispose();
                    }
                }

                // Looking and genuinely finding nothing needs a voice too, or a Bloom can sit unadopted for
                // a minute with nothing in the log to say why. Saying which NAMES were searched matters as
                // much as the count, because "found nothing while looking for the wrong name" and "found
                // nothing while looking for the right one" call for different fixes.
                if (ids.Count == 0)
                {
                    var searched = string.Join(", ", namesToSearch);
                    // Said on the first sweep that finds nothing, and then once a minute. Suppressed
                    // entirely as a repeat, a log going quiet could mean either "still nothing" or "no
                    // longer sweeping", with no way to tell which.
                    if (
                        _sweepNotes.ShouldSay(-1, searched, DateTimeOffset.UtcNow)
                        || sweep % HeartbeatEverySweeps == 0
                    )
                        Note($"no Bloom running: nothing named {searched} (sweep {sweep})");
                }

                foreach (var id in ids.Distinct())
                {
                    var facts = GatherContextBuilder.DescribeRunningProcess(id, out var whyNot);
                    if (facts != null)
                    {
                        var refused = AdoptFacts(facts);
                        // Adopted, or refused for a reason that will not change on the next id - but say
                        // which, because a silent refusal here is indistinguishable from not having looked.
                        if (refused is { Length: > 0 })
                        {
                            if (_declined.ShouldSay(id, refused, DateTimeOffset.UtcNow))
                                Note($"not watching Bloom {id} - {refused}");
                        }
                        lock (_lock)
                            if (_watcher != null)
                                break;
                        continue;
                    }
                    {
                        // Said once per reason rather than every tick. Without it a Bloom can run for a
                        // minute with the Doctor looking straight past it and the log showing nothing.
                        if (
                            _declined.ShouldSay(
                                id,
                                whyNot ?? "no reason recorded",
                                DateTimeOffset.UtcNow
                            )
                        )
                            Note(
                                $"not watching process {id} yet - cannot read it: "
                                    + (whyNot ?? "no reason recorded")
                            );
                        continue;
                    }
                }
            }

            lookingMs = lookingWatch.ElapsedMilliseconds;

            BloomTargetWatcher? departed = null;
            WindowsTargetProbe? departedProbe = null;
            var departedWasOurDoing = false;

            // Only a Bloom we CHECKED can be a Bloom that has gone. On a tick that adopts, the check above
            // never runs - we took the other branch - so the flag is still false; guarding on
            // `watchedIsStillWithUs` alone would treat the Bloom just adopted as departed, and every
            // adopting tick would un-adopt.
            if (watched != null && !watchedIsStillWithUs)
            {
                lock (_lock)
                {
                    // Still the same one we checked; a tick that swapped the target underneath us must not
                    // have its watcher taken away on the strength of a check about a different process.
                    if (IsWatching(watched.Value))
                    {
                        departed = _watcher;
                        departedProbe = _probe;
                        // Read under the lock and carried out. NOT cleared: with a single target there is
                        // nothing to clear it for, and clearing it here would let a watcher tick arriving
                        // moments later read "nobody asked" about a death we had caused. Nor is the
                        // examination claimed here instead: ConsiderReportingAnExit refuses a death already
                        // claimed, so claiming early would stop exits being examined at all.
                        departedWasOurDoing = _weAskedItToStop;
                        _watcher = null;
                        _probe = null;
                    }
                }
            }
            else if (watched != null)
            {
                lock (_lock)
                    _lastBloomSeenAt = DateTimeOffset.UtcNow;
            }

            // Give each departed Bloom its exit examination before letting go of its watcher.
            //
            // **This cannot be left to the watcher's own tick.** The examination runs on that one-second
            // tick, this sweep runs every five seconds, and whichever fires first after the death wins - so
            // when the sweep wins, it disposes the watcher, stopping the timer, and the exit is never
            // examined at all. For a death at a random moment that is something like one Bloom in ten
            // silently vanishing with no report, in one of the three states this whole tool exists to
            // notice.
            //
            // Calling it here needs no coordination with the tick: the examination claims each process id
            // once, under the lock, so whichever path arrives second does nothing. Outside the lock
            // because it starts background work.
            if (departed != null)
            {
                if (departedProbe != null)
                    ConsiderReportingAnExit(
                        departed,
                        departedProbe,
                        new DetectorVerdict
                        {
                            State = TargetState.Exited,
                            // The examination works out its own reason from the evidence; all this
                            // verdict has to say is that the process has gone.
                            Report = ReportReason.None,
                            Explanation = "the process is no longer running",
                        },
                        departedWasOurDoing
                    );
                else
                    departedProbe?.Dispose();
                departed.Dispose();
            }

            RaiseStatusChanged();
            ConsiderExiting();
        }
        catch (Exception e)
        {
            // Discovery failing must never stop the Doctor; the next tick will try again. But it must not
            // fail SILENTLY: a Bloom sitting unadopted with nothing in the log cannot be diagnosed, and it
            // is not merely unwatched - Bloom only asks to be dumped if a Doctor is already watching, so a
            // crash while it sits there is lost outright.
            //
            // Suppressed by repetition, like the other decline notes, because a fault here repeats every
            // five seconds for as long as it lasts. Keyed on 0: this is the sweep itself failing, not a
            // particular process being declined.
            if (_sweepNotes.ShouldSay(0, $"{e.GetType().Name}: {e.Message}", DateTimeOffset.UtcNow))
                Note($"looking for Bloom failed, will try again: {e.GetType().Name}: {e.Message}");
        }
        finally
        {
            // A sweep slower than its own timer period is worth saying so - once per distinct shape of
            // slowness, which in practice means when it starts and if it changes character. Below the
            // period there is nothing to report.
            var totalMs = lookingWatch.ElapsedMilliseconds;
            if (totalMs > DiscoveryInterval.TotalMilliseconds)
            {
                var shape =
                    $"looking {Bucket(lookingMs)}, bookkeeping {Bucket(totalMs - lookingMs)}";
                if (_sweepNotes.ShouldSay(-2, shape, DateTimeOffset.UtcNow))
                    Note(
                        $"sweep {sweep} took {totalMs}ms, longer than the {DiscoveryInterval.TotalSeconds}s "
                            + $"between sweeps: {lookingMs}ms looking for Bloom, "
                            + $"{totalMs - lookingMs}ms on bookkeeping afterwards"
                    );
            }

            // In a finally, and it has to be: a sweep that threw and did not release this would stop the
            // Doctor looking for Bloom for the rest of its life - a far worse fault than the overlapping
            // sweeps the guard exists to prevent.
            Interlocked.Exchange(ref _sweepInProgress, 0);
        }
    }

    /// <summary>
    /// Takes on this Bloom, or says why not.
    ///
    /// Returns null when it adopted, and otherwise the reason, so that the caller can log it: a bare
    /// refusal lets a Bloom run for a minute with the Doctor declining it every five seconds and the log
    /// showing nothing at all.
    /// </summary>
    private string? AdoptFacts(BloomTargetFacts facts)
    {
        lock (_lock)
        {
            if (_watcher != null)
            {
                // Already watching one, and one is all we watch. Said out loud the first time, because a
                // developer with two worktrees open will otherwise wonder why the second is ignored.
                if (_watcher.Target.ProcessId != facts.ProcessId && !_notedASecondBloom)
                {
                    _notedASecondBloom = true;
                    Note(
                        $"not watching Bloom {facts.ProcessId} ({facts.Channel}): already watching "
                            + $"{_watcher.Target.ProcessId}, and this Doctor watches one at a time"
                    );
                }
                // Already said above, in its own words; nothing for the sweep to add.
                return "";
            }

            // A Doctor watching itself is nonsense, yet it has been seen in a real log, by a route not yet
            // understood. So whatever route reaches here with our own id stops and says so, instead of
            // quietly watching a process that can never be Bloom and reporting on its "death" when we exit.
            if (facts.ProcessId == Environment.ProcessId)
                return "that is this Doctor itself, which cannot be the Bloom we are watching";

            // The headless check is deliberately NOT here: deciding it needs the command line, reading that
            // needs WMI, and paying for that before adopting delays adoption by many seconds. It happens
            // after adoption instead - see LetGoIfItIsAHeadlessRun. Adopting a console verb for a few
            // seconds is harmless: nothing is reported until a Bloom has been unwell for twenty seconds at
            // the very least, and the zombie rule waits thirty.

            Process process;
            try
            {
                process = Process.GetProcessById(facts.ProcessId);
            }
            catch (Exception e)
            {
                return $"it went away while we were looking at it: {e.GetType().Name}";
            }

            var probe = new WindowsTargetProbe(process);
            var watcher = new BloomTargetWatcher(facts, probe);
            var earlyDump = new EarlyFreezeDump(
                facts.Identity,
                TempRoot,
                ManagedStacksCollector.WriteDump,
                readWaitChains: processId =>
                    WaitChainCollector.Read(processId, CancellationToken.None)
            );
            watcher.ReportWanted += OnReportWanted;
            watcher.Observed += (_, verdict) =>
            {
                // First, so a dump started on becoming Suspect is not delayed by anything below.
                earlyDump.Observe(verdict.State);
                RaiseStatusChanged();
                RespondToACrashingBloom(watcher);
                ConsiderEndingAZombie(watcher, verdict);
                ConsiderReportingAnExit(watcher, probe, verdict);
            };
            _watcher = watcher;
            _probe = probe;
            _earlyDumps.Add(earlyDump);
            if (_earlyDumps.Count > EarlyDumpsKept)
            {
                _earlyDumps[0].Dispose();
                _earlyDumps.RemoveAt(0);
            }
            // Everything we remember is about the Bloom we are watching, so a new one starts clean.
            _dumpRequested = false;
            _zombieReported = false;
            _zombieEnded = false;
            _weAskedItToStop = false;
            _exitExamined = false;
            _notedASecondBloom = false;
            watcher.Start();
            // If we had been declining this one, say how long for: that turns an unexplained gap in the log
            // into a measurement.
            var waited = _declined.HowLongWeWereDeclining(facts.ProcessId, DateTimeOffset.UtcNow);
            var after =
                waited == null ? "" : $", {waited.Value.TotalSeconds:F0}s after first seeing it";
            Note(
                $"watching Bloom {facts.ProcessId} ({facts.Channel}){after} on sweep {_sweepsRun}"
            );
        }

        // Outside the lock: the handler marshals to the UI thread, and holding a lock across that is how
        // deadlocks are made. Every route into a watcher passes here, which is the point - see
        // WatchingBloomAt.
        //
        // So the success path must NOT return from inside the lock above, however tempting: that would
        // make this notification unreachable, and the window would never learn where Bloom is. The
        // refusals do return early, which is right - there is nothing to notify anyone about.
        if (!string.IsNullOrWhiteSpace(facts.ExePath))
            WatchingBloomAt?.Invoke(this, facts.ExePath);

        LetGoIfItIsAHeadlessRun(facts);
        return null;
    }

    /// <summary>
    /// Finds out, without holding up adoption, whether the Bloom we have just taken on is really one of
    /// Bloom's console verbs - and lets go of it if so.
    ///
    /// A headless run legitimately has no window, so watching one would eventually produce a false zombie
    /// report. Deciding it needs the command line, and reading THAT is a WMI query that can take tens of
    /// seconds for a process that has only just started. Paying that before adopting would delay adoption
    /// by as much, and an unadopted Bloom that crashes is never dumped, because Bloom only asks for a dump
    /// when a Doctor is already watching.
    ///
    /// Doing it afterwards is safe because nothing is reported quickly: the freeze rules need twenty seconds
    /// of silence before they even suspect, sixty before they report, and thirty for a zombie. Letting go
    /// after a few seconds - or even after twenty - lands well inside that.
    ///
    /// Note what this deliberately does NOT do: exclude `--automation`, which `go.sh` passes on every
    /// launch. That flag says nothing about whether there is a window, and excluding it would have the
    /// Doctor ignore every Bloom launched from source. See BloomChannel.IsHeadlessRun.
    /// </summary>
    private void LetGoIfItIsAHeadlessRun(BloomTargetFacts facts)
    {
        Interlocked.Increment(ref _workInFlight);
        _ = Task.Run(() =>
        {
            try
            {
                var commandLine = WebView2Processes.ReadCommandLine(facts.Identity);
                if (!BloomChannel.IsHeadlessRun(commandLine))
                    return;

                BloomTargetWatcher? letGo = null;
                lock (_lock)
                {
                    // Only if it is still the same Bloom. By the time this answers, that Bloom may have
                    // gone and another been adopted, and dropping THAT one would leave the Doctor watching
                    // nothing while believing it had done the right thing.
                    if (IsWatching(facts.Identity))
                    {
                        letGo = _watcher;
                        _watcher = null;
                        _probe?.Dispose();
                        _probe = null;
                    }
                }
                if (letGo == null)
                    return;
                Note(
                    $"letting go of {facts.ProcessId}: it is a headless run, not a Bloom with a window "
                        + $"({Shorten(commandLine)})"
                );
                letGo.Dispose();
                RaiseStatusChanged();
            }
            catch (Exception e)
            {
                // Keep watching. A command line we cannot read is not evidence of anything, and the cost of
                // being wrong this way is one spurious card, against silently ignoring a real Bloom.
                Note(
                    $"could not tell whether {facts.ProcessId} is a headless run: {e.GetType().Name}"
                );
            }
            finally
            {
                Interlocked.Decrement(ref _workInFlight);
                ConsiderExiting();
            }
        });
    }

    /// <summary>
    /// A watcher has decided something is wrong. Gather, queue and try to send — on a worker thread, and
    /// without letting one failure take down the Doctor. Never about a death: those are the exit
    /// examination's (see ConsiderReportingAnExit).
    /// </summary>
    private void OnReportWanted(object? sender, ReportWantedEventArgs e)
    {
        // Read now, on the watcher's thread, so a later freeze cannot move it before the gather starts.
        var troubleBeganUtc = ((BloomTargetWatcher)sender!).TroubleBeganUtc;
        Interlocked.Increment(ref _workInFlight);
        _ = Task.Run(async () =>
        {
            try
            {
                Note(
                    $"gathering evidence about Bloom {e.Target.ProcessId}: {e.Verdict.Explanation}"
                );
                var outcome = await GatherFileAndRecordAsync(
                        e.Target,
                        e.Verdict,
                        e.MayFile || _forceFiling,
                        _stopping.Token,
                        troubleBeganUtc: troubleBeganUtc
                    )
                    .ConfigureAwait(false);
                if (outcome.IssueId != null)
                    ReportFiled?.Invoke(this, outcome.IssueId);
            }
            catch (Exception ex)
            {
                Note($"gathering failed: {ex.GetType().Name}: {ex.Message}");
            }
            finally
            {
                Interlocked.Decrement(ref _workInFlight);
                ConsiderExiting();
            }
        });
    }

    /// <summary>
    /// What one gather-and-file attempt achieved.
    /// </summary>
    /// <param name="IssueId">The card, if the tracker accepted it during this attempt.</param>
    /// <param name="StillQueued">
    /// True when the report is safely on disk but has not been filed yet. That is a perfectly good
    /// outcome - offline, over the daily cap, or another process is sending it - and it must not be
    /// reported to a user as a failure.
    /// </param>
    private readonly record struct GatherOutcome(string? IssueId, bool StillQueued);

    private async Task<GatherOutcome> GatherFileAndRecordAsync(
        BloomTargetFacts facts,
        DetectorVerdict verdict,
        bool mayFile,
        CancellationToken cancellation,
        Protocol.DoctorChannelSnapshot? lastSeenPublishedState = null,
        Action? targetNoLongerNeeded = null,
        DateTimeOffset? troubleBeganUtc = null
    )
    {
        var alive = facts.Identity.IsStillRunning();
        var artifacts = Path.Combine(TempRoot, $"gather-{facts.ProcessId}-{Guid.NewGuid():N}");
        // Claimed by every gather about this Bloom, alive or not: a fresh dump is still preferred, but a
        // Bloom that is alive as we start can be gone by the time we ask it for one. Not awaited here: only
        // a report that cannot take a fresh dump waits for this one.
        EarlyFreezeDump? keeper;
        lock (_lock)
            keeper = EarlyDumpOf(_earlyDumps, facts.Identity);
        var earlyDump = keeper?.Claim();
        var context = GatherContextBuilder.Build(
            facts,
            verdict,
            alive,
            artifacts,
            lastSeenPublishedState: lastSeenPublishedState,
            targetNoLongerNeeded: targetNoLongerNeeded,
            earlyDump: earlyDump,
            earlyWaitChains: keeper?.WaitChains,
            troubleBeganUtc: troubleBeganUtc
        );

        GatheredReport report;
        try
        {
            report = await new EvidenceGatherer(identifyLate: LateCrashIdentity)
                .GatherAsync(context, mayFile, cancellation)
                .ConfigureAwait(false);
        }
        finally
        {
            // The collector moved it into the report if it used it; otherwise this is where it goes.
            if (earlyDump != null)
                _ = EarlyFreezeDump.DeleteWhenWritten(earlyDump);
        }

        var bundle = _outbox.Enqueue(
            report,
            _project,
            facts.Channel,
            verdict.Report.ToString(),
            facts.Identity,
            // Taken from the verdict rather than from a flag threaded through every caller: this reason is
            // set in exactly one place, ReportNowAsync, and it is set precisely because a person asked.
            userRequested: verdict.Report == ReportReason.RequestedByPerson
        );
        // Ending a zombie is only allowed once its evidence is safely on disk, so this is the moment that
        // unlocks it.
        if (verdict.Report == ReportReason.Zombie)
            lock (_lock)
                _zombieReported = true;
        // Say WHICH of the reasons applies, because they are acted on quite differently: a developer build
        // is permanent, a debugger can be detached, and a simulated failure means nothing was wrong in the
        // first place.
        //
        // Simulation is checked FIRST because it is the most informative answer when more than one applies,
        // which on a developer machine is the normal case: "you asked for this crash" tells the reader far
        // more than "this is a developer build". Every reason needs an arm of its own; one left out does not
        // go unmentioned but falls through to whichever arm comes last, so the log states something simply
        // untrue about the Bloom in front of it.
        var simulated = context.Session?.SimulatedFailure;
        string notFiledBecause;
        if (!string.IsNullOrEmpty(simulated))
            notFiledBecause = $"this failure was deliberately simulated ({simulated})";
        else if (facts.NeverFile)
            notFiledBecause = "this is a developer or automation build";
        else if (BloomsOwnReport.StillAccountsForTheTrouble(context.Session, DateTimeOffset.UtcNow))
            notFiledBecause = "Bloom reported a problem itself a few minutes ago";
        else
            notFiledBecause = "a debugger was attached";
        Note(
            report.MayFile
                ? $"report queued ({report.Summary})"
                : $"report gathered to disk only, not filed because {notFiledBecause}"
        );
        TryDeleteDirectory(artifacts);
        RaiseStatusChanged();

        if (!report.MayFile)
        {
            // Gathered to disk and never to be sent, which is the intended end for a developer or
            // automation run. Not queued, and not a failure either - but somebody has to be TOLD, or a
            // successful gather is indistinguishable from the Doctor having done nothing at all.
            ReportSavedWithoutFiling?.Invoke(this, bundle.Directory);
            return new GatherOutcome(null, StillQueued: false);
        }

        await DrainAsync(cancellation).ConfigureAwait(false);
        var issueId = _outbox
            .List()
            .FirstOrDefault(b => b.Directory == bundle.Directory)
            ?.Metadata.IssueId;
        // Deliberately returned rather than stashed in a field: several gathers can be in flight at once
        // (one per watched Bloom), so a field here would be read by the wrong caller.
        return new GatherOutcome(issueId, StillQueued: issueId == null);
    }

    /// <summary>
    /// A Bloom has gone. Works out whether its going was worth reporting — the crash that tells nobody.
    ///
    /// The detector deliberately refuses to judge this, because the answer depends on evidence gathered
    /// after the fact: the exit code (which we only have because we held a handle since before it died),
    /// Windows' own crash records, and whether Bloom left proof of an orderly shutdown. All of that is
    /// <see cref="ExitClassifier"/>'s business; this supplies it and acts on the verdict.
    /// </summary>
    /// <param name="weAskedItToStop">
    /// True when the caller already knows this death was our own doing. The departure sweep has to say so,
    /// because it forgets the process id before this runs; the per-tick path leaves it false and the set
    /// below answers for it.
    /// </param>
    private void ConsiderReportingAnExit(
        BloomTargetWatcher watcher,
        WindowsTargetProbe probe,
        DetectorVerdict verdict,
        bool weAskedItToStop = false
    )
    {
        try
        {
            if (verdict.State != TargetState.Exited)
                return;
            // Under _lock because the watcher raises Observed on its own timer thread while the discovery
            // sweep can arrive here from another, and a lost test-and-claim would let a second examination
            // through. Only the test-and-claim is inside the lock; the work is not.
            lock (_lock)
            {
                // See WhoReportsTheDeath for the decision itself.
                var whoseItIs = WhoReportsTheDeath.Decide(
                    weEndedIt: weAskedItToStop || _weAskedItToStop,
                    aDumpIsBeingReported: _dumpRequested,
                    alreadyClaimed: _exitExamined
                );

                // Every stand-down except AlreadyClaimed has to claim the death and release the probe.
                // Claim, because otherwise a later pass examines a death somebody else is reporting;
                // release, because nothing else will now - see WindowsTargetProbe.Dispose for why that is
                // ours here and not the watcher's. AlreadyClaimed is the exception on both counts: the pass
                // that claimed it owns the probe.
                if (whoseItIs == ExitExamination.AlreadyClaimed)
                    return;

                if (whoseItIs != ExitExamination.Examine)
                {
                    _exitExamined = true;
                    _probe = null;
                    Note(
                        whoseItIs == ExitExamination.WeCausedIt
                            // Matters most when we had to KILL rather than ask: a killed process runs no
                            // ProcessExit handler, so it leaves no proof of a clean exit - which is exactly
                            // what this examination would report as "exited without shutting down
                            // properly", a card about our own doing.
                            ? $"Bloom {watcher.Target.ProcessId} has gone, as we asked it to; not examining that as a problem"
                            : $"Bloom {watcher.Target.ProcessId} has gone; its crash dump is already being reported"
                    );
                    probe.Dispose();
                    return;
                }

                _exitExamined = true;
                // Claimed. From here the background task below owns the probe and releases it when it has
                // finished reading the dead process's exit code.
                _probe = null;
            }
            Note($"Bloom {watcher.Target.ProcessId} has gone; examining why");
            // Read now: the watcher may be disposed by the time the work below runs.
            var reason = ReasonForAnExaminedExit(watcher.LastStateSeenAlive);
            var troubleBeganUtc = watcher.TroubleBeganUtc;

            Interlocked.Increment(ref _workInFlight);
            _ = Task.Run(async () =>
            {
                try
                {
                    var session = Protocol.DoctorSessionStore.TryRead(watcher.Target.ProcessId);
                    probe.TryGetExitCode(out var exitCode);
                    var diedAt = probe.ExitedAt ?? DateTime.Now;

                    var evidence = new WindowsExitEvidenceCollector().Collect(
                        watcher.Target.ProcessId,
                        diedAt,
                        session?.LogPath,
                        probe.TryGetExitCode(out var code) ? code : (int?)null,
                        watcher.Target.NeverFile,
                        // A session file with no exit record is the absence of proof that counts as
                        // evidence — but only when Bloom was capable of leaving one. No session file at all
                        // means an older Bloom, where absence means nothing.
                        //
                        // An exit record only counts as proof of a CLEAN exit when it says Bloom actually
                        // walked the orderly path. Bloom writes a record on the way out of a hard failure
                        // too; counting that as proof would classify the failure as "Bloom shut down
                        // properly" and report nothing.
                        //
                        // The test is the shutdown PHASE alone, and deliberately NOT the record's
                        // EndedAtDoctorsRequest. A Doctor asking a healthy Bloom to quit produces a
                        // perfectly orderly shutdown, and treating that as unproven would file a card about
                        // our own request - the mistake `_weAskedItToStop` exists to prevent, coming back in
                        // through a different door whenever the asking and the examining are different
                        // Doctor processes. A phase of None means the orderly path was never begun, which is
                        // the thing worth a card.
                        cleanExitProofPresent: session == null
                            ? null
                            : session.Exit != null
                                && session.Exit.ShutdownPhase != Protocol.BloomShutdownPhase.None,
                        shutdownPhaseReached: session?.Exit?.ShutdownPhase,
                        exitRecordedAsForced: session?.Exit
                            is { ShutdownPhase: Protocol.BloomShutdownPhase.None },
                        exeFileName: SafeFileName(watcher.Target.ExePath)
                    );

                    // Bloom telling us it just reported the problem outranks everything: a second card
                    // about the same trouble is noise.
                    //
                    // Bounded like every other use of this flag. A Bloom that crashes hours after somebody
                    // filed a report about something unrelated deserves its own card - and while a crash
                    // that soon after a report is usually the same trouble, "usually" is not a reason to
                    // stay silent once the session has moved on. See BloomsOwnReport.
                    //
                    // Not for a death during a freeze, which is a freeze report like any other: it is
                    // gathered and kept, and MayFile, which asks the same question, decides whether it is
                    // filed. See ExaminationSaysNothing.
                    if (
                        ExaminationSaysNothing(
                            reason,
                            BloomsOwnReport.StillAccountsForTheTrouble(
                                session,
                                DateTimeOffset.UtcNow
                            )
                        )
                    )
                    {
                        Note(
                            $"Bloom {watcher.Target.ProcessId} exited having just reported the problem "
                                + $"itself ({session?.ReportedId}); saying nothing"
                        );
                        return;
                    }

                    var conclusion = ExitClassifier.Classify(evidence);

                    Note(
                        $"Bloom {watcher.Target.ProcessId} exited: {conclusion.Verdict} — {conclusion.Explanation}"
                    );
                    // A death during a freeze is reported whatever the exit evidence says: the freeze is
                    // the problem, and the death is only how it ended.
                    var diedWhileFrozen = reason == ReportReason.DiedWhileFrozen;
                    if (!conclusion.ShouldReport && !diedWhileFrozen)
                        return;

                    await GatherFileAndRecordAsync(
                            watcher.Target,
                            new DetectorVerdict
                            {
                                State = TargetState.Exited,
                                Report = reason,
                                Explanation = diedWhileFrozen
                                    ? $"exited while unresponsive; {conclusion.Explanation}"
                                    : conclusion.Explanation,
                                // What makes THIS crash this crash, rather than every crash on this build.
                                // Null when Windows left no managed crash entry to read, in which case the
                                // fingerprint falls back to what it always used. A freeze is identified by
                                // its UI thread instead, like every other report of a freeze.
                                IdentifyingDetail = diedWhileFrozen
                                    ? null
                                    : evidence.CrashSignature,
                            },
                            mayFile: MayFile(watcher),
                            _stopping.Token,
                            // The process has gone, so its health channel has gone with it. This is the
                            // last reading we took while it was alive, and the only way this report can
                            // say what Bloom thought it was doing.
                            probe.PublishedSnapshot,
                            troubleBeganUtc: troubleBeganUtc
                        )
                        .ConfigureAwait(false);
                }
                catch (Exception e)
                {
                    Note($"could not examine an exit: {e.GetType().Name}: {e.Message}");
                }
                finally
                {
                    // The handle goes now, and not before: everything above reads the exit code of a
                    // process that has already died, which is the one thing the handle is still good for.
                    probe.Dispose();
                    Interlocked.Decrement(ref _workInFlight);
                    ConsiderExiting();
                }
            });
        }
        catch (Exception) { }
    }

    /// <summary>
    /// Whether the exit examination should stay silent, gathering nothing, because Bloom has just reported
    /// the problem itself. True only for an ordinary exit: a death during a freeze is gathered and kept
    /// like any freeze report, and only its filing is held back, by MayFile.
    /// </summary>
    internal static bool ExaminationSaysNothing(ReportReason reason, bool bloomJustReported) =>
        bloomJustReported && reason != ReportReason.DiedWhileFrozen;

    /// <summary>
    /// The reason an examined exit is reported under. A Bloom that died during a freeze gets the freeze's
    /// reason, whatever the exit evidence says, so that it joins the freeze's card: the evidence for such a
    /// death is usually Windows recording that the person closed a hung Bloom, which is the end of the
    /// freeze rather than a crash of its own.
    /// </summary>
    internal static ReportReason ReasonForAnExaminedExit(TargetState lastStateSeenAlive) =>
        lastStateSeenAlive is TargetState.Suspect or TargetState.Frozen
            ? ReportReason.DiedWhileFrozen
            : ReportReason.ExitedWithoutProof;

    /// <summary>
    /// The exe's file name, or null if we never learned the path. Null rather than empty: the Event Log
    /// reader reads "unknown" as "accept any of the channel names the installer produces", where an empty
    /// string would match every message ever written.
    /// </summary>
    internal static string? SafeFileName(string? path)
    {
        try
        {
            var name = string.IsNullOrWhiteSpace(path) ? null : Path.GetFileName(path);
            return string.IsNullOrWhiteSpace(name) ? null : name;
        }
        catch (Exception)
        {
            return null;
        }
    }

    /// <summary>
    /// Bloom is crashing and has asked to be dumped while it still exists. This is the one time the Doctor
    /// has to be quick: Bloom is holding its own death open for about three seconds waiting for us.
    /// </summary>
    private void RespondToACrashingBloom(BloomTargetWatcher watcher)
    {
        try
        {
            if (!watcher.DumpRequested())
                return;
            // See the note in ConsiderReportingAnExit: shared set, per-watcher threads. A lost dedup here
            // would mean dumping a crashing Bloom twice, while it is holding its own death open for us.
            lock (_lock)
            {
                if (_dumpRequested)
                    return;
                _dumpRequested = true;
            }

            Note($"Bloom {watcher.Target.ProcessId} is crashing and asked for a dump");
            // Before the work, and before anything below that could fail: Bloom is waiting, and this is
            // what tells it the wait is worth being patient about. A dump of a real Bloom takes seconds,
            // and longer on the slow machines that need it most.
            watcher.SignalDumpStarted();
            // Counted as work in flight, like the other two background jobs. Without this the Doctor can
            // decide it has nothing left to do and exit WHILE the dump is being written - and this is the
            // likeliest path for that to happen, because the crashing Bloom is about to disappear, which
            // is precisely the event that makes the Doctor look around and find nothing left to watch.
            Interlocked.Increment(ref _workInFlight);
            _ = Task.Run(async () =>
            {
                try
                {
                    // Gather with the crash verdict, then tell Bloom it may go. Signalling completion is not
                    // in a finally by accident: if the dump failed there is nothing to wait for either, so
                    // Bloom should be released regardless.
                    await GatherFileAndRecordAsync(
                            watcher.Target,
                            new DetectorVerdict
                            {
                                State = TargetState.Exited,
                                Report = ReportReason.ExitedWithoutProof,
                                Explanation =
                                    "Bloom was crashing and asked to be dumped before it died",
                                // No IdentifyingDetail here, deliberately: Bloom is still ALIVE at this
                                // point - it is blocked waiting for its dump - so the crash event does not
                                // exist yet. It is resolved at the end of gathering instead; see
                                // LateCrashIdentity.
                            },
                            mayFile: MayFile(watcher),
                            _stopping.Token,
                            // Release Bloom the moment its dump exists, rather than when this whole gather
                            // finishes. Everything after the dump reads the file, so waiting for the rest -
                            // every other collector, queueing, and uploading the dump itself - would hold a
                            // dying Bloom open for work it has no stake in.
                            targetNoLongerNeeded: watcher.SignalDumpComplete
                        )
                        .ConfigureAwait(false);
                }
                catch (Exception e)
                {
                    Note($"could not dump the crashing Bloom: {e.GetType().Name}");
                }
                finally
                {
                    // Release Bloom first, then stop counting: Bloom is blocked waiting on this signal, so
                    // it should never wait on our bookkeeping.
                    watcher.SignalDumpComplete();
                    Interlocked.Decrement(ref _workInFlight);
                }
            });
        }
        catch (Exception) { }
    }

    /// <summary>
    /// Considers ending a Bloom whose UI is gone but whose process lingers, holding the single-instance
    /// token that stops the user starting Bloom again. All the judgement is in <see cref="ZombieEnder"/> so
    /// that it can be tested; this only supplies the facts and acts on the answer.
    /// </summary>
    private void ConsiderEndingAZombie(BloomTargetWatcher watcher, DetectorVerdict verdict)
    {
        try
        {
            if (verdict.State != TargetState.Zombie || watcher.ZombieSince == null)
                return;
            // Both under one lock, because together they are a single test-and-claim: "the evidence is
            // gathered AND nobody else has taken the one attempt". Splitting them would let two watcher
            // threads both decide they were the one to end this process.
            lock (_lock)
            {
                if (!_zombieReported)
                    return; // the evidence has to be safely gathered first
                if (_zombieEnded)
                    return; // one attempt per process; we do not keep hammering at it
                _zombieEnded = true;
            }

            var decision = ZombieEnder.Decide(
                new ZombieDecisionFacts
                {
                    State = verdict.State,
                    ReportGathered = true,
                    SinceDetected = DateTimeOffset.UtcNow - watcher.ZombieSince.Value,
                    DebuggerCouldExplainIt = watcher.IsPoisonedByDebugger,
                    WorkInProgress = LooksLikeWorkInProgress(watcher.Target.ProcessId),
                    DisabledBySetting = _neverEndZombies,
                }
            );

            if (!decision.ShouldEnd)
            {
                // Put the ticket back: the reason may be temporary (the grace period, or a save in
                // progress), and we should look again next tick rather than never.
                lock (_lock)
                {
                    _zombieEnded = false;
                }
                return;
            }

            Note($"ending stuck Bloom {watcher.Target.ProcessId}: {decision.Explanation}");
            // Recorded before we act, so that the death cannot be observed and reported as a problem in the
            // gap between asking and it happening. See _weAskedItToStop.
            lock (_lock)
                _weAskedItToStop = true;
            _ = Task.Run(() =>
            {
                var outcome = ZombieEnder.End(watcher.Target.Identity);
                Note($"stuck Bloom {watcher.Target.ProcessId}: {Describe(outcome)}");
                ZombieEnded?.Invoke(this, outcome);
            });
        }
        catch (Exception) { }
    }

    /// <summary>
    /// Whether Bloom says it is in the middle of something we should not interrupt. Reads what Bloom
    /// published; a Bloom that publishes nothing gives no reason to wait, and its UI is gone anyway.
    /// </summary>
    private static bool LooksLikeWorkInProgress(int processId)
    {
        try
        {
            if (!Protocol.DoctorChannelReader.TryRead(processId, out var state) || state == null)
                return false;
            if (state.LongOperationInProgress)
                return true;
            var activity = state.Activity ?? "";
            return activity.Contains("sav", StringComparison.OrdinalIgnoreCase)
                || activity.Contains("publish", StringComparison.OrdinalIgnoreCase)
                || activity.Contains("upload", StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception)
        {
            return false;
        }
    }

    private static string Describe(ZombieEndOutcome outcome) =>
        outcome switch
        {
            ZombieEndOutcome.ExitedOnRequest =>
                "it exited when asked, releasing the token properly",
            ZombieEndOutcome.Killed => "it had to be killed; the token is released either way",
            ZombieEndOutcome.AlreadyGone => "it had already gone",
            _ => "it could not be ended; the user may need to restart the machine",
        };

    /// <summary>
    /// Lets only one drain run at a time.
    ///
    /// Three separate things ask for a drain - startup, the five-minute timer, and the end of a gather -
    /// and all three are fire-and-forget, so without this two could overlap. Both would then list the SAME
    /// pending bundles and both walk the search-then-create flow, which is not atomic: the result is
    /// duplicate cards, or duplicate comments on one card, and a combined total that can exceed the
    /// deliberate three-per-day cap. That cap exists so a machine in a bad state cannot spam the tracker,
    /// so quietly exceeding it is the worst version of this bug.
    ///
    /// It WAITS rather than skipping. Skipping would be cheaper, but ReportNowAsync awaits this and then
    /// looks for its own bundle in the queue: if its drain had been skipped because another was already
    /// running, it could report failure for a report that was about to be filed perfectly well.
    ///
    /// **This is not the same gate as the one inside ReportOutbox.DrainAsync, and neither replaces the
    /// other.** That one is a NAMED semaphore guarding against a different PROCESS - `--drain`, which
    /// support can run while a Doctor is already going - and it gives up after a short wait, since the
    /// bundles belong to whoever holds it. This one is in-process only and waits indefinitely, which is
    /// what keeps ReportNowAsync's "drain, then look for my bundle" honest for our own three callers.
    /// </summary>
    private readonly SemaphoreSlim _drainGate = new(1, 1);

    /// <summary>
    /// Which tracker project this Doctor files into, so the window can name it before sending anything.
    /// A Doctor Bloom started uses the real project, not the test one, and a developer about to send a
    /// report by hand should be told which before they do it and not after.
    /// </summary>
    public string Project => _project;

    /// <summary>
    /// Sends a report that was gathered and deliberately NOT filed - a developer build, an automation run,
    /// or a failure that was simulated on purpose.
    ///
    /// All three refusals are right by default and all three are ones a developer sometimes wants to
    /// override for the report in front of them. "Report now" is no substitute: it gathers a WHOLE NEW
    /// report, impossible once the Bloom in question has died, and about a different moment even when it
    /// has not.
    /// </summary>
    public async Task<ReportNowResult> SendSavedReportAsync(
        string bundleDirectory,
        CancellationToken cancellation
    )
    {
        if (!_outbox.SendThisAfterAll(bundleDirectory))
            return new ReportNowResult(null, Queued: false);
        Note(
            $"sending a report that was saved but not filed, at somebody's request: {bundleDirectory}"
        );
        await DrainAsync(cancellation).ConfigureAwait(false);
        // Read the answer back off the bundle rather than from the drain, which reports on everything it
        // sent. What the person clicking wants to know is what happened to THEIR report.
        var bundle = _outbox
            .List()
            .FirstOrDefault(b =>
                string.Equals(b.Directory, bundleDirectory, StringComparison.OrdinalIgnoreCase)
            );
        return new ReportNowResult(
            bundle?.Metadata.IssueId,
            Queued: bundle?.Metadata.State == BundleState.Pending
        );
    }

    /// <summary>
    /// Drains, and tells the log what came of it. Returns nothing: a caller that wants to know what became
    /// of a particular report reads that back off its bundle afterwards.
    /// </summary>
    private async Task DrainAsync(CancellationToken cancellation)
    {
        try
        {
            await _drainGate.WaitAsync(cancellation).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        try
        {
            if (_outbox.Pending().Count == 0)
                return;
            var outcome = await _outbox
                .DrainAsync(new YouTrackSubmitter(), cancellation)
                .ConfigureAwait(false);
            if (outcome.Filed > 0)
            {
                // Name the cards: a count alone is no use to somebody reading the log after the fact and
                // trying to find what was filed.
                Note(
                    $"filed {outcome.Filed} report(s): {string.Join(", ", outcome.FiledIssueIds)}"
                );
                // And tell the window, so it can offer to open the card. This is the ONLY place that can:
                // gathering queues its report and returns without a card id. The last id is the newest,
                // which is the one an "Open card" button should go to.
                ReportFiled?.Invoke(this, outcome.FiledIssueIds[^1]);
            }
            else if (outcome.AnotherProcessIsSending)
                Note("another Freeze Doctor is sending the queued reports");
            RaiseStatusChanged();
            ConsiderExiting();
        }
        catch (OperationCanceledException) { }
        catch (Exception e)
        {
            Note($"could not send reports: {e.GetType().Name}");
        }
        finally
        {
            _drainGate.Release();
        }
    }

    /// <summary>
    /// Decides whether there is anything left worth staying alive for: a Bloom to watch, or a report
    /// waiting that might yet get out. Deliberately does NOT wait indefinitely on the outbox — a zombie
    /// Bloom or a permanently offline machine must not pin the Doctor forever.
    /// </summary>
    private void ConsiderExiting()
    {
        // Never quit mid-job. Gathering a report takes tens of seconds, and the moment we most want to be
        // patient is right after a Bloom has died — which is also the moment we have least left to watch.
        if (Volatile.Read(ref _workInFlight) > 0)
            return;

        // Both under the one lock, and the second is not fussiness: _lastBloomSeenAt is a nullable
        // DateTimeOffset, far too wide to be read atomically, and it is written under this lock from the
        // discovery thread while this runs on another. Reading it unlocked risks seeing half of one value
        // and half of another - and this is the code that decides whether the Doctor exits.
        DateTimeOffset? lastSeen;
        lock (_lock)
        {
            if (_watcher != null)
                return;
            lastSeen = _lastBloomSeenAt;
        }
        if (lastSeen == null)
            return; // we have not seen a Bloom yet; wait for one rather than exiting immediately

        var waited = DateTimeOffset.UtcNow - lastSeen.Value;
        var pending = _outbox.Pending().Count;
        if (pending > 0 && waited < LingerForOutbox)
            return;

        NothingLeftToDo?.Invoke(this, EventArgs.Empty);
    }

    private void RaiseStatusChanged()
    {
        List<string> lines;
        lock (_lock)
        {
            lines =
                _watcher == null
                    ? new List<string>()
                    : new List<string>
                    {
                        $"Bloom {_watcher.Target.ProcessId} ({_watcher.Target.Channel}): "
                            + Describe(_watcher.State),
                    };
        }
        if (lines.Count == 0)
            lines.Add("Bloom Status: Not running");

        var pending = _outbox.Pending().Count;
        StatusChanged?.Invoke(
            this,
            new DoctorStatus
            {
                BloomLines = lines,
                OutboxLine = pending switch
                {
                    0 => null,
                    1 => "1 report waiting to send",
                    _ => $"{pending} reports waiting to send",
                },
                LastEvent = _lastEvent,
            }
        );
    }

    /// <summary>The card's own vocabulary, so the window says what the card promised it would say.</summary>
    private static string Describe(TargetState state) =>
        state switch
        {
            TargetState.Healthy => "Running",
            TargetState.Suspect => "Running (not answering just now)",
            TargetState.Frozen => "Frozen",
            TargetState.Zombie => "Stuck in the background with no window",
            TargetState.Exited => "Not running",
            _ => state.ToString(),
        };

    private void Note(string message)
    {
        _lastEvent = $"{DateTime.Now:HH:mm:ss}  {message}";
        DoctorLog.Write(message);
        RaiseStatusChanged();
    }

    /// <summary>
    /// The newest of the kept early dumps that was taken of this Bloom, or null. Matched by identity, not
    /// by process id alone: the kept dumps outlive a quick restart, and the restarted Bloom can have been
    /// given the id of the one that died, whose late reports must not claim the new Bloom's dump.
    /// </summary>
    internal static EarlyFreezeDump? EarlyDumpOf(
        IEnumerable<EarlyFreezeDump> keepers,
        ProcessIdentity bloom
    ) => keepers.LastOrDefault(k => k.Bloom == bloom);

    private static void TryDeleteDirectory(string path)
    {
        try
        {
            if (Directory.Exists(path))
                RobustIO.DeleteDirectoryAndContents(path);
        }
        catch (Exception)
        {
            // Anything still in there has already been moved into the bundle; a leftover temp folder is
            // untidy, not harmful.
        }
    }

    /// <inheritdoc />
    public void Dispose()
    {
        _stopping.Cancel();
        _bloomStartedWait?.Unregister(null);
        _bloomStarted?.Dispose();
        _discovery?.Dispose();
        _drain?.Dispose();
        lock (_lock)
        {
            _watcher?.Dispose();
            _watcher = null;
            // Only a probe still held here, which by construction means no examination has claimed this
            // death - a claim takes the probe and takes over releasing it.
            _probe?.Dispose();
            _probe = null;
            foreach (var keeper in _earlyDumps)
                keeper.Dispose();
            _earlyDumps.Clear();
        }
        _stopping.Dispose();
        _drainGate.Dispose();
    }
}
