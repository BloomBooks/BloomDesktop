using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Bloom.Properties;
using Bloom.WebLibraryIntegration;
using CommandLine;
using L10NSharp;

namespace Bloom.CLI
{
    /// <summary>
    /// Uploads a book or folder of books to BloomLibrary
    /// usage:
    ///		upload [options] {path to a book, a collection, or a folder that holds collections}
    /// </summary>
    class UploadCommand
    {
        public static bool IsUploading;

        /// <summary>
        /// Write what we print in UTF-8, since the console's own code page lacks many characters, such as those
        /// in a book's title.
        /// </summary>
        internal static void UseUtf8ConsoleOutput()
        {
            try
            {
                Console.OutputEncoding = Encoding.UTF8;
            }
            catch (Exception)
            {
                // There is no console, because the program that started us has none (Visual Studio, for
                // one). What we print still goes to whoever reads our output.
                Console.SetOut(Utf8Writer(Console.OpenStandardOutput()));
                Console.SetError(Utf8Writer(Console.OpenStandardError()));
            }
        }

        /// <summary>Writes to a stream at once, as Console.Out does, and with no byte order mark.</summary>
        private static TextWriter Utf8Writer(Stream stream) =>
            new StreamWriter(stream, new UTF8Encoding(false)) { AutoFlush = true };

        public static async Task<int> Handle(UploadParameters options)
        {
            UseUtf8ConsoleOutput();

            IsUploading = true;
            // -u user, and <path> are all required, so they must contain strings.
            // -d destination has a default value, so it also must contain a string.
            options.Path = options.Path.TrimEnd(new[] { '/', '\\', System.IO.Path.PathSeparator }); // remove any trailing slashes
            if (!System.IO.Directory.Exists(options.Path))
            {
                Console.WriteLine($"Error: There is no folder {options.Path}");
                return 1;
            }
            // validate the value for the upload destination.
            options.Dest = options.Dest.ToLowerInvariant();
            switch (options.Dest)
            {
                case UploadDestination.Development:
                case UploadDestination.Production:
                    break;
                default:
                    Console.WriteLine(
                        $"Error: Upload destination (-d) must be one of {UploadDestination.Development} or {UploadDestination.Production}"
                    );
                    return 1;
            }
            BookUpload.Destination = options.Dest; // must be set before calling SetupErrorHandling() (or BloomLibraryBookApiClient constructor)
            BookUpload.IsDryRun = options.DryRun; // must be set before calling SetupErrorHandling() (or BloomLibraryBookApiClient constructor)
            if (BookUpload.IsUploadForbiddenInE2eRun)
            {
                Console.WriteLine($"Error: {BookUpload.kUploadForbiddenInE2eRunMessage}");
                return 1;
            }

            // This task will be all the program does. We need to do enough setup so that
            // the upload code can work, then tear it down.
            Program.SetUpErrorHandling();
            try
            {
                using (var applicationContainer = new ApplicationContainer())
                {
                    LocalizationManager.SetUILanguage(Settings.Default.UserInterfaceLanguage);
                    var singleBookUploader = new BookUpload(
                        new BloomLibraryBookApiClient(),
                        ProjectContext.CreateBloomS3Client(),
                        applicationContainer.BookThumbNailer
                    );
                    if (options.DryRun)
                    {
                        Console.WriteLine(
                            $"\nThe following actions would happen if --dry-run were disabled:"
                        );
                    }

                    // Since Bloom is not a normal console app, when run from a command line, the new command prompt
                    // appears at once. The extra newlines here are attempting to separate this from our output.
                    switch (options.Dest)
                    {
                        case UploadDestination.Development:
                            Console.WriteLine("\nThe upload will go to dev.bloomlibrary.org.");
                            break;
                        case UploadDestination.Production:
                            Console.WriteLine("\nThe upload will go to bloomlibrary.org.");
                            break;
                    }
                    if (CommandLineBookUploader.IsBookFolder(options.Path))
                    {
                        // This reports its own success or failure.
                        var uploaded = await new CommandLineBookUploader(
                            singleBookUploader,
                            new Bloom.Utils.ConsoleProgress()
                        ).UploadBook(applicationContainer, options);
                        return uploaded ? 0 : 1;
                    }

                    Console.WriteLine("\nStarting upload...");
                    var uploader = new BulkUploader(singleBookUploader);
                    var succeeded = await uploader.BulkUpload(applicationContainer, options);
                    if (!succeeded)
                    {
                        // Don't say "complete" and exit 0 when books failed; whatever is driving us
                        // (a partner's script, our nightly e2e test) needs to see the failure. The
                        // individual errors are already in BloomBulkUploadLog.txt. (BL-16869)
                        Console.WriteLine("\nBulk upload FAILED. See BloomBulkUploadLog.txt.\n");
                        return 1;
                    }
                    Console.WriteLine(
                        options.DryRun
                            ? "\nDry run complete. Nothing was uploaded.\n"
                            : "\nBulk upload complete.\n"
                    );
                }
                return 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine(ex);
                return 1;
            }
        }
    }
}

