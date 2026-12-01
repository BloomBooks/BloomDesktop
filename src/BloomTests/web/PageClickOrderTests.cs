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

            Assert.That(order.IsNewest(1000), Is.True);
            Assert.That(order.IsNewest(2000), Is.True);
            Assert.That(order.IsNewest(3000), Is.True);
        }

        [Test]
        public void IsNewest_ClickOlderThanOneActedOn_Ignored()
        {
            var order = new PageClickOrder();
            order.IsNewest(1000);
            order.IsNewest(3000);

            Assert.That(order.IsNewest(2000), Is.False);
            Assert.That(
                order.IsNewest(4000),
                Is.True,
                "an ignored click must not count as the newest"
            );
        }

        [Test]
        public void IsNewest_ClickWithNoTime_AlwaysActedOnAndChangesNothing()
        {
            var order = new PageClickOrder();
            order.IsNewest(3000);

            Assert.That(order.IsNewest(null), Is.True);
            Assert.That(order.IsNewest(2000), Is.False);
        }
    }
}
