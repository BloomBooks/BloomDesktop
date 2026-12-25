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
    /// it only logs the send that it skipped, and reports no NonFatalProblem.
    /// </summary>
    [TestFixture]
    public class BloomWebSocketServerTests
    {
        private BloomWebSocketServer _server;

        [SetUp]
        public void Setup()
        {
            NonFatalProblem.LastNonFatalProblemReported = null;
            _server = new BloomWebSocketServer();
        }

        [TearDown]
        public void TearDown()
        {
            _server.Dispose();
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
        /// No Bloom reports the socket, not even a developer's; it only goes to the log.
        /// </summary>
        [Test]
        public void SendBundle_ToClosingSocket_ReportsNoProblem([Values] bool failsOnlyWhenSending)
        {
            var socket = MakeClosingSocket(failsOnlyWhenSending);
            _server.AddConnectionForUnitTests(socket);

            _server.SendString("book", "label-someBook", "Title Missing");

            // The send reached the socket's check, so a report would have been made here if any were.
            Mock.Get(socket).Verify(s => s.IsAvailable, Times.AtLeastOnce());
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
        }
    }
}
