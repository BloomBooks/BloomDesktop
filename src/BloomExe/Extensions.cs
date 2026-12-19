using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.ToPalaso;
using Bloom.Utils;
using SIL.Code;

namespace Bloom
{
    public static class Extensions
    {
        /// <summary>
        /// Returns a localhost URL to a file
        /// </summary>
        /// <param name="fileName">The raw filename used by the operating system</param>
        /// <returns>A well-formed, singly-encoded URL (special characters in the filename will be duly escaped, except for directory separators, which will be converted to '/' (if necessary))</returns>
        public static string ToLocalhost(this string fileName)
        {
            // don't do this if it is done already
            if (
                fileName.StartsWith(
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash,
                    StringComparison.Ordinal
                )
            )
                return fileName;

            return BloomServer.ServerUrlWithBloomPrefixEndingInSlash
                + fileName.EscapeFileNameForHttp();
        }

        public static string FromLocalhost(this string uri)
        {
            if (
                uri.StartsWith(
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash,
                    StringComparison.Ordinal
                )
            )
                uri = uri.Substring(BloomServer.ServerUrlWithBloomPrefixEndingInSlash.Length)
                    .UnescapeFileNameForHttp();
            return uri;
        }

        public static readonly char[] kDirectorySeparators = new char[] { '\\', '/' };

        /// <summary>
        /// Escapes a number of characters that need it for our url/http processing.
        /// </summary>
        /// <remarks>
        /// Note that calls to EscapeFileNameForHttp() must be matched by an equal number of
        /// subsequent calls to UnescapeFileNameForHttp().  (Normally each is called once.)
        /// </remarks>
        public static string EscapeFileNameForHttp(this string fileName)
        {
            // Our original implementation manually escaped the following characters: '%', ':', '#', '?', and '(', ')' (In BL-117, parenthesis in the URL was not working correctly)
            // Now we rely on a System.Uri function, which is more thorough about escaping characters.
            try
            {
                var escapedPathComponents = fileName
                    .Split(kDirectorySeparators)
                    .Select(Uri.EscapeDataString);
                string escapedFileName = String.Join("/", escapedPathComponents);
                return escapedFileName;
            }
            catch (Exception e)
            {
                var path = fileName;
                if (MiscUtils.ContainsSurrogatePairs(fileName))
                    path = MiscUtils.QuoteUnicodeCodePointsInPath(fileName);
                throw new ApplicationException("Error escaping filename for http: " + path, e);
            }
        }

        /// <summary>
        /// Remove the escaping of characters that need it for our url/http processing to restore
        /// a valid file pathname.
        /// </summary>
        /// <remarks>
        /// Note that calls to UnescapeFileNameForHttp() must be matched by an equal number of
        /// previous calls to EscapeFileNameForHttp().  (Normally each is called once.)
        /// </remarks>
        public static string UnescapeFileNameForHttp(this string uri)
        {
            // Our original implementation manually unescaped the escape sequences for the following characters: ' ', ':', '#', '?', '(', ')', and '%'
            // Now we just wrap a System.Uri function (which is more thorough about unescaping escape sequences)
            // and convert it into an extension method
            return Uri.UnescapeDataString(uri);
        }

        /// <summary>
        /// Put the form in front of other applications right now. We stay topmost for a moment
        /// instead of dropping it immediately: when another window is in the process of coming to
        /// the front as a result of Bloom recently closing its own window, that raise can arrive
        /// after ours, and an instant toggle loses to it. Clearing TopMost re-asserts our place
        /// at the top of the ordinary windows anyway, so the late drop wins the race whichever
        /// order things happened in.  See BL-16690, BL-16784.
        ///
        /// Being topmost is not enough by itself. If another application holds the foreground,
        /// Windows refuses our Activate(), so the window we raised is still not the *active* one,
        /// and dropping topmost lands us behind that active window again -- measurably: with only
        /// the topmost toggle, Bloom came up second, right behind Chrome. So we also take the
        /// foreground for real. See ForceWindowToForeground.
        ///
        /// The two halves differ by platform, deliberately: the topmost hold happens on Linux as
        /// well as Windows, while only taking the foreground is Windows-only. We kept the hold
        /// cross-platform because the race it wins is not peculiar to Windows, so there was no
        /// reason to withhold it -- but note that it is unverified on Linux, since we do not
        /// currently build or test there. Before this, Shell.FinishPuttingShellInFront toggled topmost
        /// instantly, so Linux did not hold it at all. BL-16784.
        ///
        /// Does nothing under --dont-disturb: taking the foreground is exactly what a Bloom driven
        /// by something other than the person at the keyboard must not do (Program.StartupDontDisturb).
        /// </summary>
        public static void BringToFrontNow(this Form form)
        {
            if (form.IsDisposed || Program.StartupDontDisturb)
                return;
            form.TopMost = true;
            form.Activate();
            ProcessExtra.ForceWindowToForeground(form.Handle);
            var timer = UiThread.Current.CreateTimer();
            timer.Interval = 1500;
            timer.Tick += (s, e) =>
            {
                timer.Dispose();
                if (!form.IsDisposed)
                    form.TopMost = false;
            };
            timer.Start();
        }

