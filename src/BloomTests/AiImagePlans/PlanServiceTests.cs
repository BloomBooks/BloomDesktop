using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.AiImagePlans;
using NUnit.Framework;

namespace BloomTests.AiImagePlans
{
    /// <summary>The rules of the service itself, with providers that start no program.</summary>
    [TestFixture]
    public class PlanServiceTests
    {
        /// <summary>Is ready, and works on an image or a setup step until it is cancelled.</summary>
        private class FakeProvider : IPlanProvider
        {
            public string Id { get; }
            public bool CanInstall => false;
            public int Checks;
            public Func<Task<PlanStatus>> OnCheck = () => Task.FromResult(Ready);
            public Func<CancellationToken, Task<byte[]>> OnMakeImage;
            public CancellationToken ImageCancel;
            public CancellationToken SignInCancel;
            public bool IsDisposed;

            public FakeProvider(string id)
            {
                Id = id;
                OnMakeImage = async cancel =>
                {
                    await Task.Delay(Timeout.Infinite, cancel);
                    return null;
                };
            }

            public static PlanStatus Ready => new PlanStatus { state = PlanState.Ready };

            public Task<PlanStatus> Check()
            {
                Interlocked.Increment(ref Checks);
                return OnCheck();
            }

            public Task Install(IPlanProgress progress, CancellationToken cancel) =>
                throw new NotSupportedException();

            public Task SignIn(IPlanProgress progress, CancellationToken cancel)
            {
                SignInCancel = cancel;
                return Task.Delay(Timeout.Infinite, cancel);
            }

            public Task<byte[]> MakeImage(PlanImageJob job, CancellationToken cancel)
            {
                ImageCancel = cancel;
                return OnMakeImage(cancel);
            }

            public void Dispose() => IsDisposed = true;
        }

        private FakeProvider _chatGpt;
        private FakeProvider _google;
        private PlanService _service;

        [SetUp]
        public void Setup()
        {
            _chatGpt = new FakeProvider(PlanId.ChatGpt);
            _google = new FakeProvider(PlanId.Google);
            _service = new PlanService(_chatGpt, _google);
        }

        [TearDown]
        public void TearDown() => _service.Dispose();

        private static PlanImageRequest MakeRequest(
            string plan = PlanId.Google,
            string prompt = "a fox",
            string image = null,
            string aspectRatio = null
        ) =>
            new PlanImageRequest
            {
                providerId = plan,
                prompt = prompt,
                images = image == null ? Array.Empty<string>() : new[] { image },
                aspectRatio = aspectRatio,
            };

        private string StartImage()
        {
            var id = _service.StartImage(MakeRequest());
            StandInComputer.WaitUntil(
                () => _google.ImageCancel.CanBeCanceled,
                "the provider was asked for the image"
            );
            return id;
        }

        private PlanImageAnswer WaitForImage(string id)
        {
            PlanImageAnswer answer = null;
            StandInComputer.WaitUntil(
                () => (answer = _service.GetImage(id)).state != PlanImageAnswer.Running,
                "the image is made or has failed"
            );
            return answer;
        }

        /// <summary>Look, wait for what comes of it, and say how often each program has been looked at.</summary>
        private int[] Look(bool recheck = false, string plan = null)
        {
            _service.GetStatuses(recheck, plan);
            StandInComputer.WaitUntil(
                () =>
                    _service
                        .GetStatuses()
                        .All(s => s.state != PlanState.Checking && s.isRefreshing == null),
                "the programs have been looked at"
            );
            return new[] { _chatGpt.Checks, _google.Checks };
        }

        [Test]
        public void GetStatuses_AboutOnePlan_LooksOnlyAtThat()
        {
            Assert.That(Look(), Is.EqualTo(new[] { 1, 1 }));
            Assert.That(Look(recheck: true, PlanId.Google), Is.EqualTo(new[] { 1, 2 }));
            Assert.That(Look(recheck: true, PlanId.ChatGpt), Is.EqualTo(new[] { 2, 2 }));
        }

        [Test]
        public void GetStatuses_AboutAll_PassesOverOneThatWasReadyAMomentAgo()
        {
            _chatGpt.OnCheck = () =>
                Task.FromResult(new PlanStatus { state = PlanState.SignedOut });
            Assert.That(Look(), Is.EqualTo(new[] { 1, 1 }));
            Assert.That(Look(recheck: true), Is.EqualTo(new[] { 2, 1 }));
            _service.ReadyStaysFresh = TimeSpan.Zero;
            Assert.That(Look(recheck: true), Is.EqualTo(new[] { 3, 2 }));
        }

