using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using NUnit.Framework;

namespace BloomTests.web
{
    /// <summary>
    /// Tests of the application-level/project-level split in the endpoint registrations.
    /// </summary>
    /// <remarks>
    /// This is the mechanism collection switching depends on. Every ProjectContext registers the same
    /// set of project-level endpoint patterns, and RegisterEndpointHandler throws on a duplicate key --
    /// deliberately, since a real double registration is a programming error. So the handler table has
    /// to be back to its application-level contents before the next project is built. When a project
    /// failed part way through being built and did not manage that, every later collection in that run
    /// died with "An item with the same key has already been added. Key: audio/startrecord" until Bloom
    /// was restarted. See BL-16678.
    /// </remarks>
    [TestFixture]
    public class BloomApiHandlerTests
    {
        private BloomApiHandler _handler;

        // Two of the patterns a real project registers, and one the ApplicationContainer registers
        // before any project exists.
        private const string kProjectPattern = "audio/startRecord";
        private const string kOtherProjectPattern = "collections/list";
        private const string kApplicationPattern = "common/instanceInfo";

        [SetUp]
        public void Setup()
        {
            _handler = new BloomApiHandler(new BookSelection());
        }

        private void Register(string pattern)
        {
            _handler.RegisterEndpointHandler(pattern, request => { }, false);
        }

        /// <summary>
        /// The sanity check for the tests below: registering the same pattern twice really does throw,
        /// so a test that re-registers without failing is telling us something.
        /// </summary>
        [Test]
        public void RegisterEndpointHandler_SamePatternTwice_Throws()
        {
            Register(kProjectPattern);

            Assert.That(() => Register(kProjectPattern), Throws.ArgumentException);
        }

        /// <summary>
        /// The invariant a project's teardown has to restore. See the remarks on this fixture.
        /// </summary>
        [Test]
        public void ClearProjectLevelHandlers_ThenRegisterAgain_DoesNotThrow()
        {
            Register(kApplicationPattern);
            _handler.RecordApplicationLevelHandlers();
            Register(kProjectPattern);
            Register(kOtherProjectPattern);
            // Sanity check: without the clear, this is the failure the user saw.
            Assert.That(
                () => Register(kProjectPattern),
                Throws.ArgumentException,
                "the point of the test is that re-registering is what used to fail"
            );

            _handler.ClearProjectLevelHandlers();

            Assert.That(() => Register(kProjectPattern), Throws.Nothing);
            Assert.That(() => Register(kOtherProjectPattern), Throws.Nothing);
        }

        [Test]
        public void ClearProjectLevelHandlers_LeavesApplicationLevelHandlersRegistered()
        {
            Register(kApplicationPattern);
            _handler.RecordApplicationLevelHandlers();
            Register(kProjectPattern);

            _handler.ClearProjectLevelHandlers();

            // Still there, so re-registering it is still an error. The application-level handlers are
            // registered once by the ApplicationContainer and must survive every collection switch;
            // the collection chooser itself is served by them.
            Assert.That(() => Register(kApplicationPattern), Throws.ArgumentException);
        }

        [Test]
        public void HasProjectLevelHandlers_OnlyWhenAProjectHasRegisteredSomething()
        {
            Register(kApplicationPattern);
            _handler.RecordApplicationLevelHandlers();
            Assert.That(
                _handler.HasProjectLevelHandlers,
                Is.False,
                "application-level handlers should not count as project-level ones"
            );

            Register(kProjectPattern);
            Assert.That(_handler.HasProjectLevelHandlers, Is.True);

            _handler.ClearProjectLevelHandlers();
            Assert.That(_handler.HasProjectLevelHandlers, Is.False);
        }

        /// <summary>
        /// Bloom's startup registers application-level handlers before it knows anything about a
        /// collection, so nothing should be treated as project-level until that snapshot is taken.
        /// </summary>
        [Test]
        public void ClearProjectLevelHandlers_BeforeSnapshotWasTaken_ClearsEverything()
        {
            Register(kApplicationPattern);

            _handler.ClearProjectLevelHandlers();

            Assert.That(() => Register(kApplicationPattern), Throws.Nothing);
        }

