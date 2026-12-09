// Copyright (c) 2014 SIL International
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)

using System.IO;

namespace Bloom.Api
{
    public enum HttpMethods
    {
        Get,
        Put,
        Post,
        Delete,
        Options,
    };

    public interface IRequestInfo
    {
        string LocalPathWithoutQuery { get; }
        string RequestContentType { get; }
        string ResponseContentType { set; }
        string RawUrl { get; }

        /// <summary>
        /// The request's Origin header, or null if the browser didn't send one. A browser sends
        /// it with every request that one site's page makes to another, so it tells us when a
        /// page that is not Bloom's own is calling us.
        /// </summary>
        string Origin { get; }

        /// <summary>
        /// The request's Sec-Fetch-Site header, or null if the client didn't send one. Chromium
        /// sends "cross-site" even on requests that carry no Origin, such as a script tag on
        /// another site's page.
        /// </summary>
        string FetchSite { get; }
        bool HaveFullyProcessedRequest { get; }
        void WriteCompleteOutput(string s);
        void ReplyWithFileContent(string path, string originalPath = null);
        void ReplyWithStreamContent(Stream input, string responseType);
        void ReplyWithStreamContent(Stream input, string responseType, int length);
        void ReplyWithImage(string path, string originalPath = null);
        void WriteError(int errorCode);
        void WriteError(int errorCode, string errorDescription);
        System.Collections.Specialized.NameValueCollection GetQueryParameters();
        System.Collections.Specialized.NameValueCollection GetPostDataWhenFormEncoded();
        System.Collections.Specialized.NameValueCollection GetPostDataWhenSimpleJsonEncoded();
        string GetPostJson();
        string GetPostString(bool unescape = true);
        HttpMethods HttpMethod { get; }
        void ExternalLinkSucceeded();
        void WriteNoContent();
        string DoNotCacheFolder { set; }
        byte[] GetRawPostData();
        Stream GetRawPostStream();
        void WriteRedirect(string url, bool permanent);
    }
}
