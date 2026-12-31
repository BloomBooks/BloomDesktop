using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using Bloom.CLI;
using Bloom.ToPalaso;
using Bloom.WebLibraryIntegration;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>What came of an upload.</summary>
    /// <param name="Address">that of the book's page on Bloom Library, or null if the book was not uploaded</param>
    /// <param name="Problem">why the book was not uploaded, or null</param>
    /// <param name="Details">all that Bloom said, for the AI</param>
    internal record UploadResult(string Address, string Problem = null, string Details = "");

    /// <summary>
    /// The upload of a book that the person has seen in a chat. The AI writes the folder of the book (see AiChatUpload.tsx),
    /// and Bloom uploads it when the person has clicked the button. A second Bloom does that with the "upload" command, so
    /// that the rules of CommandLineBookUploader apply.
    /// </summary>
    internal static class BookToUpload
    {
        /// <summary>
        /// The full path of a book of this collection, or null if the folder that the AI wrote is not one.
        /// </summary>
        public static string FindFolder(string asked, string collectionFolder)
        {
            if (string.IsNullOrWhiteSpace(asked) || !Path.IsPathFullyQualified(asked))
                return null;
            // This also works out any "..".
            var folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(asked));
            return
                string.Equals(
                    Path.GetDirectoryName(folder),
                    Path.TrimEndingDirectorySeparator(Path.GetFullPath(collectionFolder)),
                    StringComparison.OrdinalIgnoreCase
                ) && CommandLineBookUploader.IsBookFolder(folder)
                ? folder
                : null;
        }

        /// <summary>
        /// Upload a book, which must be locked, and wait for that. It takes minutes.
        /// </summary>
        /// <param name="email">of the login that is in the settings, where the second Bloom finds it</param>
        /// <param name="stop">ends the upload. Then this throws an OperationCanceledException.</param>
        public static UploadResult Upload(string folder, string email, CancellationToken stop)
        {
            var options =
                $"-u {Program.QuoteArgument(email)} -d {BookUpload.Destination} --update --accept-agreements";
            // Then that Bloom does not upload to the real site either.
            if (Program.RunningE2eTests)
                options += " --e2e";
            var (exitCode, output, errors) = ProcessExtra
                .RunHidden(ChildBloom.GetStartInfo("upload", folder, options), stop)
                .GetAwaiter()
                .GetResult();
            if (exitCode != 0)
                Logger.WriteEvent(
                    $"An upload for the Assistant ended with exit code {exitCode}. {output}{errors}"
                );
            return ReadResult(output);
        }

        /// <summary>Find out what the "upload" command says that it did. See CommandLineBookUploader.</summary>
        internal static UploadResult ReadResult(string output)
        {
            var uploaded = Regex.Match(output, @"The book has been uploaded: (\S+)");
            if (uploaded.Success)
                return new UploadResult(uploaded.Groups[1].Value, null, output.Trim());
            const string kStart = "Error: ";
            var errors = output
                .Split('\n')
                .Select(line => line.Trim())
                .Where(line => line.StartsWith(kStart, StringComparison.Ordinal))
                .Select(line =>
                    // There is nothing above in the chat but the other errors.
                    line.Substring(kStart.Length).Replace(" See the messages above.", "")
                )
                .ToList();
            return new UploadResult(
                null,
                errors.Any()
                    ? string.Join("\n", errors)
                    : "The book was not uploaded. Bloom stopped before it was done.",
                output.Trim()
            );
        }
    }
}
