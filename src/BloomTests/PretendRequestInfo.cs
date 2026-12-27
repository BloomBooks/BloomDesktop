// Copyright (c) 2014 SIL International
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)

using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.IO;
using System.Text;
using Bloom;
using Bloom.Api;
using SIL.IO;

namespace BloomTests
{
    public class PretendRequestInfo : IRequestInfo
    {
        public HttpMethods HttpMethod { get; set; }

        private string _jsonForPost = string.Empty;
        public string ReplyContents;
        public string ReplyImagePath;

        //public HttpListenerContext Context; //todo: could we mock a context and then all but do away with this pretend class by subclassing the real one?
        public long StatusCode;
        public string StatusDescription;

        public PretendRequestInfo(
            string url,
            HttpMethods httpMethod = HttpMethods.Get,
            bool forPrinting = false,
            bool forSrcAttr = false,
            string referer = null,
            Dictionary<string, string> headers = null
        )
        {
            HttpMethod = httpMethod;
            Referer = referer;
            _headers = headers ?? new Dictionary<string, string>();
            if (forPrinting)
                url = url.Replace("/bloom/", "/bloom/OriginalImages/");

            // In the real request, RawUrl does not include this prefix
            RawUrl = url.Replace(BloomServer.ServerUrl, "");

            // Reducing the /// emulates a behavior of the real HttpListener
            var path = url.Replace(BloomServer.ServerUrl, "")
                .Replace("/bloom/OriginalImages///", "/bloom/OriginalImages/")
                .Replace("/bloom///", "/bloom/");

            // Decode EXACTLY ONCE, and drop the query string first, because that is what the real
            // RequestInfo.LocalPathWithoutQuery does. This used to decode twice -- once here via
            // UnescapeFileNameForHttp and again via UrlDecode -- which made the tests a poor model
            // of the server, so a file whose name genuinely contains "%41" resolved in production
            // but not here. (BL-16669)
            //
            // Production does decode a second time, in BloomServer.ProcessAnyFileContent, which is
            // why HandleDoubleEncodedUrls still passes. The difference is that production's second
            // decode is kept only when it finds the file, where this one was unconditional -- so
            // the old divergence showed up on any name that merely looked doubly encoded.
            var queryStart = path.IndexOf("?", StringComparison.Ordinal);
            var urlToDecode = queryStart == -1 ? path : path.Substring(0, queryStart);
            var pathWithoutLiteralPlusSigns = urlToDecode.Replace("+", "%2B");
            LocalPathWithoutQuery = System.Web.HttpUtility.UrlDecode(pathWithoutLiteralPlusSigns);

            var startOfQuery = RawUrl.IndexOf('?');
            _queryParameters =
                startOfQuery < 0
                    ? new NameValueCollection()
                    : System.Web.HttpUtility.ParseQueryString(RawUrl.Substring(startOfQuery + 1));
        }

        private readonly NameValueCollection _queryParameters;

        public string LocalPathWithoutQuery { get; set; }

        /// <summary>
        /// The url of the document that made the request, as the constructor was told it.
        /// </summary>
        public string Referer { get; }

        private readonly Dictionary<string, string> _headers;

        public string GetHeader(string name) =>
            _headers.TryGetValue(name, out var value) ? value : null;

        public string RequestContentType { get; set; }
        public string ResponseContentType { private get; set; }

        /// <summary>
        /// wrap so that it is easily consumed by our standard xml unit test stuff, which can't handled fragments
        /// </summary>
        public string ReplyContentsAsXml
        {
            get { return "<root>" + ReplyContents + "</root>"; }
        }

        // get is required to fulfil interface contract. Not currently used in tests.
        // set is required to satisfy (Team City version of) compiler for a valid auto-implemented property.
        public bool HaveFullyProcessedRequest { get; set; }

        public void WriteCompleteOutput(string s)
        {
            var buffer = Encoding.UTF8.GetBytes(s);
            ReplyContents = Encoding.UTF8.GetString(buffer);
            HaveFullyProcessedRequest = true;
        }

        public void ReplyWithFileContent(string path, string originalPath = null)
        {
            ReplyImagePath = path;
            WriteCompleteOutput(RobustFile.ReadAllText(path));
            HaveFullyProcessedRequest = true;
        }

        public void ReplyWithStreamContent(Stream input, string responseType)
        {
            throw new NotImplementedException();
        }

        public void ReplyWithStreamContent(Stream input, string responseType, int length)
        {
            throw new NotImplementedException();
        }

        public void ReplyWithImage(string path, string originalPath = null)
        {
            ReplyImagePath = path;
        }

        public void WriteError(int errorCode, string errorDescription)
        {
            StatusCode = errorCode;
            StatusDescription = errorDescription;
            // The real RequestInfo also sends the message as the response body.
            ReplyContents = errorDescription;
            HaveFullyProcessedRequest = true;
        }

        public void WriteError(int errorCode)
        {
            StatusCode = errorCode;
        }

        /// <summary>
        /// The query parameters of the url this was constructed with. This used to always be empty,
        /// which made any request the server routes on a query parameter (such as the assetv one it
        /// adds to every JS request) impossible to test.
        /// </summary>
        public NameValueCollection GetQueryParameters()
        {
            return _queryParameters;
        }

        public NameValueCollection GetPostDataWhenFormEncoded()
        {
            return new NameValueCollection();
        }

        public string GetPostJson()
        {
            return _jsonForPost;
        }

        /// <summary>
        /// Unit tests can use this to test Post by specifying what Json a Post should send to the server.
        /// </summary>
        /// <param name="value"></param>
        public void SetPostJson(string value)
        {
            _jsonForPost = value;
        }

        public string GetPostString(bool unescape = true)
        {
            return "";
        }

        public void ExternalLinkSucceeded()
        {
            WriteNoContent();
        }

        public void WriteNoContent()
        {
            StatusCode = 204;
            HaveFullyProcessedRequest = true;
        }

        public string DoNotCacheFolder { get; set; }

        public string RawUrl { get; private set; }

        public byte[] GetRawPostData()
        {
            return new byte[0];
        }

        public Stream GetRawPostStream()
        {
            return null;
        }

        public NameValueCollection GetPostDataWhenSimpleJsonEncoded()
        {
            throw new NotImplementedException();
        }

        public void WriteRedirect(string url, bool permanent)
        {
            throw new NotImplementedException();
        }
    }
}
