using Bloom.web;
using NUnit.Framework;

namespace BloomTests.web
{
    /// <summary>
    /// Page clicks can reach Bloom out of the order they were made in; an older one must not undo a
    /// newer one (BL-17258).
    /// </summary>
    [TestFixture]
    public class PageClickOrderTests
    {
        [Test]
        public void IsNewest_ClicksInOrder_AllActedOn()
        {
            var order = new PageClickOrder();

            Assert.That(order.IsNewest("a", 1), Is.True);
            Assert.That(order.IsNewest("a", 2), Is.True);
            Assert.That(order.IsNewest("a", 3), Is.True);
        }

        [Test]
        public void IsNewest_ClickOlderThanOneActedOn_Ignored()
        {
            var order = new PageClickOrder();
            order.IsNewest("a", 1);
            order.IsNewest("a", 3);

            Assert.That(order.IsNewest("a", 2), Is.False);
            Assert.That(
                order.IsNewest("a", 2),
                Is.False,
                "an ignored click must not lower the newest number acted on"
            );
            Assert.That(order.IsNewest("a", 4), Is.True);
        }

        [Test]
        public void IsNewest_ClickFromAnotherSession_ActedOnAndStartsAfresh()
        {
            // The workspace was reloaded, so its count started again.
            var order = new PageClickOrder();
            order.IsNewest("a", 57);

            Assert.That(order.IsNewest("b", 1), Is.True);
            Assert.That(order.IsNewest("b", 2), Is.True);
            Assert.That(order.IsNewest("b", 1), Is.False);
        }

        [Test]
        public void IsNewest_ClickWithNoNumber_AlwaysActedOnAndChangesNothing()
        {
            var order = new PageClickOrder();
            order.IsNewest("a", 3);

            Assert.That(order.IsNewest(null, null), Is.True);
            Assert.That(order.IsNewest("a", 2), Is.False);
        }
    }
}
