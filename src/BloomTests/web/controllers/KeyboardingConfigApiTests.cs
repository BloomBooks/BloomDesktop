using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.web.controllers;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    [TestFixture]
    public class KeyboardingConfigApiTests
    {
        private BloomServer _server;

        [OneTimeSetUp]
        public void OneTimeSetUp()
        {
            _server = new BloomServer(new BookSelection());
            new KeyboardingConfigApi().RegisterWithApiHandler(_server.ApiHandler);
        }

        [OneTimeTearDown]
        public void OneTimeTearDown()
        {
            RetiredTestServers.Retire(_server);
            _server = null;
        }

        /// <summary>
        /// While Bloom reloads a collection no form is open to ask about the input method on.
        /// The page then gets long-press, and no problem is reported (BL-17654).
        /// </summary>
        [Test]
        public void UseLongpress_NoFormOpen_ReplyTrueWithoutReportingAProblem()
        {
            Assert.That(
                Shell.GetShellOrOtherOpenForm(),
                Is.Null,
                "test setup: another test left a form open"
            );
            NonFatalProblem.LastNonFatalProblemReported = null;

            var result = ApiTest.GetString(_server, "keyboarding/useLongpress");

            Assert.That(result, Is.EqualTo("true"));
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
        }
    }
}
