using System;
using SIL.Core.ClearShare;

namespace Bloom.Book
{
    /// <summary>
    /// The badge picture for each Creative Commons license, which a book holds as license.png.
    /// The badges are the PNG files in DistFiles/licenseBadges, named by license token. They are
    /// byte for byte the files that Bloom wrote for each license when it took the badge from
    /// libpalaso's CreativeCommonsLicense.GetImage(), so books' license.png files do not change.
    /// </summary>
    public static class LicenseBadges
    {
        /// <summary>
        /// The path of the badge for the license, or null when the license has no badge (a
        /// custom license, or none).
        /// </summary>
        public static string GetBadgePath(LicenseInfo license)
        {
            return license is CreativeCommonsLicenseInfo cc ? GetBadgePath(cc.Token) : null;
        }

        /// <summary>
        /// The path of the badge for a Creative Commons license token, such as "cc-by-nc" or
        /// "cc0". Every license that does not require attribution (its token lacks "by") shows
        /// the CC0 badge.
        /// </summary>
        public static string GetBadgePath(string creativeCommonsToken)
        {
            var badgeName = creativeCommonsToken.StartsWith("cc-by", StringComparison.Ordinal)
                ? creativeCommonsToken
                : "cc0";
            return BloomFileLocator.GetFileFromDistFiles("licenseBadges", badgeName + ".png");
        }
    }
}