        /// <summary>
        /// Arrange for the form to put itself in front of other applications when it is first
        /// shown. A window shown while another application (say, the Windows Explorer window
        /// Bloom was launched from) holds the foreground opens behind it, and a dialog with no
        /// owner is then very hard to find. See BL-16690.
        /// </summary>
        public static void BringToFrontWhenShown(this Form form)
        {
            form.Shown += (sender, args) => form.BringToFrontNow();
        }

        public static int ToInt(this bool value)
        {
            if (value)
                return 1;
            return 0;
        }

        public static void AppendLineFormat(
            this StringBuilder sb,
            string format,
            params object[] args
        )
        {
            sb.AppendLine(string.Format(format, args));
        }

        public static void SizeTextRectangleToText(this ToolStripItemTextRenderEventArgs args)
        {
            var textSize = TextRenderer.MeasureText(args.Graphics, args.Text, args.TextFont);
            const int padding = 2;

            var rc = args.TextRectangle;
            var changed = false;

            // adjust the rectangle to fit the calculated text size
            if (rc.Width < textSize.Width + padding)
            {
                var diffX = textSize.Width + 2 - rc.Width;
                rc.X -= diffX / 2;
                rc.Width += diffX;
                changed = true;
            }

            if (rc.Height < textSize.Height + padding)
            {
                var diffY = textSize.Height + 2 - rc.Height;
                rc.Y -= diffY / 2;
                rc.Height += diffY;
                changed = true;
            }

            // if nothing changed, return now
            if (!changed)
                return;

            args.TextRectangle = rc;
        }

        /// <summary>
        /// Gets the Text property, un-escaping it if necessary
        /// </summary>
        public static string GetTextSafely(this Label label)
        {
            return TextUtils.UnescapeWinForms(label.Text, label.UseMnemonic);
        }

        /// <summary>
        /// Sets the Text property to {text}, escaping it if necessary.
        /// Precondition: Only valid as long as {label.UseMnemonic} does not change.
        /// </summary>
        /// <param name="text">The un-escaped value of text (that which should be read by user)</param>
        public static void SetTextSafely(this Label label, string text)
        {
            label.Text = TextUtils.EscapeForWinForms(text, label.UseMnemonic);
        }

        /// <summary>
        /// Gets the Text property, un-escaping it if necessary
        /// </summary>
        public static string GetTextSafely(this Button button)
        {
            return TextUtils.UnescapeWinForms(button.Text, button.UseMnemonic);
        }

        /// <summary>
        /// Sets the Text property to {text}, escaping it if necessary.
        /// Precondition: Only valid as long as {label.UseMnemonic} does not change.
        /// </summary>
        /// <param name="text">The un-escaped value of text (that which should be read by user)</param>
        public static void SetTextSafely(this Button button, string text)
        {
            button.Text = TextUtils.EscapeForWinForms(text, button.UseMnemonic);
        }

        /// <summary>
        /// Returns the result of combining one item from each iteration using the given function.
        /// If either sequence is too short, the function is passed the appropriate default value,
        /// so that the output length equals the longer input length.
        /// </summary>
        public static IEnumerable<T> MapUnevenPairs<T1, T2, T>(
            this IEnumerable<T1> first,
            IEnumerable<T2> second,
            Func<T1, T2, T> operation
        )
        {
            using (var iter1 = first.GetEnumerator())
            using (var iter2 = second.GetEnumerator())
            {
                while (iter1.MoveNext())
                {
                    if (iter2.MoveNext())
                    {
                        yield return operation(iter1.Current, iter2.Current);
                    }
                    else
                    {
                        yield return operation(iter1.Current, default(T2));
                    }
                }
                while (iter2.MoveNext())
                {
                    yield return operation(default(T1), iter2.Current);
                }
            }
        }

        /// <summary>
        /// Returns the result of combining an array of lists into a list of arrays.
        /// The resulting arrays will have the same length as the input array.
        /// Items will have corresponding positions.
        /// The input arrays may not always have the same length. The result's length
        /// will equal the longest input list.
        /// Where some inputs are shorter, the appropriate default value is inserted
        /// into items that need it.
        /// </summary>
        public static IEnumerable<T[]> MapUnevenLists<T>(List<T>[] inputs)
        {
            var result = new List<T[]>();
            var maxLength = inputs.Max(x => x.Count);
            // I think of this starting with a row of columns (each item in inputs is a column),
            // producing a column of rows (each item in results is a row)
            for (int row = 0; row < maxLength; row++)
            {
                var item = new T[inputs.Length];
                for (int column = 0; column < inputs.Length; column++)
                {
                    item[column] = inputs[column].Count <= row ? default(T) : inputs[column][row];
                }
                result.Add(item);
            }
            return result;
        }
    }
}
