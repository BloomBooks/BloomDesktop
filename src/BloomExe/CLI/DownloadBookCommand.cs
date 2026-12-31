using System;
using System.Diagnostics;
using System.Threading.Tasks;
using Bloom.Properties;
using Bloom.WebLibraryIntegration;
using CommandLine;
using L10NSharp;

namespace Bloom.CLI
{
    /// <summary>
    /// This command downloads the specified book to the specified destination.
    /// See DownloadBookOptions for the expected options.
    /// </summary>
    class DownloadBookCommand
    {
        public static Task<int> HandleSilentDownload(DownloadBookOptions options)
        {
            // This task will be all the program does. We need to do enough setup so that
            // the download code can work, then tear it down.
            UploadCommand.UseUtf8ConsoleOutput(); // for the path of the book, which has its title in it
            Program.SetUpErrorHandling();
            try
            {
                using (var applicationContainer = new ApplicationContainer())
                {
                    LocalizationManager.SetUILanguage(Settings.Default.UserInterfaceLanguage);
                    var downloader = new BookDownload(ProjectContext.CreateBloomS3Client());
                    // Since Bloom is not a normal console app, when run from a command line, the new command prompt
                    // appears at once. The extra newlines here are attempting to separate this from our output.
                    Console.WriteLine("\nstarting download");
                    var bookFolder = downloader.HandleDownloadWithoutProgress(
                        options.Url,
                        options.DestinationPath,
                        options.ForEdit
                    );
                    Console.WriteLine(("\ndownload complete\n"));
                    if (options.ForEdit != null)
                        Console.WriteLine($"The book is in {bookFolder}");
                }
                return Task.FromResult(0);
            }
            catch (Exception ex)
            {
                Console.WriteLine(ex);
                return Task.FromResult(1);
            }
        }
    }
}

// Used with https://github.com/gsscoder/commandline, which we get via nuget.
// (using the beta of commandline 2.0, as of Bloom 3.8)

[Verb("download", HelpText = "Download a book to a specified location")]
public class DownloadBookOptions
{
    [Option(
        "url",
        HelpText = "url of folder on S3, e.g., https://s3.amazonaws.com/BloomLibraryBooks/someone@example.com/0a2745dd-ca98-47ea-8ba4-2cabc67022e5",
        Required = true
    )]
    public string Url { get; set; }

    [Option(
        "dest",
        HelpText = "destination path in which to place book folder (excludes book title)",
        Required = true
    )]
    public string DestinationPath { get; set; }

    [Option(
        "for-edit",
        HelpText = "To correct a book and upload it again: the id of the book, from the address of its page on bloomlibrary.org. This makes a new collection for the book in the destination, with the settings that the book was uploaded with. They keep the book's branding, even if its subscription has expired.",
        Required = false
    )]
    public string ForEdit { get; set; }
}
