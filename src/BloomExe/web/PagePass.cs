using System;
using System.Linq;
using System.Security.Cryptography;
using Microsoft.Web.WebView2.Core;

namespace Bloom.Api
{
    /// <summary>
    /// Tells the pages that Bloom shows from other programs on this computer, which can also send requests to Bloom's
    /// server. Bloom gives its browsers a cookie that no other program gets. An endpoint that is only for Bloom's pages
    /// asks for it (see BaseEndpointRegistration.OnlyForBloomsPages), such as one that gives the person's keys. The commands
    /// that an AI runs are such programs, also when they are in a sandbox.
    /// </summary>
    internal static class PagePass
    {
        // Several Blooms can run at once, and a cookie does not belong to one port.
        private static readonly string kName = "bloomPage" + Environment.ProcessId;

        private static readonly string kValue = Convert.ToHexString(
            RandomNumberGenerator.GetBytes(32)
        );

        /// <summary>For tests, whose requests come from no page: false to let in a request without the cookie.</summary>
        internal static bool IsNeeded { get; set; } = true;

        /// <summary>Let the pages of a browser prove that they are Bloom's.</summary>
        public static void GiveTo(CoreWebView2 browser)
        {
            // The host of BloomServer.ServerUrl, and of the server that developers use.
            var cookie = browser.CookieManager.CreateCookie(kName, kValue, "localhost", "/");
            cookie.IsHttpOnly = true;
            cookie.SameSite = CoreWebView2CookieSameSiteKind.Strict;
            browser.CookieManager.AddOrUpdateCookie(cookie);
        }

        /// <summary>
        /// Whether a request comes from a page that Bloom shows, and not from another program, nor from another web page in
        /// that browser.
        /// </summary>
        public static bool IsFromBloomsPage(IRequestInfo request) =>
            IsFromLocalPage(request.GetHeader("Origin"), request.GetHeader("Sec-Fetch-Site"))
            && (
                !IsNeeded
                || (request.GetHeader("Cookie") ?? "")
                    .Split(';')
                    .Any(cookie => cookie.Trim() == $"{kName}={kValue}")
            );

        /// <summary>
        /// Whether a request with these Origin and Sec-Fetch-Site headers can have come from one of Bloom's own
        /// pages. A browser sends no Origin with a GET from a page of the same origin, which is how Bloom's
        /// pages call this server. In development they may come from the Vite dev server instead, on another
        /// port of localhost. Every other web page sends its own origin, which is refused, as is the "null"
        /// origin of a sandboxed frame or a local file. However, a page can also load a URL with a plain script
        /// tag, which sends no Origin; for that, Chromium sends Sec-Fetch-Site "cross-site", which is refused
        /// too. (A page served from localhost on another port is "same-site", like the Vite dev server.)
        /// </summary>
        private static bool IsFromLocalPage(string origin, string fetchSite)
        {
            if (fetchSite == "cross-site")
                return false;
            if (string.IsNullOrEmpty(origin))
                return true;
            if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri))
                return false;
            return uri.Scheme == Uri.UriSchemeHttp
                && (uri.Host == "localhost" || uri.Host == "127.0.0.1");
        }

        /// <summary>For tests: the header that a page sends.</summary>
        internal static string Header => $"{kName}={kValue}";
    }
}
