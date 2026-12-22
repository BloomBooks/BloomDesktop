using System.Windows.Forms;
using Bloom;
using Microsoft.Web.WebView2.Core;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// Tests of how Bloom turns the display scaling that an e2e test asks for
    /// (BLOOM_E2E_DEVICE_SCALE_FACTOR) into its browser's --force-device-scale-factor switch.
    /// </summary>
    [TestFixture]
    public class WebView2BrowserTests
    {
        /// <summary>
        /// Bloom reports a failed process as fatal only when the browser cannot recover from it:
        /// WebView2 starts a new GPU process by itself, and a busy page may answer again.
        /// </summary>
        [TestCase(CoreWebView2ProcessFailedKind.RenderProcessExited, true)]
        [TestCase(CoreWebView2ProcessFailedKind.BrowserProcessExited, true)]
        [TestCase(CoreWebView2ProcessFailedKind.RenderProcessUnresponsive, false)]
        [TestCase(CoreWebView2ProcessFailedKind.GpuProcessExited, false)]
        [TestCase(CoreWebView2ProcessFailedKind.UtilityProcessExited, false)]
        public void LeavesBrowserDead_OnlyWhenTheBrowserCannotRecover(
            CoreWebView2ProcessFailedKind kind,
            bool expected
        )
        {
            Assert.That(WebView2Browser.LeavesBrowserDead(kind), Is.EqualTo(expected));
        }

        /// <summary>
        /// The browsers that make thumbnails and check pages have no parent, and WinForms says that such
        /// a control is visible. The death of one must not close Bloom.
        /// </summary>
        [Test]
        public void IsInVisibleWindow_ControlWithoutParent_False()
        {
            using var control = new UserControl();
            Assert.That(control.Visible, Is.True, "Sanity check: what WinForms says of it");

            Assert.That(WebView2Browser.IsInVisibleWindow(control), Is.False);
        }

        /// <summary>
        /// A positive number becomes the switch, with the number as Chromium reads it.
        /// </summary>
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

        /// <summary>
        /// Anything but a positive number gives no switch, so no other text, such as a second
        /// switch, can reach the browser's command line.
        /// </summary>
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

        /// <summary>
        /// The switch is written with a decimal point, which Chromium needs, even when the
        /// culture writes numbers with a decimal comma.
        /// </summary>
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
