using System;
using Bloom;
using Microsoft.Web.WebView2.Core;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// Tests of which failures of a browser's processes Bloom reports, and of how Bloom turns what an
    /// e2e run asks for into its browser's switches: the display scaling
    /// (BLOOM_E2E_DEVICE_SCALE_FACTOR) and whether to mute it (BLOOM_E2E_MUTE_AUDIO).
    /// </summary>
    [TestFixture]
    public class WebView2BrowserTests
    {
        /// <summary>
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

        /// <summary>
        /// The browser is muted in an e2e run that does not ask to be heard, and never otherwise,
        /// so that nothing in a user's environment can silence Bloom.
        /// </summary>
        [TestCase(true, null, true)]
        [TestCase(true, "1", true)]
        [TestCase(true, "0", false)]
        [TestCase(false, null, false)]
        [TestCase(false, "1", false)]
        public void MuteAudioForE2eTests_OnlyInAnE2eRunThatDoesNotAskToBeHeard(
            bool runningE2eTests,
            string variable,
            bool expected
        )
        {
            var originalRunningE2eTests = Program.RunningE2eTests;
            var originalVariable = Environment.GetEnvironmentVariable("BLOOM_E2E_MUTE_AUDIO");
            try
            {
                Program.RunningE2eTests = runningE2eTests;
                Environment.SetEnvironmentVariable("BLOOM_E2E_MUTE_AUDIO", variable);

                Assert.That(WebView2Browser.MuteAudioForE2eTests, Is.EqualTo(expected));
            }
            finally
            {
                Program.RunningE2eTests = originalRunningE2eTests;
                Environment.SetEnvironmentVariable("BLOOM_E2E_MUTE_AUDIO", originalVariable);
            }
        }
    }
}
