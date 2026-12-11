using System.Collections.Generic;
using Bloom;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// An Event that outlasts a collection (BookRenamedEvent does) must be able to drop the
    /// subscribers that belonged to that collection while keeping Bloom's own. See BL-17439.
    /// </summary>
    [TestFixture]
    public class EventTests
    {
        private List<string> _calls;

        /// <summary>
        /// Each test starts with no recorded calls.
        /// </summary>
        [SetUp]
        public void Setup()
        {
            _calls = new List<string>();
        }

        private void ApplicationHandler(KeyValuePair<string, string> fromTo)
        {
            _calls.Add("application");
        }

        private void ProjectHandler(KeyValuePair<string, string> fromTo)
        {
            _calls.Add("project");
        }

        private static readonly KeyValuePair<string, string> SomeRename = new KeyValuePair<
            string,
            string
        >("old", "new");

        /// <summary>
        /// Subscribers present when RecordApplicationLevelSubscribers ran keep hearing the event;
        /// later ones, including lambdas that could never be unsubscribed, stop.
        /// </summary>
        [Test]
        public void ClearProjectLevelSubscribers_RemovesOnlyThoseSubscribedAfterRecording()
        {
            var renamed = new BookRenamedEvent();
            renamed.Subscribe(ApplicationHandler);
            renamed.RecordApplicationLevelSubscribers();
            renamed.Subscribe(ProjectHandler);
            // A lambda, as AccessibilityCheckApi subscribes, which can never be unsubscribed.
            renamed.Subscribe(fromTo => _calls.Add("lambda"));
            renamed.Raise(SomeRename);
            Assert.That(
                _calls,
                Is.EquivalentTo(new[] { "application", "project", "lambda" }),
                "Setup failed: every subscriber should hear the event before clearing"
            );
            _calls.Clear();

            renamed.ClearProjectLevelSubscribers();
            renamed.Raise(SomeRename);

            Assert.That(_calls, Is.EqualTo(new[] { "application" }));
        }

        /// <summary>
        /// With nothing recorded, no subscriber counts as application-level, so clearing removes all.
        /// </summary>
        [Test]
        public void ClearProjectLevelSubscribers_BeforeRecording_RemovesEverySubscriber()
        {
            var renamed = new BookRenamedEvent();
            renamed.Subscribe(ApplicationHandler);
            Assert.That(renamed.HasSubscribers, Is.True, "Setup failed: no subscriber");

            renamed.ClearProjectLevelSubscribers();

            Assert.That(renamed.HasSubscribers, Is.False);
        }

        /// <summary>
        /// Every collection that opens subscribes its objects again, so clearing has to work every
        /// time, not just the first.
        /// </summary>
        [Test]
        public void ClearProjectLevelSubscribers_SecondCollection_IsClearedToo()
        {
            var renamed = new BookRenamedEvent();
            renamed.Subscribe(ApplicationHandler);
            renamed.RecordApplicationLevelSubscribers();
            renamed.Subscribe(ProjectHandler);
            renamed.ClearProjectLevelSubscribers();
            renamed.Subscribe(ProjectHandler);

            renamed.ClearProjectLevelSubscribers();
            renamed.Raise(SomeRename);

            Assert.That(_calls, Is.EqualTo(new[] { "application" }));
        }
    }
}
