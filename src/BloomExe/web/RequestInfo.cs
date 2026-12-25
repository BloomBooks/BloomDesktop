// Copyright (c) 2014 SIL International
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)

using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Web;
using Bloom.Book;
using Bloom.Utils;
using Bloom.web;
using Bloom.web.controllers;
using SIL.Code;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.Api
{
    /// <summary>
    /// this makes it easier to test without actually going through the http listener
    /// </summary>
    public class RequestInfo : IRequestInfo
    {
        private readonly IHttpListenerContext _actualContext;
        private NameValueCollection _queryStringList;
        private NameValueCollection _postData;

        public string LocalPathWithoutQuery
        {
            get
            {
                var queryStart = RawUrl.IndexOf("?", StringComparison.Ordinal);
                var urlToDecode = queryStart == -1 ? RawUrl : RawUrl.Substring(0, queryStart);
                // this (done in fix for BL-3750) by itself caused us to lose + signs, which according to http://stackoverflow.com/a/1006074/723299 are *not* to be
                // replaced by space if they are in the "path component" of the url (hence the approach comment out below). In the "query" component,
                // plus signs do have a special meaning. So if this is correct, UrlDecode appears to be WRONG in its
                // handling of + signs. They should be treated literally, not turned into spaces.
                //no:	return HttpUtility.UrlDecode(urlToDecode);

                // So let's workaround that problem with UrlDecode and still do decoding on the path component:
                var pathWithoutLiteralPlusSigns = urlToDecode.Replace("+", "%2B");
                return HttpUtility.UrlDecode(pathWithoutLiteralPlusSigns);

                // This uses the wrong encoding to decode the LocalPath. (BL-3750)
                // See unit test LocalPathWithoutQuery_SpecialCharactersDecodedCorrectly for example.
                //var uri = _actualContext.Request.Url;
                //return uri.LocalPath + HttpUtility.UrlDecode(uri.Fragment);
            }
        }

        // Gets the Content Type of the REQUEST (as opposed to the response). No point having a setter for the request.
        public string RequestContentType
        {
            get => _actualContext.Request.ContentType;
        }

        // Sets the Content Type of the RESPONSE
        public string ResponseContentType
        {
            set { _actualContext.Response.ContentType = value; }
        }

        public string HttpMethod
        {
            get { return _actualContext.Request.HttpMethod; }
        }

        public RequestInfo(IHttpListenerContext context)
        {
            _actualContext = context;
        }

        //used when an anchor has given us info, but we don't actually want the browser to navigate
        public void ExternalLinkSucceeded()
        {
            // 204 No Content tells a browser following an anchor to stay where it is. We must
            // actually send it: a reply that is never sent leaves the connection open, and after
            // a handful of those the browser runs out of connections and other API calls stall.
            WriteNoContent();
        }

        public void WriteNoContent()
        {
            try
            {
                _actualContext.Response.StatusCode = 204; // No Content
                _actualContext.Response.ContentLength64 = 0;
                _actualContext.Response.Close();
            }
            catch (HttpListenerException e)
            {
                ReportHttpListenerProblem(e);
            }
            HaveFullyProcessedRequest = true;
        }

        public string DoNotCacheFolder { get; set; }

        public void WriteCompleteOutput(string s)
        {
            WriteOutput(Encoding.UTF8.GetBytes(s), _actualContext.Response);
        }

        /// <summary>
        /// Adds the permissive CORS headers Bloom's local server uses so cross-origin callers
        /// can read our responses. This is particularly useful in allowing the bloom-player used
        /// in the BloomPUB preview (and local browsers running bloom-player, and bloomlibrary.org)
        /// to access the current book; Allow-Methods:* also satisfies the CORS preflight for the
        /// DELETE the AI image editor's persistence layer uses when clearing session data.
        /// Applied uniformly to every response path (success, stream, error, redirect).
        /// </summary>
        private static void AppendCorsHeaders(HttpListenerResponse response)
        {
            response.AppendHeader("Access-Control-Allow-Origin", "*");
            response.AppendHeader("Access-Control-Allow-Headers", "*");
            response.AppendHeader("Access-Control-Allow-Methods", "*");
        }

        private void WriteOutput(byte[] buffer, HttpListenerResponse response)
        {
            response.ContentLength64 += buffer.Length;
            AppendCorsHeaders(response);
            Stream output = response.OutputStream;
            try
            {
                output.Write(buffer, 0, buffer.Length);
                output.Close();
            }
            catch (HttpListenerException e)
            {
                ReportHttpListenerProblem(e);
            }
            HaveFullyProcessedRequest = true;
        }

        private static void ReportHttpListenerProblem(HttpListenerException e)
        {
            // We may well be unable to write if, while we were gathering the data, the user switched
            // pages or something similar so that the page that requested the data is gone. This seems
            // to produce this particular exception type.
            Logger.WriteEvent(
                "Could not write requested data to JavaScript: " + e.Message + e.StackTrace
            );
            Debug.WriteLine(e.Message);
        }

        public bool HaveFullyProcessedRequest { get; private set; }

        // We intentionally do not use RobustFile.OpenRead() in this endpoint.
        // We need a read stream that permits concurrent overwrite/delete of the same file
        // while it is being served (notably for thumbnails and media), so we require
        // FileShare.ReadWrite | FileShare.Delete.
        // robustfile-hook: allow FileStream
        internal static FileStream OpenSharedReadStreamWithRetry(string path)
        {
            return RetryUtility.Retry(() =>
                new FileStream(
                    path,
                    FileMode.Open,
                    FileAccess.Read,
                    FileShare.ReadWrite | FileShare.Delete
                )
            );
        }

        public void ReplyWithFileContent(string path, string originalPath = null)
        {
            //Deal with BL-3153, where the file was still open in another thread
            FileStream fs;
            // No page needs the file with the person's keys, and other programs can ask for any file by its path.
            if (ServiceKeyStore.IsItsFile(path))
            {
                WriteError(403, "Bloom does not give this file away");
                return;
            }
            if (!RobustFile.Exists(path))
            {
                // Earlier there was concern that we were coming here to look for .wav file existence, but that task
                // is now handled in the "/bloom/api/audio" endpoint. So if we get here, we're looking for a different file.
                // Besides, if we don't set HaveFullyProcessedRequest to true (w/WriteError), we'll have other problems.
                Logger.WriteError("Server could not find" + path, new FileNotFoundException());
                WriteError(404, "Server could not find " + path);
                return;
            }

            try
            {
                fs = OpenSharedReadStreamWithRetry(path);
            }
            catch (Exception error)
            {
                // Something odd happened while trying to read the file. Maybe the file is locked by another process?
                // Let's not throw an error, but we'll record it in the log.
                // BL-12237 actually had a FileNotFoundException here, in a Team Collection setting, which should
                // have been caught by the RobustFile.Exists() above. So we'll just log it and continue.
                // The important thing for avoiding a big ugly EndpointHandler error (in the case of BL-12237) is to
                // set HaveFullyProcessedRequest to true, which WriteError() does.
                Logger.WriteError("Server could not read " + path, error);
                WriteError(500, "Server could not read " + path + ": " + error.Message);
                return;
            }

            try
            {
                // WebView2 can seek in an audio or video file only when the server serves byte ranges of it: given a
                // whole file without "Accept-Ranges", setting the element's currentTime sends it back to 0.
                // https://stackoverflow.com/questions/36783521/why-does-setting-currenttime-of-html5-video-element-reset-time-in-chrome
                // Only media files say that they serve ranges: WebView2's PDF viewer, told so, would fetch a big PDF in
                // many small pieces. A Range header that asks for something other than one part of the file gets the
                // whole file, as HTTP allows.
                var isHead = _actualContext.Request.HttpMethod == "HEAD";
                var fileLength = fs.Length;
                var replyLength = fileLength;
                if (IsMediaFile(path))
                    _actualContext.Response.AppendHeader("Accept-Ranges", "bytes");
                if (
                    !isHead
                    && TryParseByteRange(
                        _actualContext.Request.Range,
                        fileLength,
                        out var start,
                        out var end
                    )
                )
                {
                    _actualContext.Response.StatusCode = 206; // Partial Content
                    _actualContext.Response.AppendHeader(
                        "Content-Range",
                        $"bytes {start}-{end}/{fileLength}"
                    );
                    replyLength = end - start + 1;
                    fs.Seek(start, SeekOrigin.Begin);
                }
                _actualContext.Response.ContentLength64 = replyLength;
                _actualContext.Response.AppendHeader("PathOnDisk", HttpUtility.UrlEncode(path));
                AppendCorsHeaders(_actualContext.Response);

                // 60000s is about a week...if someone spends longer editing one book, well, files will get loaded one more time...
                // When we want the browser NOT to cache, we still need to specify the "no-store" value. Otherwise, the browser may
                // impose a default that is LONGER than we want (since this is mainly to avoid stale assets during development,
                // though we also avoid caching book folder stuff in case the user is doing something like directly editing
                // images).
                // For years of GeckoFx, we were not setting the Cache-Control header at all if ShouldCache() returned true.
                // It seems we were expecting that to mean the browser wouldn't cache. Now we're not sure if we truly weren't
                // caching (due to some setting or specific behavior of Geckofx) or if we were getting lucky with the browser default.
                // When we moved to Webview2, in an attempt to solve some caching issues (too much caching),
                // we started setting the Cache-Control max-age to 10 seconds.
                // However, it was shown with several bugs (such as BL-12437, BL-12440) that this was too long for some cases.
                // We're going back to the idea that ShouldCache() == false means we don't want the browser to cache at all.
                // But now we're making it explicit by setting the Cache-Control header to "no-store".
                // A possible enhancement would be to change ShouldCache to return an enum (and change its name)
                // such that we cache for the session, a short time (1 second?), or not at all. But for now, binary is ok.
                // (At one point, we thought we wanted a short cache time for avatar images for Team Collections, but
                // those don't even go through the Bloom server.)
                string cacheControl = ShouldCache(path, originalPath)
                    ? "max-age=600000"
                    : "no-store";
                _actualContext.Response.AppendHeader("Cache-Control", cacheControl);

                // A HEAD request (rather than a GET or POST request) is a request for just headers, and nothing can be written
                // to the OutputStream. It is normally used to check if the contents of the file have changed without taking the
                // time and bandwidth needed to download the full contents of the file. The 2 pieces of information being returned
                // are the Content-Length and Last-Modified headers. The requestor can use this information to determine if the
                // contents of the file have changed, and if they have changed the requestor can then decide if the file needs to
                // be reloaded. It is useful when debugging with tools which automatically reload the page when something changes.
                if (isHead)
                {
                    var lastModified = RobustFile.GetLastWriteTimeUtc(path).ToString("R");

                    // Originally we were returning the Last-Modified header with every response, but we discovered that this was
                    // causing Geckofx to cache the contents of the files. This made debugging difficult because, even if the file
                    // changed, Geckofx would use the cached file rather than requesting the updated file from the localhost.
                    _actualContext.Response.AppendHeader("Last-Modified", lastModified);
                }
                else if (replyLength < 2 * 1024 * 1024)
                {
                    // This buffer size was picked to be big enough for any of the standard files we load in every page.
                    // Profiling indicates it is MUCH faster to use Response.Close() rather than writing to the output stream,
                    // though the gain may be illusory since the final 'false' argument allows our code to proceed without waiting
                    // for the complete data transfer. At a minimum, it makes this thread available to work on another
                    // request sooner.
                    var buffer = new byte[replyLength];
                    fs.Read(buffer, 0, (int)replyLength);
                    // The client may not read the whole stream (e.g. paused video). I don't know whether that could lead
                    // to a delay in Close() returning; probably not. But just to be safe, make sure we aren't holding
                    // on to the file.
                    fs.Dispose();
                    fs = null;
                    _actualContext.Response.Close(buffer, false);
                }
                else
                {
                    // For really big (typically image) files, use the old buffered approach.
                    // Here we have to be careful. The client may not read the whole file content (e.g.,
                    // it may be a long video, and the user may pause it). We don't want to keep the file
                    // locked, even for read, because the user may decide to delete it.
                    try
                    {
                        var buffer = new byte[1024 * 512]; //512KB
                        int read;
                        long promised = replyLength;
                        long written = 0;
                        // Never read past the length we promised: if the file grew while we were sending it,
                        // writing more than ContentLength64 bytes would throw.
                        int NextPieceLength() => (int)Math.Min(buffer.Length, promised - written);
                        while ((read = fs.Read(buffer, 0, NextPieceLength())) > 0)
                        {
                            long pos = fs.Position;
                            fs.Dispose();
                            fs = null; // prevent double dispose
                            _actualContext.Response.OutputStream.Write(buffer, 0, read);
                            written += read;
                            try
                            {
                                fs = OpenSharedReadStreamWithRetry(path);
                            }
                            catch (Exception e)
                                when (e is IOException || e is UnauthorizedAccessException)
                            {
                                // and we've made it possible to delete (or move) the file, or even its folder,
                                // in the middle of our read, so it may be gone. If so, stop here; the check
                                // below deals with the reply being shorter than we promised.
                                // (A deleted file that some other process still has open is "delete pending",
                                // and opening it gives UnauthorizedAccessException rather than FileNotFound.)
                                // IOException also covers a file some other process has kept locked for longer
                                // than OpenSharedReadStreamWithRetry keeps trying.
                                break;
                            }

                            fs.Seek(pos, SeekOrigin.Begin);
                        }

                        if (written < promised)
                        {
                            // The file was deleted, shrank or stayed locked while we were sending it (e.g. the
                            // image cache was cleared because the user selected another book). We already promised
                            // ContentLength64 bytes, and Close() throws "Cannot close stream until all bytes
                            // are written" if we send fewer, so drop the connection instead.
                            Logger.WriteEvent(
                                $"Aborted reply for {path}: sent {written} of {promised} bytes before the file went away or could no longer be read."
                            );
                            _actualContext.Response.Abort();
                        }
                        else
                            _actualContext.Response.OutputStream.Close();
                    }
                    catch (HttpListenerException e)
                    {
                        // If the page is gone and no longer able to accept the data, just log it.
                        ReportHttpListenerProblem(e);
                    }
                }
            }
            finally
            {
                if (fs != null)
                    fs.Dispose();
            }

            HaveFullyProcessedRequest = true;
        }

        private static readonly HashSet<string> s_mediaExtensions = new HashSet<string>(
            StringComparer.OrdinalIgnoreCase
        )
        {
            ".mp3",
            ".wav",
            ".m4a",
            ".ogg",
            ".mp4",
            ".webm",
        };

        private static bool IsMediaFile(string path) =>
            s_mediaExtensions.Contains(Path.GetExtension(path));

        /// <summary>
        /// Read an HTTP Range header that asks for one part of a file of the given length ("bytes=100-199",
        /// "bytes=100-" or the last 100 bytes as "bytes=-100") and give the first and last byte that it asks for,
        /// cut off at the end of the file. False for no header, for more than one range, for a range that no
        /// byte of the file is in, and for anything that is not a byte range.
        /// </summary>
        public static bool TryParseByteRange(
            string header,
            long fileLength,
            out long start,
            out long end
        )
        {
            start = 0;
            end = fileLength - 1;
            if (
                fileLength <= 0
                || !RangeHeaderValue.TryParse(header?.Trim(), out var range)
                || !string.Equals(range.Unit, "bytes", StringComparison.OrdinalIgnoreCase)
                || range.Ranges.Count != 1
            )
                return false;
            var only = range.Ranges.First();
            if (only.From == null)
            {
                // The last N bytes.
                if (only.To <= 0)
                    return false;
                start = Math.Max(0, fileLength - only.To.Value);
                return true;
            }
            start = only.From.Value;
            if (start >= fileLength)
                return false;
            if (only.To != null)
                end = Math.Min(only.To.Value, end);
            return true;
        }

        public void ReplyWithStreamContent(Stream input, string responseType)
        {
            // Use the overload with the default buffer size of 2MB,
            // hopefully plenty big enough for any resource we want to return this way...
            // if possible, use the other overload with a length, which is much more
            // efficient for small items.
            ReplyWithStreamContent(input, responseType, 2 * 1024 * 1024);
        }

        public void ReplyWithStreamContent(Stream input, string responseType, int length)
        {
            ResponseContentType = responseType;
            var buffer = new byte[length];
            var actualLength = input.Read(buffer, 0, buffer.Length);

            _actualContext.Response.ContentLength64 = actualLength;
            AppendCorsHeaders(_actualContext.Response);

            // A HEAD request (rather than a GET or POST request) is a request for just headers, and nothing can be written
            // to the OutputStream. It is normally used to check if the contents of the file have changed without taking the
            // time and bandwidth needed to download the full contents of the file. The 2 pieces of information being returned
            // are the Content-Length and Last-Modified headers. The requestor can use this information to determine if the
            // contents of the file have changed, and if they have changed the requestor can then decide if the file needs to
            // be reloaded. It is useful when debugging with tools which automatically reload the page when something changes.
            if (_actualContext.Request.HttpMethod == "HEAD")
            {
                var lastModified = DateTime.Now.ToString("R");

                // Originally we were returning the Last-Modified header with every response, but we discovered that this was
                // causing Geckofx to cache the contents of the files. This made debugging difficult because, even if the file
                // changed, Geckofx would use the cached file rather than requesting the updated file from the localhost.
                _actualContext.Response.AppendHeader("Last-Modified", lastModified);
            }
            else
            {
                _actualContext.Response.Close(buffer, false);
            }

            HaveFullyProcessedRequest = true;
        }

        readonly HashSet<string> _cacheableExtensions = new HashSet<string>(
            new[] { ".js", ".css", ".jpg", ".jpeg", ".svg", ".png", ".woff2" }
        );

        private bool ShouldCache(string path, string originalPath)
        {
            bool bypassCache = false;
#if DEBUG
            // Developers never want caching...interferes with trying new versions of stuff.
            // So, obviously, you want to comment this line out to test caching.
            bypassCache = true;
#endif
            if (bypassCache)
                return false;

            if (path.EndsWith(ProblemReportApi.ScreenshotName, StringComparison.Ordinal))
                return false; // Otherwise we can get stale screenshot images from our ProblemReportApi
            if (string.IsNullOrEmpty(DoNotCacheFolder))
                return false; // if for some reason this hasn't been set, play safe and don't cache.
            // if we're using a lower resolution version of an image (with a generated filename),
            // we want ShouldCache to do its tests on the original filename.
            var folderToCheck = (originalPath ?? path).Replace('\\', '/');
            if (folderToCheck.StartsWith(DoNotCacheFolder, StringComparison.Ordinal))
                return false; // in the folder we never cache, typically the editable project folder.)
            if (Bloom.Publish.PublishStaging.IsInStagingFolder(folderToCheck))
                return false; // Don't cache BloomPUB or ePUB previews. See https://silbloom.myjetbrains.com/youtrack/issue/BL-6253.
            if (BookStorage.CssFilesThatAreDynamicallyUpdated.Contains(Path.GetFileName(path)))
                return false;

            // The preview iframe uses urls like /book-preview/index.htm, which means urls
            // inside it like "src='image.jpg'" translate to something like
            // /book-preview/image.jpg, which is not book-specific.
            // If we allow these to be cached, we could use an image
            // from one book when displaying another book. And pathologically, it might not
            // actually be the same image! See BL-11239.
            // Now, the path passed to this method is of course resolved to a specific file
            // in a specific book folder. But if the browser is allowed to cache the result of asking
            // for /book-preview/Image1.jpg, it will not know that /book-preview/Image1.jpg
            // could mean something quite different in a different book.
            if (RawUrl.StartsWith("/book-preview/", StringComparison.Ordinal))
                return false;

            if (RawUrl.EndsWith("no-cache=true", StringComparison.Ordinal))
                return false;

            if (Path.GetExtension(path).Equals(".js", StringComparison.OrdinalIgnoreCase))
            {
                // Allow caching only when the URL is versioned (assetv=...),
                // so caches are reused for this Bloom version but invalidated on upgrade.
                return RawUrl.Contains("assetv=", StringComparison.OrdinalIgnoreCase);
            }

            return _cacheableExtensions.Contains(Path.GetExtension(path));
        }

        public void ReplyWithImage(string path, string originalPath = null)
        {
            if (path != null)
            {
                var pos = path.LastIndexOf('.');
                if (pos > 0)
                    _actualContext.Response.ContentType = BloomServer.GetContentType(
                        path.Substring(pos)
                    );
            }
            ReplyWithFileContent(path, originalPath);
        }

        public void WriteError(int errorCode, string errorDescription)
        {
            _actualContext.Response.StatusCode = errorCode;
            // This is an area where HTTP is stuck in pre-Unicode ASCII days.
            _actualContext.Response.StatusDescription = SanitizeForAscii(errorDescription);
            // The firefox javascript engine apparently considers empty json data to be xml
            // and tries to parse it as such if we don't specify that it is actually json.
            // This happens before we even see the data in the axios.get().then().catch() code!
            // See https://issues.bloomlibrary.org/youtrack/issue/BL-7900.
            if (
                LocalPathWithoutQuery.ToLowerInvariant().EndsWith(".json", StringComparison.Ordinal)
            )
                _actualContext.Response.ContentType = "application/json";
            // Consistent with WriteCompleteOutput and ReplyWithFileContent: error responses
            // also need CORS headers so cross-origin callers can read the status code.
            AppendCorsHeaders(_actualContext.Response);
            // Also send the message as the response body. The status description above is
            // sanitized to ASCII (mangling localized text) and many HTTP clients don't expose
            // it at all; the body is what client code (e.g. axios error.response.data) actually
            // reads, and it can carry the full UTF-8 message.
            // A HEAD response must not have a body (see WriteOutput and ReplyWithFileContent);
            // http.sys throws ProtocolViolationException if we try, which would leave the
            // client hanging without a response.
            if (_actualContext.Request.HttpMethod == "HEAD")
                _actualContext.Response.Close();
            else
                _actualContext.Response.Close(Encoding.UTF8.GetBytes(errorDescription), false);
            HaveFullyProcessedRequest = true;
        }

        private string SanitizeForAscii(string errorDescription)
        {
            // Tab ("\t") is okay, but no other ASCII control characters.  Non-ASCII Unicode characters will be trashed
            // anyway (by discarding the high byte I think) if they don't cause problems, so trash them deterministically.
            // If the description is non-Roman, it will turn into all question marks, but that's life.
            var bldr = new StringBuilder();
            foreach (var ch in errorDescription.ToCharArray())
            {
                if ((ushort)ch < 32 && ch != '\t' || (ushort)ch >= 127)
                    bldr.Append("?");
                else
                    bldr.Append(ch);
            }
            return bldr.ToString();
        }

        public void WriteError(int errorCode)
        {
            WriteError(errorCode, "File not found");
        }

        /// <summary>
        /// Processes the QueryString, decoding the values if needed
        /// </summary>
        /// <returns></returns>
        public NameValueCollection GetQueryParameters()
        {
            if (_queryStringList == null)
            {
                _queryStringList = HttpUtility.ParseQueryString(
                    this._actualContext.Request.Url.Query
                );
            }

            return _queryStringList;
        }

        public string GetPostJson()
        {
            Debug.Assert(
                _actualContext.Request.ContentType != null,
                "The backend expected this post to have content-type of application/json but it ContentType is null. One cause of this is that the parameter given to axios.post() is undefined."
            );
            Debug.Assert(
                _actualContext.Request.ContentType.ToLowerInvariant().Contains("application/json"),
                "The backend expected this post to have content-type application/json. With Axios.Post, this happens if you just give an object as the data. Or you can add the parameter {header: {'Content-Type': 'application/json'}} to the post call."
            );
            return GetPostStringInner(unescape: false); // RFC 8259 says that we should preserve the exact JSON payload (no URI-style decoding)
        }

        public string GetPostString(bool unescape = true)
        {
            var contentType = _actualContext.Request.ContentType;
            Debug.Assert(
                contentType != null,
                "The backend expected this post to have content-type text/plain but its ContentType is null."
            );
            Debug.Assert(
                contentType != null && contentType.ToLowerInvariant().Contains("text/plain"),
                "The backend expected this post to have content-type text/plain."
            );
            return GetPostStringInner(unescape);
        }

        private string GetPostStringInner(bool unescape = true)
        {
            var request = _actualContext.Request;
            if (!request.HasEntityBody)
                return string.Empty;

            var stringContent = GetStringContent();
            if (unescape)
                return UnescapeString(stringContent);
            return stringContent;
        }

        // you can only read from the stream once. But this makes for a fragile API for this class, where
        // asking the same thing twice, you'll get null the second time. So we store the contents.
        private string _stringContent;

        private string GetStringContent()
        {
            var request = _actualContext.Request;
            if (_stringContent == null)
            {
                using (var body = request.InputStream)
                {
                    // request.ContentEncoding is set to Encoding.Default (the system's default encoding) if it's not explicity set.
                    // We almost certainly want UTF-8 instead of the system's default encoding for transport between javascript and C#.
                    // (Of course, the system's default encoding could be be UTF-8, but that's unlikely even for Windows 10 in 2022.)
                    // See https://issues.bloomlibrary.org/youtrack/issue/BL-11053.
                    using (StreamReader reader = new StreamReader(body, Encoding.UTF8))
                    {
                        _stringContent = reader.ReadToEnd();
                    }
                }
            }
            return _stringContent;
        }

        public byte[] GetRawPostData()
        {
            var request = _actualContext.Request;

            if (!request.HasEntityBody)
                return null;

            using (var input = request.InputStream)
            {
                byte[] buffer = new byte[16 * 1024];
                using (MemoryStream ms = new MemoryStream())
                {
                    int read;
                    while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        ms.Write(buffer, 0, read);
                    }

                    return ms.ToArray();
                }
            }
        }

        /// <summary>
        /// Get the data from the request as a stream. Caller is responsible to dispose of it.
        /// </summary>
        /// <returns></returns>
        public Stream GetRawPostStream()
        {
            var request = _actualContext.Request;

            if (!request.HasEntityBody)
                return null;

            return request.InputStream;
        }

        public NameValueCollection GetPostDataWhenFormEncoded()
        {
            Debug.Assert(
                RequestContentType.StartsWith(
                    "application/x-www-form-urlencoded",
                    StringComparison.Ordinal
                )
            );
            if (_postData == null)
            {
                var request = _actualContext.Request;

                if (!request.HasEntityBody)
                    return null;

                _postData = new NameValueCollection();
                var pairs = GetStringContent().Split('&');
                foreach (var pair in pairs)
                {
                    var kvp = pair.Split('=');
                    if (kvp.Length == 1)
                        _postData.Add(UnescapeString(kvp[0]), String.Empty);
                    else
                        _postData.Add(UnescapeString(kvp[0]), UnescapeString(kvp[1]));
                }
            }
            return _postData;
        }

        // only handles simple key/value pairs, not nested objects or arrays
        public NameValueCollection GetPostDataWhenSimpleJsonEncoded()
        {
            Debug.Assert(
                RequestContentType.StartsWith("application/json", StringComparison.Ordinal)
            );
            if (_postData == null)
            {
                var request = _actualContext.Request;

                if (!request.HasEntityBody)
                    return null;

                _postData = new NameValueCollection();
                // get the content of the request and parse the json
                var json = GetPostJson();
                //parse the json using the newtonsoft json library
                var jsonParsed = Newtonsoft.Json.Linq.JObject.Parse(json);
                //iterate over the json object and add the key value pairs to the NameValueCollection
                foreach (var pair in jsonParsed)
                {
                    _postData.Add(pair.Key, pair.Value.ToString());
                }
            }
            return _postData;
        }

        private static string UnescapeString(string value)
        {
            return Uri.UnescapeDataString(value.Replace("+", " "));
        }

        public string RawUrl
        {
            get { return _actualContext.Request.RawUrl; }
        }

        public string Referer
        {
            get { return _actualContext.Request.Referer; }
        }

        public string GetHeader(string name) => _actualContext.Request.GetHeader(name);

        HttpMethods IRequestInfo.HttpMethod
        {
            get
            {
                HttpMethods v;
                HttpMethods.TryParse(this.HttpMethod, true, out v);
                return v;
            }
        }

        public void WriteRedirect(string url, bool permanent)
        {
            _actualContext.Response.StatusCode = permanent ? 301 : 302;
            // Encode only the path segment. If we encode the whole URL, query separators
            // like '?' and '&' become %3F/%26 and the redirected URL no longer has params.
            var queryIndex = url.IndexOf("?", StringComparison.Ordinal);
            var pathPart = queryIndex >= 0 ? url.Substring(0, queryIndex) : url;
            var queryPart = queryIndex >= 0 ? url.Substring(queryIndex) : string.Empty;

            // handle, e.g. http://localhost:8089/bloom/C:/foo/bar/ปก2.jpg
            // PossiblyEncoded because callers genuinely differ: BloomServer redirects using its
            // own RawUrl, which is encoded, while ServerHandlerForBloomPlayer builds one from a
            // raw book path, which is not. This is a public entry point, so it has to cope with
            // both; see the note on CreateFromPossiblyEncodedString.
            var encodedPath = UrlPathString
                .CreateFromPossiblyEncodedString(pathPart)
                .UrlEncodedForHttpPath;
            var encodedUrl = encodedPath + queryPart;
            _actualContext.Response.Headers.Add("Location", encodedUrl);
            // This supports Bloom Player Storybook's "Live from Bloom Editor" feature, preventing CORS errors on the redirect.
            AppendCorsHeaders(_actualContext.Response);
            _actualContext.Response.Close();
            HaveFullyProcessedRequest = true;
        }
    }
}
