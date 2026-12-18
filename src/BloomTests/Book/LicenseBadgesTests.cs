using System.Collections.Generic;
using Bloom.Book;
using Bloom.ImageProcessing;
using NUnit.Framework;
using SIL.Core.ClearShare;
using SIL.IO;
using static SIL.Core.ClearShare.CreativeCommonsLicenseInfo;
using WinFormsCreativeCommonsLicense = SIL.Windows.Forms.ClearShare.CreativeCommonsLicense;

namespace BloomTests.Book
{
    [TestFixture]
    public class LicenseBadgesTests
    {
        private static IEnumerable<TestCaseData> AllCreativeCommonsLicenses()
        {
            foreach (var attributionRequired in new[] { true, false })
            foreach (var commercialUseAllowed in new[] { true, false })
            foreach (
                var rule in new[]
                {
                    DerivativeRules.Derivatives,
                    DerivativeRules.NoDerivatives,
                    DerivativeRules.DerivativesWithShareAndShareAlike,
                }
            )
                yield return new TestCaseData(
                    MakeUrl(attributionRequired, commercialUseAllowed, rule)
                ).SetArgDisplayNames(
                    $"by={attributionRequired},commercial={commercialUseAllowed},{rule}"
                );
            yield return new TestCaseData(CC0Url).SetArgDisplayNames("cc0");
            yield return new TestCaseData(
                "http://creativecommons.org/licenses/by-sa/3.0/igo/"
            ).SetArgDisplayNames("igo");
            yield return new TestCaseData(
                "http://creativecommons.org/licenses/by-nc/2.0/"
            ).SetArgDisplayNames("version 2.0");
        }

        private static string MakeUrl(
            bool attributionRequired,
            bool commercialUseAllowed,
            DerivativeRules rule
        )
        {
            return new CreativeCommonsLicenseInfo(
                attributionRequired,
                commercialUseAllowed,
                rule
            ).Url;
        }

        /// <summary>
        /// Every book's license.png must stay byte for byte what Bloom wrote when it took the badge
        /// from libpalaso's WinForms CreativeCommonsLicense, so this compares our badge with
        /// that badge saved the way Bloom saved it.
        /// </summary>
        [TestCaseSource(nameof(AllCreativeCommonsLicenses))]
        public void GetBadge_CreativeCommonsLicense_IsWhatLibpalasoBadgeSavedAs(string url)
        {
            AssertBadgeIsWhatLibpalasoSaved(
                LicenseBadges.GetBadge(
                    CreativeCommonsLicenseInfo.CreateCreativeCommonsLicenseInfoFromUrl(url)
                ),
                WinFormsCreativeCommonsLicense.FromLicenseUrl(url),
                url
            );
        }

        [Test]
        public void GetBadge_CustomLicense_IsNull()
        {
            Assert.That(
                LicenseBadges.GetBadge(new CustomLicenseInfo { RightsStatement = "mine" }),
                Is.Null
            );
        }

        [Test]
        public void GetBadge_NullLicense_IsNull()
        {
            Assert.That(LicenseBadges.GetBadge(new NullLicense()), Is.Null);
        }

        /// <summary>
        /// The tokens a CreativeCommonsLicenseInfo can have. The front end asks for a badge by
        /// token, and gets the badge that libpalaso's license for that token had.
        /// </summary>
        [TestCase("cc0")]
        [TestCase("cc-by")]
        [TestCase("cc-by-sa")]
        [TestCase("cc-by-nd")]
        [TestCase("cc-by-nc")]
        [TestCase("cc-by-nc-sa")]
        [TestCase("cc-by-nc-nd")]
        [TestCase("cc-nc")]
        [TestCase("cc-nc-sa")]
        [TestCase("cc-nd")]
        [TestCase("cc-sa")]
        public void GetBadge_Token_IsWhatLibpalasoBadgeForThatTokenSavedAs(string token)
        {
            AssertBadgeIsWhatLibpalasoSaved(
                LicenseBadges.GetBadge(token),
                (WinFormsCreativeCommonsLicense)WinFormsCreativeCommonsLicense.FromToken(token),
                token
            );
        }

        private static void AssertBadgeIsWhatLibpalasoSaved(
            byte[] badge,
            WinFormsCreativeCommonsLicense libpalasoLicense,
            string what
        )
        {
            Assert.That(badge, Is.Not.Null);
            using (var saved = TempFile.WithExtension(".png"))
            {
                using (var libpalasoBadge = libpalasoLicense.GetImage())
                    ImageUtils.SaveOrDeletePngImageToPath(libpalasoBadge, saved.Path);
                Assert.That(
                    badge,
                    Is.EqualTo(RobustFile.ReadAllBytes(saved.Path)),
                    $"the badge should be what Bloom saved for {what}"
                );
            }
        }
    }
}
