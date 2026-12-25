using System;
using System.Linq;
using System.Security.Cryptography;
using Bloom.web.controllers;
using Microsoft.Web.WebView2.Core;

namespace Bloom.Api
{
    /// <summary>
    /// Tells the pages that Bloom shows from other programs on this computer, which can also send requests to Bloom's
    /// server. Bloom gives its browsers a cookie that no other program gets. An endpoint that is only for Bloom's pages
    /// asks for it (see BaseEndpointRegistration.OnlyForBloomsPages), such as one that gives the person's keys, or lets the
    /// person allow what an AI wants to do. The commands that an AI runs are such programs, also when they are in a sandbox.
    /// </summary>
    internal static class PagePass
    {
        // Several Blooms can run at once, and a cookie does not belong to one port.
        private static readonly string kName = "bloomPage" + Environment.ProcessId;

        /// <summary>Null as long as Bloom has no browser. Then there is no page to tell from another program.</summary>
        internal static string Value { get; set; }

        /// <summary>Let the pages of a browser prove that they are Bloom's.</summary>
        public static void GiveTo(CoreWebView2 browser)
        {
            Value ??= Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            // The host of BloomServer.ServerUrl, and of the server that developers use.
            var cookie = browser.CookieManager.CreateCookie(kName, Value, "localhost", "/");
            cookie.IsHttpOnly = true;
            cookie.SameSite = CoreWebView2CookieSameSiteKind.Strict;
            browser.CookieManager.AddOrUpdateCookie(cookie);
        }

        /// <summary>
        /// Whether a request comes from a page that Bloom shows, and not from another program, nor from another web page in
        /// that browser.
        /// </summary>
        public static bool IsFromBloomsPage(IRequestInfo request) =>
            GatewayApi.IsFromBloomsOwnPage(
                request.GetHeader("Origin"),
                request.GetHeader("Sec-Fetch-Site")
            )
            && (
                Value == null
                || (request.GetHeader("Cookie") ?? "")
                    .Split(';')
                    .Any(cookie => cookie.Trim() == $"{kName}={Value}")
            );

        /// <summary>For tests: the header that a page sends.</summary>
        internal static string Header => $"{kName}={Value}";
    }
}
