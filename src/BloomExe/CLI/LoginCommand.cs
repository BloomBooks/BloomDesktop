using System;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Properties;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using CommandLine;
using L10NSharp;

namespace Bloom.CLI
{
    /// <summary>
    /// Signs in to Bloom Library, so that the upload command can use the login.
    /// usage:
    ///		login -d dev|production
    /// </summary>
    class LoginCommand
    {
        // Long enough for someone who has to create an account and confirm its email address.
        private static readonly TimeSpan kTimeToSignIn = TimeSpan.FromMinutes(10);

        // How long to keep the server running after the login arrives. Closing the server cuts off a
        // reply that is still on its way, and the site then says that it could not tell Bloom about the
        // login. Nothing tells us when the browser has the reply.
        private static readonly TimeSpan kTimeForReplyToArrive = TimeSpan.FromSeconds(1);

        /// <summary>
        /// Open the site's sign-in page, wait for the user to sign in there, and save the login in
        /// the user's settings, where the upload command reads it.
        /// </summary>
        /// <returns>the exit code: 0 if the user signed in</returns>
        public static async Task<int> Handle(LoginParameters options)
        {
            UploadCommand.UseUtf8ConsoleOutput();

            var destination = options.Dest.ToLowerInvariant();
            if (
                destination != UploadDestination.Development
                && destination != UploadDestination.Production
            )
            {
                Console.WriteLine(
                    $"Error: The site to sign in to (-d) must be one of {UploadDestination.Development} or {UploadDestination.Production}"
                );
                return 1;
            }
            BookUpload.Destination = destination; // must be set before the BloomLibraryBookApiClient constructor

            Program.SetUpErrorHandling();
            try
            {
                using (var applicationContainer = new ApplicationContainer())
                {
                    LocalizationManager.SetUILanguage(Settings.Default.UserInterfaceLanguage);
                    var client = new BloomLibraryBookApiClient();
                    var signedIn = await WaitForLogin(
                        applicationContainer.BloomServer,
                        client,
                        AskUserToSignIn,
                        kTimeToSignIn
                    );
                    if (!signedIn)
                    {
                        Console.WriteLine(
                            $"Error: Nobody signed in within {kTimeToSignIn.TotalMinutes} minutes. To try again, run: {BloomLibraryAuthentication.GetLoginCommand(destination)}"
                        );
                        return 1;
                    }
                    await Task.Delay(kTimeForReplyToArrive);
                    var site =
                        destination == UploadDestination.Development
                            ? "dev.bloomlibrary.org"
                            : "bloomlibrary.org";
                    Console.WriteLine($"Signed in to {site} as {client.Account}.");
                    return 0;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine(ex);
                return 1;
            }
        }

        /// <summary>
        /// Open the sign-in page in the browser, and print its address in case that does not work.
        /// </summary>
        private static void AskUserToSignIn()
        {
            // The extra newline separates this from the command prompt; see UploadCommand.
            Console.WriteLine(
                $"\nPlease sign in with your browser: {BloomLibraryAuthentication.GetUrl()}"
            );
            // An automated run has nobody to sign in; it posts a login to external/login itself.
            if (!Program.RunningE2eTests)
                BloomLibraryAuthentication.LogIn();
        }

        /// <summary>
        /// Start the server, ask the user to sign in, and wait until the site has posted the login
        /// to it.
        /// </summary>
        /// <returns>false if that did not happen within the time allowed</returns>
        internal static async Task<bool> WaitForLogin(
            BloomServer server,
            BloomLibraryBookApiClient client,
            Action askUserToSignIn,
            TimeSpan timeAllowed
        )
        {
            var loginArrived = new TaskCompletionSource<bool>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            // ExternalApi, which normally registers this, needs an open collection.
            server.ApiHandler.RegisterEndpointHandler(
                "external/login",
                request =>
                {
                    ExternalApi.HandleLogin(request, client, avatarCache: null);
                    // The site first sends an OPTIONS request, which does not sign anyone in.
                    if (client.LoggedIn)
                        loginArrived.TrySetResult(true);
                },
                false
            );
            server.EnsureListening();
            askUserToSignIn();
            var first = await Task.WhenAny(loginArrived.Task, Task.Delay(timeAllowed));
            return first == loginArrived.Task;
        }
    }
}

// Used with https://github.com/gsscoder/commandline, which we get via nuget.

[Verb(
    "login",
    HelpText = "Sign in to bloomlibrary.org, so that \"bloom upload\" can upload books. This opens the sign-in page in your browser, waits until you have signed in, and saves the login for later uploads. If Bloom is running, quit it first.\r\nExample: bloom login -d production"
)]
public class LoginParameters
{
    [Option(
        'd',
        "destination",
        HelpText = "'dev' will sign in to dev.bloomlibrary.org. 'production' will sign in to bloomlibrary.org",
        Required = true
    )]
    public string Dest { get; set; }
}