        /// <summary>
        /// A collection's page can still send requests while the next collection is being opened.
        /// While the next project registers its endpoints, a request for one that it has not
        /// registered yet is not a missing endpoint, so it gets a 404 and no problem report, and the
        /// endpoints that it has registered so far are not available yet. See BL-17569.
        /// </summary>
        [Test]
        public void RegisterProjectHandlers_RequestWhileRegistering_AnswersNotFoundWithoutReporting()
        {
            Register(kApplicationPattern);
            _handler.RecordApplicationLevelHandlers();
            PretendRequestInfo info = null;

            _handler.RegisterProjectHandlers(() =>
            {
                Register(kProjectPattern);
                Assert.That(
                    _handler.HasProjectLevelHandlers,
                    Is.False,
                    "a project's endpoints should not be available before they are all registered"
                );
                info = RequestMissingEndpoint().GetAwaiter().GetResult();
            });

            Assert.That(info.StatusCode, Is.EqualTo(404));
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
            Assert.That(_handler.HasProjectLevelHandlers, Is.True);
        }

        /// <summary>
        /// A project that fails part way through registering leaves none of its endpoints behind,
        /// so the next project can register the same patterns. See BL-16678.
        /// </summary>
        [Test]
        public void RegisterProjectHandlers_RegistrationThrows_LeavesNoProjectHandlers()
        {
            Register(kApplicationPattern);
            _handler.RecordApplicationLevelHandlers();

            Assert.That(
                () =>
                    _handler.RegisterProjectHandlers(() =>
                    {
                        Register(kProjectPattern);
                        throw new System.ApplicationException("the project failed to open");
                    }),
                Throws.TypeOf<System.ApplicationException>()
            );

            Assert.That(_handler.HasProjectLevelHandlers, Is.False);
            Assert.That(
                () => _handler.RegisterProjectHandlers(() => Register(kProjectPattern)),
                Throws.Nothing
            );
        }

        /// <summary>
        /// A project that registers a pattern that is already registered is still a programming
        /// error while its registrations wait to be published.
        /// </summary>
        [Test]
        public void RegisterProjectHandlers_PatternAlreadyRegistered_Throws()
        {
            Register(kApplicationPattern);
            _handler.RecordApplicationLevelHandlers();

            Assert.That(
                () => _handler.RegisterProjectHandlers(() => Register(kApplicationPattern)),
                Throws.ArgumentException
            );
        }

        /// <summary>
        /// Once a project has registered all its endpoints, a request for one that does not exist is
        /// a programming error, and is still reported as one.
        /// </summary>
        [Test]
        public async Task ProcessRequestAsync_MissingEndpointAfterAProjectRegistered_ReportsIt()
        {
            Register(kApplicationPattern);
            _handler.RecordApplicationLevelHandlers();
            _handler.RegisterProjectHandlers(() => Register(kProjectPattern));

            var info = await RequestMissingEndpoint();

            Assert.That(info.StatusCode, Is.EqualTo(404));
            Assert.That(
                NonFatalProblem.LastNonFatalProblemReported,
                Does.Contain("Cannot Find API Endpoint")
            );
        }

        /// <summary>
        /// Ask the handler for an endpoint that no test registers, one that the Collections tab of a
        /// collection that is closing asks for, with the record of the last reported problem
        /// cleared first.
        /// </summary>
        private async Task<PretendRequestInfo> RequestMissingEndpoint()
        {
            const string localPath = "api/collections/book/thumbnail";
            var info = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + localPath
            );
            NonFatalProblem.LastNonFatalProblemReported = null;

            var handled = await _handler.ProcessRequestAsync(info, localPath);

            Assert.That(handled, Is.True, "an api/ request is always answered");
            return info;
        }
    }
}
