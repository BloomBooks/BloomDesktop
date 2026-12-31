using Bloom.Api;
using Bloom.ToPalaso;
using Bloom.web;

namespace Bloom.WebLibraryIntegration
{
    public class BloomLibraryAuthentication
    {
        /// <summary>
        /// Open the site's sign-in page in the browser. When the user has signed in, the page posts
        /// the login to this Bloom's external/login.
        /// </summary>
        public static void LogIn()
        {
            ProcessExtra.SafeStartInFront(GetUrl());
        }

        public static void Logout()
        {
            ProcessExtra.SafeStartInFront(GetUrl() + "&mode=logout");
        }

        /// <summary>
        /// The command that signs in from the command line (LoginCommand), for messages that ask the
        /// user to run it.
        /// </summary>
        public static string GetLoginCommand(string destination)
        {
            return $"Bloom.exe login -d {destination}";
        }

        /// <summary>
        /// The address of the site's sign-in page, which includes the port that this Bloom is
        /// listening on.
        /// </summary>
        internal static string GetUrl()
        {
            var host = UrlLookup.LookupUrl(UrlType.LibrarySite, null, BookUpload.UseSandbox);

            // Uncomment for local or alpha testing
            //host = "http://localhost:5174";
            //host = BookUpload.UseSandbox ? "https://dev-alpha.bloomlibrary.org" : "https://alpha.bloomlibrary.org";

            return $"{host}/login-for-editor?port={BloomServer.portForHttp}";
        }
    }
}
