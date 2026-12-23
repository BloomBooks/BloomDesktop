using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows.Forms;
using Bloom.ImageProcessing;
using L10NSharp;

namespace Bloom.Edit
{
    public partial class JpegWarningDialog
        : SIL.Windows.Forms.Miscellaneous.FormForUsingPortableClipboard
    {
        // Under --dont-disturb this dialog must not take the keyboard from the person at the machine
        // while something else drives Bloom (see Program.StartupDontDisturb).
        protected override bool ShowWithoutActivation => Program.StartupDontDisturb;

        public JpegWarningDialog()
        {
            InitializeComponent();
            _warningText.Text = LocalizationManager
                .GetString(
                    "EditTab.JpegWarningDialog.WarningText",
                    @"The file you’ve chosen is a “JPEG” file. JPEG files are perfect for photographs and color artwork. However, JPEG files are a big problem for black and white line art. Problems include:
• Fuzziness and grey dots.
• Large file sizes, making the book hard to share.
• If there are many large JPEGs, Bloom may not have enough memory to make PDF files.

Note: Because JPEG is “lossy”, converting a JPEG to PNG, TIFF, or BMP actually makes things even worse. If this is black and white line art, you want to get an original scan in one of those formats.

Please select from one of the following, then click “OK”:"
                )
                .Replace("\r\n", "\n")
                .Replace("\n", Environment.NewLine);
        }

        private void _okButton_Click(object sender, EventArgs e)
        {
            DialogResult = _cancelRadioButton.Checked ? DialogResult.Cancel : DialogResult.OK;
            Close();
        }

        /// <summary>
        /// Tells whether the supplied image looks suspiciously like a file that
        /// would be better off as a PNG. Not particularly smart, but fast.
        /// </summary>
        public static Boolean ShouldWarnAboutJpeg(BloomImage image)
        {
            var sampleLinePercentages = new[] { 20, 50, 70 };
            var rows = sampleLinePercentages
                .Select(percentage =>
                    MagickPixels.RowToRgb(image.Picture, (int)(image.Height * (percentage / 100.0)))
                )
                .ToList();
            return rows.Any(HasLotsOfWhiteSpace) && !rows.Any(HasLotsOfColor);
        }

        /// <summary>
        /// True if the row of pixels (R, G, B bytes) has more distinct colors than line art would.
        /// </summary>
        private static bool HasLotsOfColor(byte[] row)
        {
            //what's a good threshold?
            //Higher than one would think, as we want to detect pictures that don't have color just because they were
            //mistakenly made into a jpeg.
            //A  drawing with just 4 colors had 62 once ran through jpeg.
            // Just turning the bloom placeholder flower into jpeg gives us 10 "colors" (different shades of grey)
            const int threshold = 100;
            var colors = new HashSet<int>();
            for (var i = 0; i < row.Length; i += 3)
                colors.Add((row[i] << 16) | (row[i + 1] << 8) | row[i + 2]);
            return colors.Count > threshold;
        }

        /// <summary>
        /// True if more than half of the row's pixels (R, G, B bytes) are white or nearly white.
        /// </summary>
        private static bool HasLotsOfWhiteSpace(byte[] row)
        {
            const double threshold = .5; // we'll warn if any of the samples we take of the image show > 50% white
            return GetPercentWhiteOfLine(row) > threshold;
        }

        /// <summary>
        /// How much of the row of pixels (R, G, B bytes) is white or nearly white, from 0 to 1.
        /// </summary>
        private static double GetPercentWhiteOfLine(byte[] row)
        {
            const int maxCombinedRgbValueToBeConsideredWhite = 3 * 253; // true white is 255. We'll count off-white as well
            var whiteCount = 0;
            for (var i = 0; i < row.Length; i += 3)
            {
                //we'll add up the R, G, and B
                if (row[i] + row[i + 1] + row[i + 2] > maxCombinedRgbValueToBeConsideredWhite)
                    ++whiteCount;
            }
            return whiteCount / (row.Length / 3.0);
        }
    }
}
