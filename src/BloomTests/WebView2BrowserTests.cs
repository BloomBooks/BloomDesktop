using Bloom;
using NUnit.Framework;

namespace BloomTests
{
    [TestFixture]
    public class WebView2BrowserTests
    {
        [TestCase("1.25", "--force-device-scale-factor=1.25")]
        [TestCase("1.5", "--force-device-scale-factor=1.5")]
        [TestCase("2", "--force-device-scale-factor=2")]
        public void DeviceScaleFactorSwitch_PositiveNumber_GivesTheSwitch(
            string scale,
            string expected
        )
        {
            Assert.That(WebView2Browser.DeviceScaleFactorSwitch(scale), Is.EqualTo(expected));
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("0")]
        [TestCase("-1.25")]
        [TestCase("NaN")]
        [TestCase("Infinity")]
        [TestCase("1.25 --disable-web-security")]
        [TestCase("big")]
        public void DeviceScaleFactorSwitch_NotAPositiveNumber_GivesNone(string scale)
        {
            Assert.That(WebView2Browser.DeviceScaleFactorSwitch(scale), Is.Null);
        }

        [Test]
        [SetCulture("fr-FR")]
        public void DeviceScaleFactorSwitch_CultureWithDecimalComma_StillWritesAPoint()
        {
            Assert.That(
                WebView2Browser.DeviceScaleFactorSwitch("1.25"),
                Is.EqualTo("--force-device-scale-factor=1.25")
            );
        }
    }
}
