using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Fleck;
using Moq;
using NUnit.Framework;

namespace BloomTests.web
{
    /// <summary>
    /// What BloomWebSocketServer.SendBundle does with a socket that its page has begun to close:
    /// whether it reports a NonFatalProblem or only logs the send that it skipped.
    /// </summary>
    [TestFixture]
    public class BloomWebSocketServerTests
    {
        private const string kNotAvailable = "web socket is not available when trying to send";

        private bool _originalRunningE2eTests;
        private BloomWebSocketServer _server;

        [SetUp]
        public void Setup()
        {
            _originalRunningE2eTests = Program.RunningE2eTests;
            NonFatalProblem.LastNonFatalProblemReported = null;
            _server = new BloomWebSocketServer();
        }

        [TearDown]
        public void TearDown()
        {
            _server.Dispose();
            BloomWebSocketServer.IsDeveloperBuildForUnitTests = null;
            Program.RunningE2eTests = _originalRunningE2eTests;
            NonFatalProblem.LastNonFatalProblemReported = null;
        }

        /// <summary>
        /// A socket that says that it is not available, as Fleck's does once its page has begun to
        /// close it and before Fleck's OnClose removes it; or one that says that it is available and
        /// then throws when Bloom sends on it.
        /// </summary>
        private static IWebSocketConnection MakeClosingSocket(bool failsOnlyWhenSending)
        {
            var socket = new Mock<IWebSocketConnection>();
            socket.Setup(s => s.IsAvailable).Returns(failsOnlyWhenSending);
            socket
                .Setup(s => s.Send(It.IsAny<string>()))
                .Throws(new ConnectionNotAvailableException("closing"));
            return socket.Object;
        }

        /// <summary>
        /// Only a developer's Bloom outside e2e runs reports the socket; every other Bloom only logs it.
        /// </summary>
        [Test]
        public void SendBundle_ToClosingSocket_ReportsOnlyForDeveloperBuildOutsideE2e(
            [Values] bool isDeveloperBuild,
            [Values] bool runningE2eTests,
            [Values] bool failsOnlyWhenSending
        )
        {
            BloomWebSocketServer.IsDeveloperBuildForUnitTests = isDeveloperBuild;
            Program.RunningE2eTests = runningE2eTests;
            _server.AddConnectionForUnitTests(MakeClosingSocket(failsOnlyWhenSending));

            _server.SendString("book", "label-someBook", "Title Missing");

            Assert.That(
                NonFatalProblem.LastNonFatalProblemReported,
                isDeveloperBuild && !runningE2eTests ? Does.StartWith(kNotAvailable) : Is.Null
            );
        }
    }
}
