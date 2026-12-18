using System;
using System.IO;
using SIL.Core.ClearShare;

namespace Bloom.Book
{
    /// <summary>
    /// The badge picture for each Creative Commons license, which a book holds as license.png.
    /// The badges are PNGs embedded in Bloom.exe from src/BloomExe/Resources/LicenseBadges, named
    /// by license token, so that every way of installing Bloom has them. They are byte for byte
    /// the files that Bloom wrote for each license when it took the badge from libpalaso's
    /// CreativeCommonsLicense.GetImage(), so books' license.png files do not change.
    /// </summary>
    public static class LicenseBadges
    {
        /// <summary>
        /// The PNG badge for the license, or null when the license has no badge (a custom
        /// license, or none).
        /// </summary>
        public static byte[] GetBadge(LicenseInfo license)
        {
            return license is CreativeCommonsLicenseInfo cc ? GetBadge(cc.Token) : null;
        }

        /// <summary>
        /// The PNG badge for a Creative Commons license token, such as "cc-by-nc" or "cc0", or null
        /// for a token that no license has. Every license that does not require attribution (its
        /// token lacks "by") shows the CC0 badge.
        /// </summary>
        public static byte[] GetBadge(string creativeCommonsToken)
        {
            var badgeName = creativeCommonsToken.StartsWith("cc-by", StringComparison.Ordinal)
                ? creativeCommonsToken
                : "cc0";
            using (
                var stream = typeof(LicenseBadges).Assembly.GetManifestResourceStream(
                    "LicenseBadges." + badgeName + ".png"
                )
            )
            using (var bytes = new MemoryStream())
            {
                if (stream == null)
                    return null;
                stream.CopyTo(bytes);
                return bytes.ToArray();
            }
        }
    }
}
