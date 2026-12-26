using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using SIL.Reporting;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// Keeps how each plan stands, and runs what the AI Image Editor asks for: one setup step and one image at a time for
    /// each plan. It never repeats a request that failed, because that could use up the plan without the person knowing.
    ///
    /// What goes to Bloom's log is sent with problem reports. So it only gets our own words and codes, and nothing that a
    /// program printed.
    /// </summary>
    internal sealed class PlanService : IDisposable
    {
        // Tests replace these.
        internal TimeSpan TimeToMakeImage = TimeSpan.FromMinutes(8);
        internal TimeSpan TimeToSignIn = TimeSpan.FromMinutes(10);

        /// <summary>
        /// How long after the last question about it an image is given up. An editor that is still there asks every second,
        /// or every minute when it is hidden.
        /// </summary>
        internal TimeSpan ForgottenAfter = TimeSpan.FromMinutes(3);

        /// <summary>A look at every plan passes over one that was found ready within this time.</summary>
        internal TimeSpan ReadyStaysFresh = TimeSpan.FromSeconds(30);

        private const int kMostLogLines = 100;
        private static readonly Regex kAspectRatio = new Regex(@"^\d{1,2}:\d{1,2}\z");

        private class Plan
        {
            public IPlanProvider Provider;
            public PlanStatus Status;

            /// <summary>The install or sign-in that is under way, or null.</summary>
            public CancellationTokenSource Setup;

            /// <summary>The look at the program that is under way, or null. It never fails.</summary>
            public Task Check;

            /// <summary>
            /// When the last check that found it ready began. MinValue when the last check found something else.
            /// </summary>
            public DateTime FoundReadyAt = DateTime.MinValue;
            public bool IsMakingImage;
        }

        private class Job
        {
            public PlanImageAnswer Answer = new PlanImageAnswer { state = PlanImageAnswer.Running };

            /// <summary>
            /// Stops the program, and drops the job. It does so by itself when nobody asks for a while.
            /// </summary>
            public readonly CancellationTokenSource Cancel = new CancellationTokenSource();
        }

        // Guards everything below, and what is in it.
        private readonly object _lock = new object();
        private readonly List<Plan> _plans;
        private readonly Dictionary<string, Job> _jobs = new Dictionary<string, Job>();

        /// <summary>For tests.</summary>
        internal int CountOfJobs
        {
            get
            {
                lock (_lock)
                    return _jobs.Count;
            }
        }

        /// <summary>Make the service. It starts nothing until it is asked.</summary>
        public PlanService(params IPlanProvider[] providers)
        {
            _plans = providers.Select(provider => new Plan { Provider = provider }).ToList();
            foreach (var plan in _plans)
                SetStatus(plan, new PlanStatus { state = PlanState.Checking });
        }

        private static void Log(Plan plan, string message) =>
            Logger.WriteEvent("AI image plans: {0}: {1}", plan.Provider.Id, message);

        private Plan GetPlan(string providerId) =>
            _plans.FirstOrDefault(plan => plan.Provider.Id == providerId)
            ?? throw new PlanException(PlanErrorCode.BadInput, "There is no such plan.");

        /// <summary>Replace the status. Of the old one, only what never changes stays.</summary>
        private static void SetStatus(Plan plan, PlanStatus status)
        {
            status.providerId = plan.Provider.Id;
            status.canInstall = plan.Provider.CanInstall;
            plan.Status = status;
        }

        private static void SetError(Plan plan, string step, Exception e)
        {
            var failure =
                e is OperationCanceledException
                    ? new PlanException(
                        PlanErrorCode.Timeout,
                        "The program did not answer in time."
                    ).Failure
                    : PlanException.Describe(e);
            failure.during = step;
            Log(plan, $"{step} failed: {failure.code} ({e.GetType().Name})");
            SetStatus(plan, new PlanStatus { state = PlanState.Error, error = failure });
        }

        /// <summary>
        /// Look at a program, unless that is under way already. Call it inside the lock.
        /// </summary>
        private void Check(Plan plan)
        {
            if (plan.Check != null)
                return;
            // A plan that is ready stays so while we ask again, so that the settings do not flicker.
            if (plan.Status.state != PlanState.Ready)
                SetStatus(plan, new PlanStatus { state = PlanState.Checking });
            plan.FoundReadyAt = DateTime.MinValue;
            var startedAt = DateTime.UtcNow;
            plan.Check = Task.Run(async () =>
            {
                PlanStatus status = null;
                Exception problem = null;
                try
                {
                    status = await plan.Provider.Check();
                }
                catch (Exception e)
                {
                    problem = e;
                }
                lock (_lock)
                {
                    plan.Check = null;
                    if (status?.state == PlanState.Ready)
                        plan.FoundReadyAt = startedAt;
                    // An install or sign-in that began meanwhile shows its own progress.
                    if (plan.Setup != null)
                        return;
                    if (problem != null)
                        SetError(plan, PlanStep.Check, problem);
                    else
                    {
                        if (status.error != null)
                            status.error.during = PlanStep.Check;
                        SetStatus(plan, status);
                    }
                }
            });
        }

        /// <summary>
        /// Say at once how each plan stands, with Checking for what is not known yet. The AI Image Editor asks again.
        /// </summary>
        /// <param name="recheck">Whether to look at the programs again. What comes of that is in a later answer.</param>
        /// <param name="providerId">The only plan to look at again, or null to look at each that was not found ready a
        /// moment ago, because a look can start a slow program.</param>
        public PlanStatus[] GetStatuses(bool recheck = false, string providerId = null)
        {
            lock (_lock)
            {
                var asked = providerId == null ? null : GetPlan(providerId);
                foreach (var plan in _plans)
                {
                    if (plan.Setup != null || plan.IsMakingImage)
                        continue;
                    var isWanted =
                        recheck
                        && (
                            asked == null
                                ? DateTime.UtcNow - plan.FoundReadyAt >= ReadyStaysFresh
                                : plan == asked
                        );
                    if (isWanted || plan.Status.state == PlanState.Checking)
                        Check(plan);
                }
                return _plans
                    .Select(plan =>
                    {
                        if (plan.Check == null || plan.Status.state != PlanState.Ready)
                            return plan.Status;
                        var status = plan.Status.Clone();
                        status.isRefreshing = true;
                        return status;
                    })
                    .ToArray();
            }
        }

        /// <summary>Puts the progress of one setup step into the status of its plan.</summary>
        private class Progress : IPlanProgress
        {
            private readonly PlanService _service;
            private readonly Plan _plan;
            private readonly CancellationTokenSource _setup;

            /// <summary>For one step, whose cancellation source tells it apart from a later one.</summary>
            public Progress(PlanService service, Plan plan, CancellationTokenSource setup)
            {
                _service = service;
                _plan = plan;
                _setup = setup;
            }

            private void Change(Action<PlanStatus> change)
            {
                lock (_service._lock)
                {
                    // It can still come after the step was cancelled.
                    if (_plan.Setup != _setup || _setup.IsCancellationRequested)
                        return;
                    var status = _plan.Status.Clone();
                    change(status);
                    _plan.Status = status;
                }
            }

            /// <inheritdoc />
            public void AddLogLine(string line)
            {
                line = PlanText.Redact(line).TrimEnd();
                if (line == "")
                    return;
                Change(status =>
                    status.log = (status.log ?? Array.Empty<string>())
                        .Append(line)
                        .TakeLast(kMostLogLines)
                        .ToArray()
                );
            }

            /// <inheritdoc />
            public void SetDownloadedBytes(long bytes) =>
                Change(status => status.downloadedBytes = bytes);

            /// <inheritdoc />
            public void SetSignInUrl(string url) => Change(status => status.signInUrl = url);
        }

        /// <summary>
        /// Start an install or a sign-in. Call it inside the lock.
        /// </summary>
        /// <param name="timeLimit">null if the work has one of its own</param>
        private void StartSetup(
            Plan plan,
            string step,
            string state,
            TimeSpan? timeLimit,
            Func<IPlanProgress, CancellationToken, Task> work
        )
        {
            if (plan.Setup != null)
                throw new PlanException(PlanErrorCode.Busy, "This is already under way.");
            var setup = new CancellationTokenSource();
            var progress = new Progress(this, plan, setup);
            var earlierCheck = plan.Check;
            plan.Setup = setup;
            Log(plan, $"{step} started");
            SetStatus(plan, new PlanStatus { state = state });
            Task.Run(async () =>
            {
                using var timeUp = new CancellationTokenSource(
                    timeLimit ?? Timeout.InfiniteTimeSpan
                );
                using var stop = CancellationTokenSource.CreateLinkedTokenSource(
                    setup.Token,
                    timeUp.Token
                );
                Exception problem = null;
                try
                {
                    if (earlierCheck != null)
                        await earlierCheck;
                    stop.Token.ThrowIfCancellationRequested();
                    await work(progress, stop.Token);
                }
                catch (OperationCanceledException) when (timeUp.IsCancellationRequested)
                {
                    problem = new PlanException(
                        PlanErrorCode.Timeout,
                        $"The {step} took too long."
                    );
                }
                catch (Exception e)
                {
                    problem = e;
                }
                lock (_lock)
                {
                    plan.Setup = null;
                    if (problem != null && !setup.IsCancellationRequested)
                    {
                        SetError(plan, step, problem);
                        return;
                    }
                    Log(plan, $"{step} {(problem == null ? "ended" : "was cancelled")}");
                    SetStatus(plan, new PlanStatus { state = PlanState.Checking });
                    Check(plan);
                }
            });
        }

        /// <summary>Start to install the program. The statuses then tell how it goes.</summary>
        public void Install(string providerId)
        {
            lock (_lock)
            {
                var plan = GetPlan(providerId);
                if (!plan.Provider.CanInstall)
                    throw new PlanException(
                        PlanErrorCode.BadInput,
                        "This program cannot be installed from here."
                    );
                StartSetup(
                    plan,
                    PlanStep.Install,
                    PlanState.Installing,
                    null,
                    plan.Provider.Install
                );
            }
        }

        /// <summary>Start to sign in. The statuses then tell how it goes.</summary>
        public void SignIn(string providerId)
        {
            lock (_lock)
            {
                var plan = GetPlan(providerId);
                StartSetup(
                    plan,
                    PlanStep.SignIn,
                    PlanState.SigningIn,
                    TimeToSignIn,
                    plan.Provider.SignIn
                );
            }
        }

        /// <summary>Stop an install or a sign-in, if one is under way.</summary>
        public void CancelSetup(string providerId)
        {
            CancellationTokenSource setup;
            lock (_lock)
                setup = GetPlan(providerId).Setup;
            // Outside the lock, because this runs whatever waits for it.
            setup?.Cancel();
        }

        /// <summary>
        /// Start to make an image with the plan that the request names, and return the id to ask about it with. Throws a
        /// PlanException when something is wrong with the request, or while that plan is making another image.
        /// </summary>
        /// <param name="isStillWanted">Whether somebody is there who wants the image. This asks at a moment when
        /// CancelAllImages is not at work. So whoever makes this false and then calls CancelAllImages can be sure that no
        /// image is left.</param>
        public string StartImage(PlanImageRequest request, Func<bool> isStillWanted)
        {
            var plan = GetPlan(request.providerId);
            if (string.IsNullOrWhiteSpace(request.prompt) || request.images == null)
                throw new PlanException(
                    PlanErrorCode.BadInput,
                    "An image request needs a prompt and a list of images."
                );
            if (request.aspectRatio != null && !kAspectRatio.IsMatch(request.aspectRatio))
                throw new PlanException(
                    PlanErrorCode.BadInput,
                    "The aspect ratio must look like 16:9."
                );
            var work = new PlanImageJob
            {
                Prompt = request.prompt,
                Images = request.images.Select(PlanImage.FromDataUrl).ToList(),
                AspectRatio = request.aspectRatio,
            };
            var id = Guid.NewGuid().ToString("N");
            var job = new Job();
            lock (_lock)
            {
                if (!isStillWanted())
                    throw new PlanException(
                        PlanErrorCode.Failed,
                        "The AI Image Editor has closed."
                    );
                if (plan.IsMakingImage)
                    throw new PlanException(
                        PlanErrorCode.Busy,
                        "This plan is still making another image."
                    );
                plan.IsMakingImage = true;
                _jobs[id] = job;
            }
            job.Cancel.Token.Register(() =>
            {
                lock (_lock)
                    _jobs.Remove(id);
            });
            job.Cancel.CancelAfter(ForgottenAfter);
            Task.Run(() => MakeImage(plan, work, job));
            return id;
        }

        private async Task MakeImage(Plan plan, PlanImageJob work, Job job)
        {
            Log(plan, $"making an image from {work.Images.Count} input images");
            using var timeUp = new CancellationTokenSource(TimeToMakeImage);
            using var stop = CancellationTokenSource.CreateLinkedTokenSource(
                timeUp.Token,
                job.Cancel.Token
            );
            var answer = new PlanImageAnswer { state = PlanImageAnswer.Failed };
            try
            {
                var image =
                    PlanImage.FromBytes(await plan.Provider.MakeImage(work, stop.Token))
                    ?? throw new PlanException(
                        PlanErrorCode.NoImage,
                        "The program's file is not an image."
                    );
                answer = new PlanImageAnswer
                {
                    state = PlanImageAnswer.Done,
                    image = image.ToDataUrl(),
                };
            }
            catch (Exception) when (job.Cancel.IsCancellationRequested)
            {
                answer.error = new PlanFailure
                {
                    code = PlanErrorCode.Failed,
                    message = "Cancelled.",
                };
            }
            catch (Exception) when (timeUp.IsCancellationRequested)
            {
                answer.error = new PlanFailure
                {
                    code = PlanErrorCode.Timeout,
                    message = "No image arrived in the time allowed.",
                };
            }
            catch (Exception e)
            {
                answer.error = PlanException.Describe(e);
            }
            Log(plan, "image: " + (answer.error?.code ?? answer.state));
            lock (_lock)
            {
                // Together, so that whoever sees the answer can ask for the next image.
                job.Answer = answer;
                plan.IsMakingImage = false;
            }
        }

        /// <summary>Say how it stands with an image. A final answer is given once.</summary>
        public PlanImageAnswer GetImage(string jobId)
        {
            lock (_lock)
            {
                if (jobId == null || !_jobs.TryGetValue(jobId, out var job))
                    throw new PlanException(
                        PlanErrorCode.Failed,
                        "There is no such image request."
                    );
                var isFinal = job.Answer.state != PlanImageAnswer.Running;
                if (isFinal)
                    _jobs.Remove(jobId);
                job.Cancel.CancelAfter(isFinal ? Timeout.InfiniteTimeSpan : ForgottenAfter);
                return job.Answer;
            }
        }

        /// <summary>
        /// Forget an image, and stop the program that is making it, so that it does not go on using the plan.
        /// </summary>
        public void CancelImage(string jobId) => CancelImages(id => id == jobId);

        /// <summary>CancelImage for all images, for when nobody is left who wants them.</summary>
        public void CancelAllImages() => CancelImages(_ => true);

        private void CancelImages(Func<string, bool> which)
        {
            List<Job> jobs;
            lock (_lock)
                jobs = _jobs.Where(job => which(job.Key)).Select(job => job.Value).ToList();
            // Outside the lock, because this runs whatever waits for it.
            foreach (var job in jobs)
                job.Cancel.Cancel();
        }

        /// <summary>Stop everything that this service has started.</summary>
        public void Dispose()
        {
            CancelAllImages();
            foreach (var plan in _plans)
            {
                CancelSetup(plan.Provider.Id);
                plan.Provider.Dispose();
            }
        }
    }
}