// Used with https://github.com/gsscoder/commandline, which we get via nuget.

// Note: you only see this help via "bloom --help", not via "bloom upload --help".

[Verb(
    "upload",
    HelpText = "Upload a book, or collections of books, to bloomlibrary.org. Given a book's folder, this will upload that book, which requires --accept-agreements and, unless the book was downloaded for editing, a Bloom subscription. Given a folder that is a collection, this will upload all of its books. Given any other folder, it will search for descendant folders that contain collections. Uploading collections requires an Enterprise subscription and a default bookshelf.\r\nExample: bloom upload \"c:\\foo\\all my collections\" -u me@example.com -d production. (Do not use a trailing slash). "
        + " Normally, this command will skip books of a collection that have not changed.\r\nIn order to authenticate, you must first run \"bloom login\", or sign in on the Publish:Web screen of Bloom and then quit."
)]
public class UploadParameters
{
    [Value(
        0,
        MetaName = "path",
        HelpText = "Specify the path to a book's folder, or to a folder containing books to upload at some level within.",
        Required = true
    )]
    public string Path { get; set; }

    [Option(
        'e',
        "excludeMusicAudio",
        HelpText = "Exclude music (background) audio files from upload.  (The default is to upload music files.)",
        Required = false
    )]
    public bool ExcludeMusicAudio { get; set; }

    [Option(
        'u',
        "user",
        HelpText = "Specify the email account for the upload. Must match the email that you signed in with, using \"bloom login\" or the Publish:Web screen of Bloom.",
        Required = true
    )]
    public string UploadUser { get; set; }

    [Option(
        'T',
        "preserveThumbnails",
        HelpText = "Preserve any existing thumbnail images: don't try to recreate them.",
        Required = false
    )]
    public bool PreserveThumbnails { get; set; }

    [Option(
        'd',
        "destination",
        HelpText = "'dev' will upload to dev.bloomlibrary.org (you will need to use an account from there). 'production' will upload to bloomlibrary.org",
        Required = true
    )]
    public string Dest { get; set; }

    [Option(
        "dry-run",
        Default = false,
        HelpText = "If present, performs a dry-run: uploads nothing, but prints out what would happen. (For collections, this still brings each book's own files up to date, as opening it in Bloom does.)",
        Required = false
    )]
    public bool DryRun { get; set; }

    [Option(
        'F',
        "force",
        HelpText = "When uploading collections, upload each book even if existing .lastUploadInfo content indicates that it has already been uploaded.",
        Required = false
    )]
    public bool ForceUpload { get; set; }

    [Option(
        "accept-agreements",
        HelpText = "Required to upload a single book. States that you agree to what the Publish:Web screen of Bloom asks you to agree to. Leave this out to see the agreements.",
        Required = false
    )]
    public bool AcceptAgreements { get; set; }

    [Option(
        "update",
        HelpText = "When uploading a single book, replace the copy that is already on the site. Without this, Bloom does not upload a book that is already there. (Uploading a collection always replaces them.)",
        Required = false
    )]
    public bool Update { get; set; }
}

/// <summary>
/// Static class containing the list of possible upload destinations.
/// </summary>
/// <remarks>
/// C# doesn't have string enums.  This is a close approximation for our purposes.
/// </remarks>
public static class UploadDestination
{
    public const string Development = "dev";
    public const string Production = "production";
}