        [Test]
        public void ACheck_DoesNotWriteOverASignIn_ThatBeganMeanwhile()
        {
            var answer = new TaskCompletionSource<PlanStatus>();
            _google.OnCheck = () => answer.Task;
            _service.GetStatuses();
            _service.SignIn(PlanId.Google);

            answer.SetResult(new PlanStatus { state = PlanState.SignedOut });
            StandInComputer.WaitUntil(
                () => _google.SignInCancel.CanBeCanceled,
                "the sign-in goes on after the check"
            );

            Assert.That(_service.GetStatuses().Last().state, Is.EqualTo(PlanState.SigningIn));
        }

        [Test]
        public void ACheck_ThatFails_ShowsWhy()
        {
            _google.OnCheck = () => throw new OperationCanceledException();
            Look();
            var error = _service.GetStatuses().Last().error;
            Assert.That(error.code, Is.EqualTo(PlanErrorCode.Timeout));
            Assert.That(error.during, Is.EqualTo(PlanStep.Check));
        }

        [Test]
        public void AnImage_ThatNobodyAsksAbout_IsGivenUp()
        {
            var id = StartImage();
            _service.DropForgottenJobs();
            Assert.That(_service.GetImage(id).state, Is.EqualTo(PlanImageAnswer.Running));
            Assert.That(_google.ImageCancel.IsCancellationRequested, Is.False);

            _service.ForgottenAfter = TimeSpan.FromMilliseconds(-1);
            _service.DropForgottenJobs();

            Assert.That(_google.ImageCancel.IsCancellationRequested, Is.True);
            Assert.That(() => _service.GetImage(id), Throws.TypeOf<PlanException>());
        }

        [Test]
        public void AnImage_ThatTakesTooLong_EndsWithATimeout_AndThePlanIsFreeAgain()
        {
            _service.TimeToMakeImage = TimeSpan.FromMilliseconds(1);
            Assert.That(
                WaitForImage(_service.StartImage(MakeRequest())).error.code,
                Is.EqualTo(PlanErrorCode.Timeout)
            );

            _service.TimeToMakeImage = TimeSpan.FromMinutes(1);
            _google.OnMakeImage = _ => Task.FromResult(StandInComputer.MakePng());
            Assert.That(
                WaitForImage(_service.StartImage(MakeRequest())).image,
                Is.EqualTo(StandInComputer.MakePngUrl())
            );
        }

        [Test]
        public void AFile_ThatIsNoPicture_IsNoImage()
        {
            _google.OnMakeImage = _ => Task.FromResult(new byte[] { 1, 2, 3 });
            Assert.That(
                WaitForImage(_service.StartImage(MakeRequest())).error.code,
                Is.EqualTo(PlanErrorCode.NoImage)
            );
        }

        [Test]
        public void CancelAllImages_StopsThem_AndLeavesASignInAlone()
        {
            StartImage();
            _service.SignIn(PlanId.ChatGpt);
            StandInComputer.WaitUntil(
                () => _chatGpt.SignInCancel.CanBeCanceled,
                "the sign-in has begun"
            );

            _service.CancelAllImages();

            Assert.That(_google.ImageCancel.IsCancellationRequested, Is.True);
            Assert.That(_chatGpt.SignInCancel.IsCancellationRequested, Is.False);
        }

        [Test]
        public void Dispose_StopsEverything()
        {
            StartImage();
            _service.SignIn(PlanId.ChatGpt);
            StandInComputer.WaitUntil(
                () => _chatGpt.SignInCancel.CanBeCanceled,
                "the sign-in has begun"
            );

            _service.Dispose();

            Assert.That(_google.ImageCancel.IsCancellationRequested, Is.True);
            Assert.That(_chatGpt.SignInCancel.IsCancellationRequested, Is.True);
            Assert.That(_google.IsDisposed && _chatGpt.IsDisposed, Is.True);
        }

        [Test]
        public void StartImage_RefusesWhatIsNoImageRequest()
        {
            void AssertRefuses(PlanImageRequest request, string what) =>
                Assert.That(
                    () => _service.StartImage(request),
                    Throws
                        .TypeOf<PlanException>()
                        .With.Matches<PlanException>(e => e.Failure.code == PlanErrorCode.BadInput),
                    what
                );

            AssertRefuses(MakeRequest(plan: "other"), "a plan that does not exist");
            AssertRefuses(MakeRequest(prompt: " "), "no prompt");
            AssertRefuses(MakeRequest(image: @"C:\secret.png"), "a path");
            AssertRefuses(MakeRequest(image: "data:image/png;base64,aGVsbG8="), "a text");
            AssertRefuses(
                MakeRequest(image: "data:image/gif;base64,R0lGODlhAQABAAAAACw="),
                "a GIF"
            );
            AssertRefuses(MakeRequest(aspectRatio: "1:1\""), "a shape with something after it");
            AssertRefuses(
                new PlanImageRequest { providerId = PlanId.Google, prompt = "a" },
                "no list"
            );
            Assert.That(_google.ImageCancel.CanBeCanceled, Is.False);
        }
    }
}
