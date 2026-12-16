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
        /// The url of the document that asked for this, or null if the browser didn't say.
        /// Diagnostics only - it tells us which of our pages issued a request we can't satisfy.
        /// See BL-16666.
        /// </summary>
        string Referer { get; }

        /// <summary>
        /// The value of the named request header, or null if the request did not carry it.
        /// </summary>
        string GetHeader(string name);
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
