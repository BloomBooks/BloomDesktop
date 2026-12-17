using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.web;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.web
{
    [TestFixture]
    class RequestInfoTests
    {
        [Test]
        public void RetrieveFileWithSpecialCharacters()
        {
            const string fileContents = @"\&<'@?>/" + "\r\n\"";
            using (var asciiFile = MakeTempFile(Encoding.ASCII.GetBytes(fileContents)))
            {
                using (var utf8File = MakeTempFile(Encoding.UTF8.GetBytes(fileContents)))
                {
                    var request = new PretendRequestInfo(
                        BloomServer.ServerUrlWithBloomPrefixEndingInSlash
                    );

                    request.WriteCompleteOutput(File.ReadAllText(asciiFile.Path));
                    var asciiString = request.ReplyContents;

                    Assert.AreEqual(asciiString.Length, 11);
                    Assert.AreEqual(asciiString[0], '\\');
                    Assert.AreEqual(asciiString[1], '&');
                    Assert.AreEqual(asciiString[2], '<');
                    Assert.AreEqual(asciiString[3], '\'');
                    Assert.AreEqual(asciiString[4], '@');
                    Assert.AreEqual(asciiString[5], '?');
                    Assert.AreEqual(asciiString[6], '>');
                    Assert.AreEqual(asciiString[7], '/');
                    Assert.AreEqual(asciiString[8], '\r');
                    Assert.AreEqual(asciiString[9], '\n');
                    Assert.AreEqual(asciiString[10], '"');

                    request.WriteCompleteOutput(File.ReadAllText(utf8File.Path));
                    var utf8String = request.ReplyContents;
                    Assert.AreEqual(utf8String.Length, 11);
                    Assert.AreEqual(utf8String[0], '\\');
                    Assert.AreEqual(utf8String[1], '&');
                    Assert.AreEqual(utf8String[2], '<');
                    Assert.AreEqual(utf8String[3], '\'');
                    Assert.AreEqual(utf8String[4], '@');
                    Assert.AreEqual(utf8String[5], '?');
                    Assert.AreEqual(utf8String[6], '>');
                    Assert.AreEqual(utf8String[7], '/');
                    Assert.AreEqual(utf8String[8], '\r');
                    Assert.AreEqual(utf8String[9], '\n');
                    Assert.AreEqual(utf8String[10], '"');
                }
            }
        }

        [TestCase("blah", "/blah")]
        [TestCase("bl%23ah", "/bl#ah")]
        [TestCase("bl?ah", "/bl")]
        [TestCase("bl%F4%80%80%8Aah", "/bl􀀊ah")] // private use character
        [TestCase("one + one", "/one + one")] // BL-3814. See http://stackoverflow.com/a/1006074/723299
        [TestCase("//networkUrl", "///networkUrl")] // BL-3808 Error using Bloom through network share
        // BL-16669: a file name may itself contain a '%' followed by two hex digits. Encoded for
        // the url that '%' becomes "%25", and we must decode exactly once to get back to the real
        // name; a second decode would send us looking for "photoA.jpg", which isn't there.
        [TestCase("photo%2541.jpg", "/photo%41.jpg")]
        public void LocalPathWithoutQuery_SpecialCharactersDecodedCorrectly(
            string urlEnd,
            string expectedResult
        )
        {
            var context = new TestHttpListenerContext();
            var request = new TestHttpListenerRequest();
            request.SetRawUrl("/" + urlEnd);
            context.SetRequest(request);
            var requestInfo = new RequestInfo(context);
            Assert.AreEqual(expectedResult, requestInfo.LocalPathWithoutQuery);
        }

        [Test]
        public void GetPostJson_PreservesPlusSigns()
        {
            // https://issues.bloomlibrary.org/youtrack/issue/BL-15384
            const string body = "{\"email\":\"joe+extra@example.com\"}";
            var context = new TestHttpListenerContext();
            var request = new TestHttpListenerRequest();
            request.SetRawUrl("/registration/userInfo");
            request.SetJsonBody(body);
            context.SetRequest(request);

            var requestInfo = new RequestInfo(context);

            Assert.AreEqual(body, requestInfo.GetPostJson());
        }

        /// <summary>
        /// A Range header that asks for one part of the file gives the first and last byte of that part,
        /// cut off at the file's end: a plain range, an open-ended one, and the last N bytes.
        /// </summary>
        [TestCase("bytes=100-199", 1000, 100, 199)]
        [TestCase("bytes=100-", 1000, 100, 999)]
        [TestCase("bytes=-100", 1000, 900, 999)]
        [TestCase("bytes=-5000", 1000, 0, 999)]
        [TestCase("bytes=900-5000", 1000, 900, 999)]
        [TestCase(" Bytes=0-0 ", 1000, 0, 0)]
        public void TryParseByteRange_OneRangeInTheFile_GivesItsBytes(
            string header,
            long fileLength,
            long expectedStart,
            long expectedEnd
        )
        {
            Assert.That(
                RequestInfo.TryParseByteRange(header, fileLength, out var start, out var end),
                Is.True
            );
            Assert.That(start, Is.EqualTo(expectedStart));
            Assert.That(end, Is.EqualTo(expectedEnd));
        }

        /// <summary>
        /// The server sends the whole file for any Range header that does not ask for one part of it:
        /// none, several ranges, a range past the end, a backwards one, or a unit other than bytes.
        /// </summary>
        [TestCase(null, 1000)]
        [TestCase("", 1000)]
        [TestCase("bytes=1000-", 1000)] // starts past the last byte
        [TestCase("bytes=200-100", 1000)]
        [TestCase("bytes=0-99,200-299", 1000)] // more than one range
        [TestCase("bytes=-0", 1000)]
        [TestCase("bytes=abc-", 1000)]
        [TestCase("items=0-10", 1000)]
        [TestCase("bytes=0-", 0)] // an empty file has no bytes to give
        public void TryParseByteRange_NotOneRangeInTheFile_IsFalse(string header, long fileLength)
        {
            Assert.That(RequestInfo.TryParseByteRange(header, fileLength, out _, out _), Is.False);
        }

        /// <summary>
        /// BL-17366: WebView2 seeks in an audio or video file by asking for the part of it that it seeks to,
        /// and when the server answers with the whole file and no Accept-Ranges header, the element's
        /// currentTime goes back to 0. So the server serves the part asked for, whether the file is small
        /// enough to send in one piece or is sent in pieces, and says that it serves ranges of media files.
        /// It does not say so for other files, such as the PDF preview's, which WebView2's PDF viewer would
        /// then fetch in many small pieces. A null start means the request asks for the whole file.
        /// </summary>
        [TestCase("narration.mp3", 10000, "bytes=1234-2233", 1234L, 2233L)]
        [TestCase("video.mp4", 5 * 1024 * 1024 + 77, "bytes=3000000-", 3000000L, null)]
        [TestCase("narration.mp3", 10000, null, null, null)]
        [TestCase("book.pdf", 10000, "bytes=1234-", 1234L, null)]
        public void ReplyWithFileContent_ServesTheRangeAskedFor(
            string fileName,
            int fileLength,
            string range,
            long? expectedStart,
            long? expectedEnd
        )
        {
            var contents = MakeTestBytes(fileLength);
            using (var folder = new TemporaryFolder("RequestInfoTests_Range"))
            {
                var path = Path.Combine(folder.Path, fileName);
                File.WriteAllBytes(path, contents);

                var (status, acceptRanges, contentRange, body) = ServeOnce(
                    request => request.ReplyWithFileContent(path),
                    fileName,
                    async url =>
                    {
                        using (var client = new HttpClient { Timeout = TimeSpan.FromSeconds(60) })
                        using (
                            var request = new HttpRequestMessage(
                                System.Net.Http.HttpMethod.Get,
                                url
                            )
                        )
                        {
                            if (range != null)
                                request.Headers.TryAddWithoutValidation("Range", range);
                            using (var response = await client.SendAsync(request))
                            {
                                return (
                                    status: (int)response.StatusCode,
                                    acceptRanges: string.Join(",", response.Headers.AcceptRanges),
                                    contentRange: response.Content.Headers.ContentRange?.ToString(),
                                    body: await response.Content.ReadAsByteArrayAsync()
                                );
                            }
                        }
                    }
                );

                var start = expectedStart ?? 0;
                var end = expectedEnd ?? fileLength - 1;
                Assert.That(
                    acceptRanges,
                    Is.EqualTo(fileName.EndsWith(".pdf", StringComparison.Ordinal) ? "" : "bytes"),
                    "only media files say that they serve ranges"
                );
                Assert.That(status, Is.EqualTo(range == null ? 200 : 206));
                Assert.That(
                    contentRange,
                    Is.EqualTo(range == null ? null : $"bytes {start}-{end}/{fileLength}")
                );
                var expected = new byte[end - start + 1];
                Array.Copy(contents, start, expected, 0, expected.Length);
                Assert.That(body, Is.EqualTo(expected));
            }
        }

        private static byte[] MakeTestBytes(int length)
        {
            var bytes = new byte[length];
            for (var i = 0; i < length; i++)
                bytes[i] = (byte)(i % 251);
            return bytes;
        }

        /// <summary>
        /// A reply made from a stream holds the stream's content alone when the length it is given
        /// is greater than that content, with no bytes added to make up the length.
        /// </summary>
        [Test]
        public void ReplyWithStreamContent_LengthGreaterThanContent_RepliesWithTheContentAlone()
        {
            var content = MakeTestBytes(1000);

            var body = GetReplyBody(request =>
                request.ReplyWithStreamContent(
                    new MemoryStream(content),
                    "application/octet-stream",
                    content.Length * 5
                )
            );

            Assert.That(body, Is.EqualTo(content));
        }

        /// <summary>
        /// A stream may hand over its content a few bytes at a time, as a network or compressed
        /// stream does. The reply still holds all of the content.
        /// </summary>
        [Test]
        public void ReplyWithStreamContent_StreamGivesContentInPieces_RepliesWithAllOfIt()
        {
            var content = MakeTestBytes(1000);
            var stream = new StreamThatReadsInPieces(content, 7);
            var firstRead = stream.Read(new byte[content.Length], 0, content.Length);
            Assert.That(firstRead, Is.EqualTo(7), "one Read must give only a piece of the content");
            stream.Position = 0;

            var body = GetReplyBody(request =>
                request.ReplyWithStreamContent(stream, "application/octet-stream", content.Length)
            );

            Assert.That(body, Is.EqualTo(content));
        }

        /// <summary>
        /// A stream over the given bytes whose Read never returns more than pieceLength bytes.
        /// A read into a Span comes through the same override, because MemoryStream leaves a
        /// subclass's Span read to Stream, which calls Read with an array.
        /// </summary>
        private class StreamThatReadsInPieces : MemoryStream
        {
            private readonly int _pieceLength;

            public StreamThatReadsInPieces(byte[] content, int pieceLength)
                : base(content)
            {
                _pieceLength = pieceLength;
            }

            public override int Read(byte[] buffer, int offset, int count) =>
                base.Read(buffer, offset, Math.Min(count, _pieceLength));
        }

        /// <summary>
        /// Make one reply through a real HttpListener and return the body that a client receives.
        /// </summary>
        private static byte[] GetReplyBody(Action<RequestInfo> reply)
        {
            return ServeOnce(
                reply,
                "reply",
                async url =>
                {
                    using (var client = new HttpClient { Timeout = TimeSpan.FromSeconds(60) })
                        return await client.GetByteArrayAsync(url);
                }
            );
        }

        /// <summary>
        /// Answer one request through a real HttpListener (HttpListenerResponse can't be faked) with the
        /// given reply, let the client make that request at the url it is given, which ends in urlEnd,
        /// and return what the client returns. Fails if the reply throws or either side does not finish
        /// within a minute.
        /// </summary>
        private static T ServeOnce<T>(
            Action<RequestInfo> reply,
            string urlEnd,
            Func<string, Task<T>> client
        )
        {
            var (listener, port) = StartListenerOnFreePort();
            try
            {
                var serverTask = Task.Run(() =>
                    reply(new RequestInfo(new BloomHttpListenerContext(listener.GetContext())))
                );
                // Task.Run keeps the client's awaits off NUnit's test synchronization context.
                var clientTask = Task.Run(() => client($"http://localhost:{port}/{urlEnd}"));
                Assert.That(serverTask.Wait(TimeSpan.FromSeconds(60)), Is.True);
                Assert.That(clientTask.Wait(TimeSpan.FromSeconds(60)), Is.True);
                return clientTask.Result;
            }
            finally
            {
                listener.Close();
            }
        }

        public enum LargeFileChange
        {
            FileDeleted,
            FolderDeleted,
            FileTruncated,
            FileGrown,
            FileLocked,
        }

        /// <summary>
        /// BL-16931: files of 2MB or more are sent in pieces, reopening the file between pieces so
        /// it is never held locked, after promising the original length in Content-Length. Deleting,
        /// truncating, growing or locking the file part way through used to make an exception escape from
        /// ReplyWithFileContent (e.g. "Cannot close stream until all bytes are written"). This
        /// serves such a file through a real HttpListener, since HttpListenerResponse can't be faked.
        /// </summary>
        [TestCase(LargeFileChange.FileDeleted)]
        [TestCase(LargeFileChange.FolderDeleted)]
        [TestCase(LargeFileChange.FileTruncated)]
        [TestCase(LargeFileChange.FileGrown)]
        [TestCase(LargeFileChange.FileLocked)]
        public void ReplyWithFileContent_LargeFileChangesWhileSending_NoExceptionEscapes(
            LargeFileChange change
        )
        {
            // Big enough that the server cannot have handed it all to the socket before the client
            // has read its first bytes, so the change always lands between two pieces. Not a multiple
            // of the 512KB piece size: once exactly Content-Length bytes are written, HttpResponseStream
            // ignores further writes, so a grown file only causes trouble when a piece crosses that limit.
            const int fileLength = 32 * 1024 * 1024 + 1000;
            var contents = MakeTestBytes(fileLength);

            using (var folder = new TemporaryFolder("RequestInfoTests_LargeFile"))
            {
                var path = Path.Combine(folder.Path, "large.jpg");
                File.WriteAllBytes(path, contents);
                Assert.That(
                    new FileInfo(path).Length,
                    Is.GreaterThanOrEqualTo(2 * 1024 * 1024),
                    "the file must be big enough to be sent in pieces"
                );

                var (listener, port) = StartListenerOnFreePort();
                try
                {
                    Exception serverException = null;
                    var serverTask = Task.Run(() =>
                    {
                        var context = listener.GetContext();
                        try
                        {
                            new RequestInfo(
                                new BloomHttpListenerContext(context)
                            ).ReplyWithFileContent(path);
                        }
                        catch (Exception e)
                        {
                            serverException = e;
                        }
                    });

                    // Task.Run keeps the client's awaits off NUnit's test synchronization context. If
                    // an assertion below fails while the client is still reading, a continuation
                    // posted to that context after the test ends crashes the whole test host.
                    var clientTask = Task.Run(() =>
                        ReadWhileChangingFileAsync(
                            $"http://localhost:{port}/large.jpg",
                            path,
                            folder.Path,
                            change,
                            serverTask
                        )
                    );

                    Assert.That(
                        serverTask.Wait(TimeSpan.FromSeconds(60)),
                        Is.True,
                        "the server should finish its reply"
                    );
                    Assert.That(
                        serverException,
                        Is.Null,
                        "ReplyWithFileContent should not throw: " + serverException
                    );

                    Assert.That(
                        clientTask.Wait(TimeSpan.FromSeconds(60)),
                        Is.True,
                        "the client should finish reading"
                    );
                    var (promisedLength, received, clientException, serverWasStillSending) =
                        clientTask.Result;
                    Assert.That(
                        serverWasStillSending,
                        Is.True,
                        "the file must change while the reply is still being sent, or this test proves nothing"
                    );
                    Assert.That(
                        promisedLength,
                        Is.EqualTo(fileLength),
                        "Content-Length should be the length when the reply started"
                    );
                    if (change == LargeFileChange.FileGrown)
                    {
                        Assert.That(
                            clientException,
                            Is.Null,
                            "a grown file should still give a complete reply"
                        );
                        Assert.That(received, Is.EqualTo(fileLength));
                    }
                    else
                    {
                        // The server dropped the connection, so the client gets fewer bytes than
                        // it was promised, and HttpClient reports that as an error.
                        Assert.That(received, Is.LessThan(fileLength));
                        Assert.That(
                            clientException,
                            Is.Not.Null,
                            "the client should see the reply fail, not end quietly short"
                        );
                    }
                }
                finally
                {
                    listener.Close();
                }
            }
        }

        /// <summary>
        /// Request the file, read its first bytes, make the requested change to the file on disk,
        /// then read the rest. Returns the Content-Length the server sent, the number of body bytes
        /// received, the exception (if any) that ended the read, and whether the server was still
        /// sending when the file was changed.
        /// </summary>
        private static async Task<(
            long? promisedLength,
            long received,
            Exception exception,
            bool serverWasStillSending
        )> ReadWhileChangingFileAsync(
            string url,
            string path,
            string folderPath,
            LargeFileChange change,
            Task serverTask
        )
        {
            using (var client = new HttpClient { Timeout = TimeSpan.FromSeconds(60) })
            using (
                var response = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead)
            )
            using (var body = await response.Content.ReadAsStreamAsync())
            {
                var promisedLength = response.Content.Headers.ContentLength;
                var buffer = new byte[64 * 1024];
                long received = await body.ReadAsync(buffer, 0, buffer.Length);
                Assert.That(received, Is.GreaterThan(0), "the reply should have started");

                var serverWasStillSending = !serverTask.IsCompleted;
                FileStream lockStream = null;
                switch (change)
                {
                    case LargeFileChange.FileDeleted:
                        File.Delete(path);
                        break;
                    case LargeFileChange.FolderDeleted:
                        Directory.Delete(folderPath, true);
                        break;
                    case LargeFileChange.FileTruncated:
                        using (
                            var fs = new FileStream(
                                path,
                                FileMode.Open,
                                FileAccess.Write,
                                FileShare.ReadWrite | FileShare.Delete
                            )
                        )
                            fs.SetLength(0);
                        break;
                    case LargeFileChange.FileGrown:
                        using (
                            var fs = new FileStream(
                                path,
                                FileMode.Append,
                                FileAccess.Write,
                                FileShare.ReadWrite | FileShare.Delete
                            )
                        )
                            fs.Write(new byte[1024 * 1024], 0, 1024 * 1024);
                        break;
                    case LargeFileChange.FileLocked:
                        // Held until the client has read all it will get, which is longer than the
                        // server keeps retrying to reopen the file.
                        lockStream = OpenExclusivelyWithRetry(path);
                        break;
                }

                try
                {
                    int read;
                    while ((read = await body.ReadAsync(buffer, 0, buffer.Length)) > 0)
                        received += read;
                    return (promisedLength, received, null, serverWasStillSending);
                }
                catch (Exception e)
                {
                    return (promisedLength, received, e, serverWasStillSending);
                }
                finally
                {
                    lockStream?.Dispose();
                }
            }
        }

        /// <summary>
        /// Open the file so that no other process can open it. The server has it open for a moment
        /// between pieces, and opening it exclusively fails during that moment, so try again.
        /// </summary>
        private static FileStream OpenExclusivelyWithRetry(string path)
        {
            for (var attempt = 1; ; attempt++)
            {
                try
                {
                    return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.None);
                }
                catch (IOException) when (attempt < 100)
                {
                    System.Threading.Thread.Sleep(10);
                }
            }
        }

        /// <summary>
        /// Start an HttpListener on a loopback port nothing else is using. Another process can take
        /// the port between our finding it and the listener starting, so try a few ports.
        /// </summary>
        private static (HttpListener listener, int port) StartListenerOnFreePort()
        {
            for (var attempt = 1; ; attempt++)
            {
                var port = GetFreeLoopbackPort();
                var listener = new HttpListener();
                listener.Prefixes.Add($"http://localhost:{port}/");
                try
                {
                    listener.Start();
                    return (listener, port);
                }
                catch (HttpListenerException) when (attempt < 5)
                {
                    listener.Close();
                }
            }
        }

        private static int GetFreeLoopbackPort()
        {
            var tcpListener = new TcpListener(IPAddress.Loopback, 0);
            tcpListener.Start();
            var port = ((IPEndPoint)tcpListener.LocalEndpoint).Port;
            tcpListener.Stop();
            return port;
        }

        private TempFile MakeTempFile(byte[] contents)
        {
            var file = TempFile.WithExtension(".tmp");
            File.Delete(file.Path);
            File.WriteAllBytes(file.Path, contents);
            return file;
        }

        private class TestHttpListenerContext : IHttpListenerContext
        {
            public IHttpListenerRequest Request { get; private set; }
            public HttpListenerResponse Response { get; private set; }

            public void SetRequest(IHttpListenerRequest request)
            {
                Request = request;
            }
        }

        private class TestHttpListenerRequest : IHttpListenerRequest
        {
            public Encoding ContentEncoding { get; private set; }
            public string ContentType { get; private set; }
            public bool HasEntityBody { get; private set; }
            public string HttpMethod { get; private set; }
            public Stream InputStream { get; private set; }
            public string RawUrl { get; private set; }
            public string Referer { get; set; }
            public string Range { get; set; }

            public string GetHeader(string name) => null;

            public Uri Url { get; private set; }

            public void SetRawUrl(string rawUrl)
            {
                RawUrl = rawUrl;
            }

            public void SetJsonBody(string json)
            {
                ContentEncoding = Encoding.UTF8;
                ContentType = "application/json";
                HasEntityBody = true;
                HttpMethod = "POST";
                InputStream = new MemoryStream(Encoding.UTF8.GetBytes(json));
            }
        }
    }
}
