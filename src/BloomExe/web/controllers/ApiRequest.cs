using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.ExceptionServices;
using System.Threading.Tasks;
using System.Web;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Utils;
using Newtonsoft.Json;

namespace Bloom.Api
{
    public delegate void EndpointHandler(ApiRequest request);

    public abstract class BaseEndpointRegistration
    {
        public bool HandleOnUIThread = true;
        public bool RequiresSync = true; // set false if handler does its own thread-handling.
        public bool DoMeasure = false;

        /// <summary>
        /// True if what is posted must not get into a problem report, such as a person's keys.
        /// </summary>
        public bool PostIsPrivate = false;

        /// <summary>
        /// True if nobody but the pages that Bloom shows may use it. Without this, any program on this computer can, and so
        /// can the commands that an AI runs. See PagePass.
        /// </summary>
        public bool OnlyForBloomsPages = false;
        public string MeasurementLabel;
        public Func<string> FunctionToGetLabel;

        public void Measureable(string label = null)
        {
            DoMeasure = true;
            if (label != null) // otherwise, stick with our current value which comes from the url
                MeasurementLabel = label;
        }

        public void Measureable(Func<string> getLabel)
        {
            DoMeasure = true;
            FunctionToGetLabel = getLabel;
        }

        public abstract Task Handle(ApiRequest request);
    }

    public class EndpointRegistration : BaseEndpointRegistration
    {
        public EndpointHandler Handler;

        public override async Task Handle(ApiRequest request)
        {
            Handler(request);
        }
    }

    public class AsyncEndpointRegistration : BaseEndpointRegistration
    {
        public Func<ApiRequest, Task> Handler;

        public override async Task Handle(ApiRequest request)
        {
            await Handler(request);
        }
    }

    /// <summary>
    /// When the Bloom UI makes an API call, a method that has been registered to handle that
    /// endpoint is called and given one of these. That method uses this class to get information
    /// on the request, and also to reply to the caller.
    /// </summary>
    /// <remarks>The goal here is to reduce code while increasing clarity and error catching.</remarks>
    public class ApiRequest
    {
        private readonly IRequestInfo _requestInfo;
        public readonly CollectionSettings CurrentCollectionSettings;
        public readonly Book.Book CurrentBook;
        public NameValueCollection Parameters;

        /// <summary>
        /// Make a request for <paramref name="requestinfo"/>.
        /// <paramref name="projectClosingsWhenAccepted"/> is
        /// <see cref="BloomApiHandler.ProjectClosingCount"/> as it was when the request was
        /// accepted; when it is null, the count as it is now is used.
        /// </summary>
        public ApiRequest(
            IRequestInfo requestinfo,
            CollectionSettings currentCollectionSettings,
            Book.Book currentBook,
            int? projectClosingsWhenAccepted = null
        )
        {
            _requestInfo = requestinfo;
            CurrentCollectionSettings = currentCollectionSettings;
            CurrentBook = currentBook;
            Parameters = requestinfo.GetQueryParameters();
            ProjectClosingsWhenAccepted =
                projectClosingsWhenAccepted ?? BloomApiHandler.ProjectClosingCount;
        }

        /// <summary>
        /// <see cref="BloomApiHandler.ProjectClosingCount"/> as it was when this request was
        /// accepted. In Bloom only <see cref="Handle"/> makes a request, and it passes the count as
        /// it was when the server looked up the request's endpoint; a test that makes a request
        /// directly gets the count as it was when the request was made. A handler queued for the
        /// UI thread does not run if the count has changed by the time it comes up, because the
        /// collection it was meant for has closed.
        /// </summary>
        internal int ProjectClosingsWhenAccepted { get; }

        /// <summary>
        /// Get the actual local path that the server would retrieve given a Bloom URL
        /// that ends up at a local file. For now it is mainly useful for things in the book folder; it doesn't have
        /// all the smarts to locate files shipped with the application, it is just concerned with reversing
        /// the various tricks we use to encode paths as URLs.
        /// </summary>
        public string LocalPath()
        {
            return BloomServer.GetLocalPathWithoutQuery(this._requestInfo);
        }

        public HttpMethods HttpMethod
        {
            get { return _requestInfo.HttpMethod; }
        }

        /// <summary>
        /// The address of the document that made this request, as the browser reports it, or null
        /// if it did not say.
        /// </summary>
        public string Referer => _requestInfo.Referer;

        /// <summary>
        /// This is safe to use with axios.Post. See BL-4901. There, not returning any text at all
        /// caused some kind of problem in axios.post(), after the screen had been shut down.
        /// </summary>
        public void PostSucceeded()
        {
            _requestInfo.ResponseContentType = "text/plain";
            _requestInfo.WriteCompleteOutput("OK");
        }

        //Used when an anchor has given us info, but we don't actually want the browser to navigate
        //For example, anchors that lead to help lead to an api handler that opens help but then
        //calls this so that the browser just stays where it was.
        public void ExternalLinkSucceeded()
        {
            _requestInfo.ExternalLinkSucceeded();
        }

        public void ReplyWithText(string text)
        {
            //Debug.WriteLine(this.Requestinfo.LocalPathWithoutQuery + ": " + text);
            _requestInfo.ResponseContentType = "text/plain";
            _requestInfo.WriteCompleteOutput(text);
        }

        public void ReplyWithAudioFileContents(string path)
        {
            _requestInfo.ResponseContentType = path.EndsWith(".mp3", StringComparison.Ordinal)
                ? "audio/mpeg"
                : "audio/wav";
            _requestInfo.ReplyWithFileContent(path);
        }

        public void ReplyWithHtml(string html)
        {
            _requestInfo.ResponseContentType = "text/html";
            _requestInfo.WriteCompleteOutput(html);
        }

        public void ReplyWithJson(string json)
        {
            //Debug.WriteLine(this.Requestinfo.LocalPathWithoutQuery + ": " + json);
            _requestInfo.ResponseContentType = "application/json";
            _requestInfo.WriteCompleteOutput(json);
        }

        public void ReplyWithJson(object objectToMakeJson)
        {
            //Debug.WriteLine(this.Requestinfo.LocalPathWithoutQuery + ": " + json);
            _requestInfo.ResponseContentType = "application/json";
            _requestInfo.WriteCompleteOutput(JsonConvert.SerializeObject(objectToMakeJson));
        }

        public void ReplyWithImage(string imagePath)
        {
            _requestInfo.ReplyWithImage(imagePath);
        }

        public void ReplyWithFileContent(string path)
        {
            _requestInfo.ReplyWithFileContent(path);
        }

        public void ReplyWithStreamContent(Stream input, string responseType)
        {
            _requestInfo.ReplyWithStreamContent(input, responseType);
        }

        public void ReplyWithStreamContent(Stream input, string responseType, int length)
        {
            _requestInfo.ReplyWithStreamContent(input, responseType, length);
        }

        /// <summary>
        /// Use this one in cases where the error has already been output to a progress box,
        /// and repeating the error is just noise.
        /// </summary>
        public void Failed(string text = null)
        {
            Failed(HttpStatusCode.ServiceUnavailable, text);
        }

        private int _statusCodeInt = 0; // not a valid HttpStatusCode, but we want to be able to tell if we've set it.
        private string _failedText;

        public bool HasFailed => _failedText != null || _statusCodeInt != 0;

        public void Failed(HttpStatusCode statusCode, string text = null)
        {
            Failed(statusCode, text, "text/plain");
        }

        /// <summary>
        /// Fail with a JSON body, for client code that reads the details of a failure from it,
        /// such as an error answer passed on from another server.
        /// </summary>
        public void FailedWithJson(HttpStatusCode statusCode, string json)
        {
            Failed(statusCode, json, "application/json");
        }

        private void Failed(HttpStatusCode statusCode, string text, string contentType)
        {
            // We can't WriteError twice in the same request; WriteError
            // closes the response, and subsequent attempts will generate
            // an object disposed error, which for some reason I can't figure
            // out will NOT be caught by the try...catch here but show up
            // later when we try to flush the request. The second call is
            // likely from an outer exception handler and has less useful
            // information, and anyway it's too late to fix it, so just
            // keep what we already recorded.
            if (HasFailed)
                return;
            _failedText = text;
            _requestInfo.ResponseContentType = contentType;
            _statusCodeInt = (int)statusCode;
            try
            {
                if (text == null)
                {
                    _requestInfo.WriteError(_statusCodeInt);
                }
                else
                {
                    _requestInfo.WriteError(_statusCodeInt, text);
                }
            }
            catch (Exception)
            {
                Debug.Fail("could not WriteError to requestInfo (is it disposed?)");
            }
        }

        /// <summary>
        /// Run the endpoint's handler for the request and see that it replied. A failure is
        /// reported and the request failed rather than thrown. <paramref name="projectClosings"/> is
        /// <see cref="BloomApiHandler.ProjectClosingCount"/> as it was when the request's endpoint
        /// was looked up.
        /// </summary>
        public static async Task<bool> Handle(
            BaseEndpointRegistration endpointRegistration,
            IRequestInfo info,
            CollectionSettings collectionSettings,
            Book.Book currentBook,
            int projectClosings
        )
        {
            var request = new ApiRequest(info, collectionSettings, currentBook, projectClosings);
            try
            {
                if (Program.RunningUnitTests)
                {
                    await endpointRegistration.Handle(request);
                }
                else
                {
                    var label = "";
                    if (
                        endpointRegistration.DoMeasure
                        && (endpointRegistration.FunctionToGetLabel != null)
                    )
                    {
                        label = endpointRegistration.FunctionToGetLabel();
                    }
                    else if (endpointRegistration.DoMeasure)
                    {
                        label = endpointRegistration.MeasurementLabel;
                    }
                    using (
                        endpointRegistration.DoMeasure
                            ? PerformanceMeasurement.Global?.Measure(label)
                            : null
                    )
                    {
                        await RunHandler(endpointRegistration, request);
                    }
                }
                if (!info.HaveFullyProcessedRequest)
                {
                    throw new ApplicationException(
                        $"The EndpointHandler for {info.RawUrl} never called a Succeeded(), Failed(), or ReplyWith() Function."
                    );
                }
            }
            catch (System.IO.IOException e)
            {
                var shortMsg = String.Format(
                    L10NSharp.LocalizationManager.GetDynamicString(
                        "Bloom",
                        "Errors.CannotAccessFile",
                        "Cannot access {0}"
                    ),
                    info.RawUrl
                );
                var longMsg = String.Format(
                    "Bloom could not access {0}.  The file may be open in another program.",
                    info.RawUrl
                );
                // Report the error after a delay so the API call can finish.
                _ = Task.Run(async () =>
                {
                    await Task.Delay(100);
                    NonFatalProblem.Report(ModalIf.None, PassiveIf.All, shortMsg, longMsg, e);
                });
                request.Failed(shortMsg);
                return false;
            }
            catch (Exception e)
            {
                //Hard to reproduce, but I got one of these supertooltip disposal errors in a yellow box
                //while switching between publish tabs (e.g. /bloom/api/publish/bloompub/cleanup).
                //I don't think these are worth alarming the user about, so let's be sensitive to what channel we're on.
                var shortMesg = "Error in " + info.RawUrl;
                // Report the error after a delay so the API call can finish.
                _ = Task.Run(async () =>
                {
                    await Task.Delay(100);
                    NonFatalProblem.Report(ModalIf.Alpha, PassiveIf.All, shortMesg, exception: e);
                });
                request.Failed(shortMesg);
                return false;
            }
            return true;
        }

        /// <summary>
        /// Run the endpoint's handler: on the UI thread, through <see cref="UiThread.Current"/>, when
        /// the endpoint asks for the UI thread and the caller is on some other thread; otherwise on
        /// the calling thread.
        /// </summary>
        internal static async Task RunHandler(
            BaseEndpointRegistration endpointRegistration,
            ApiRequest request
        )
        {
            if (endpointRegistration.HandleOnUIThread && !UiThread.Current.IsOnUiThread)
            {
                await InvokeWithErrorHandling(endpointRegistration, request);
            }
            else
            {
                await endpointRegistration.Handle(request);
            }
        }

        // If you just Invoke(), the stack trace of any generated exception gets lost.
        // The stacktrace instead just ends with the invoke(), which isn't useful. So here we wrap
        // the call to the handler in a delegate that catches the exception and saves it
        // in our local scope, where we can then use it for error reporting.
        private static async Task<bool> InvokeWithErrorHandling(
            BaseEndpointRegistration endpointRegistration,
            ApiRequest request
        )
        {
            Exception handlerException = null;

            // The scope is what ends the reported block, and it has to be, for two reasons that both used
            // to bite here (BL-16612). First, the await below can resume on a different thread than the one
            // that reported the block -- a server worker has no synchronization context, so the
            // continuation lands on the thread pool -- and the old code decided whether to decrement by
            // looking at the thread it happened to be running on, so it silently skipped it and left the
            // count permanently high. Second, disposal covers every exit: previously an exception out of
            // Invoke other than ObjectDisposedException left the block reported forever.
            using (BloomServer._theOneInstance.ReportThreadBlocking())
            {
                try
                {
                    // The handler starts on the UI thread, and this thread waits for it there only up
                    // to its first await that does not complete at once; the await here then waits
                    // for the rest of it, which also runs on the UI thread.
                    await UiThread.Current.InvokeAsync(async () =>
                    {
                        // This runs on the UI thread, which is also where a collection closes, so
                        // the comparison cannot change before the handler starts. A collection that
                        // closed while the request waited has disposed what the handler would use.
                        if (
                            BloomApiHandler.CollectionClosedSince(
                                request.ProjectClosingsWhenAccepted
                            )
                        )
                        {
                            request.Failed(
                                "The collection closed before this API request could be handled"
                            );
                            return;
                        }
                        try
                        {
                            await endpointRegistration.Handle(request);
                        }
                        catch (Exception error)
                        {
                            handlerException = error;
                        }
                    });
                }
                catch (ObjectDisposedException)
                {
                    // The UI thread shut down before the handler could run on it, as happens when
                    // Bloom is closing. Fail silently.
                    request.Failed("The UI thread shut down during API request handling");
                    return false;
                }
            }

            if (handlerException != null)
            {
                AddDetails(handlerException, endpointRegistration, request);
                ExceptionDispatchInfo.Capture(handlerException).Throw();
            }
            return true;
        }

        /// <summary>
        /// Add to an exception what we know about the request that caused it, for a problem report.
        /// </summary>
        internal static void AddDetails(
            Exception exception,
            BaseEndpointRegistration endpointRegistration,
            ApiRequest request
        )
        {
            var rawUrl = request._requestInfo.RawUrl;
            exception.Data.Add("Raw Url", rawUrl);
            exception.Data.Add("HTTP Method", request._requestInfo.HttpMethod.ToString());
            if (request.HttpMethod == HttpMethods.Post && !endpointRegistration.PostIsPrivate)
            {
                var contentType = request.RequestContentType?.ToLowerInvariant() ?? string.Empty;
                if (contentType.Contains("application/json"))
                {
                    var postJson = request.GetPostJsonOrNull();
                    if (!string.IsNullOrEmpty(postJson))
                        exception.Data.Add("Post JSON", postJson);
                }
                else
                {
                    var postString = request.GetPostStringOrNull();
                    if (!string.IsNullOrEmpty(postString))
                        exception.Data.Add("Post String", postString);
                }
            }
        }

        public string RequestContentType => _requestInfo.RequestContentType;

        /// <remarks>
        /// Unencoded, because Parameters comes from HttpUtility.ParseQueryString, which has
        /// already decoded the value once. (Nothing calls this at present; the two handlers that
        /// used to decode a second time here were fixed for BL-16669.)
        /// </remarks>
        public UrlPathString RequiredFileNameOrPath(string name)
        {
            if (Parameters.AllKeys.Contains(name))
                return UrlPathString.CreateFromUnencodedString(Parameters[name]);
            throw new ApplicationException(
                "The query " + _requestInfo.RawUrl + " should have parameter " + name
            );
        }

        public string GetParamOrNull(string name)
        {
            if (Parameters.AllKeys.Contains(name))
                return Parameters[name];
            return null;
        }

        public string RequiredParam(string name)
        {
            if (Parameters.AllKeys.Contains(name))
                return Parameters[name];
            throw new ApplicationException(
                "The query " + _requestInfo.RawUrl + " should have parameter " + name
            );
        }

        public T RequiredPostObject<T>()
        {
            return JsonConvert.DeserializeObject<T>(RequiredPostJson());
        }

        /// <summary>
        /// Convert the json to an anonymous object such that you can use RequiredPostDynamic().foobar to get foobar of any type.
        /// </summary>
        /// <remarks> Note: Surprisingly,
        ///	string x = request.RequiredPostDynamic().someString;
        ///	var y = request.RequiredPostDynamic().someString;
        ///	x != y, but x == y.Value
        /// </remarks>
        public dynamic RequiredPostDynamic()
        {
            return RequiredPostObject<dynamic>();
        }

        public string RequiredPostJson()
        {
            var json = GetPostJson();
            if (!string.IsNullOrWhiteSpace(json))
            {
                return json;
            }
            throw new ApplicationException(
                "The query " + _requestInfo.RawUrl + " should have post json"
            );
        }

        /// <summary>
        /// Gets the JSON data from a POST request
        /// </summary>
        /// <returns>If the request's content type is "application/json", returns the data as a JSON string
        /// If the request's content type is not "application/json", returns null instead</returns>
        public string GetPostJsonOrNull()
        {
            string contentType = RequestContentType; // Note: could contain suffixes like charset=[...]
            if (contentType == null || !contentType.ToLowerInvariant().Contains("application/json"))
            {
                return null;
            }

            return GetPostJson();
        }

        public string GetPostJson()
        {
            Debug.Assert(
                _requestInfo.HttpMethod == HttpMethods.Post,
                "Expected HttpMethod to be Post but instead got: "
                    + _requestInfo.HttpMethod.ToString()
            );

            return _requestInfo.GetPostJson();
        }

        public string RequiredPostString(bool unescape = true)
        {
            var s = GetPostStringOrNull(unescape);
            if (s != null) // note, whitespace is still a valid string
            {
                return s;
            }
            throw new ApplicationException(
                "The query " + _requestInfo.RawUrl + " should have post string"
            );
        }

        public string GetPostStringOrNull(bool unescape = true)
        {
            string contentType = RequestContentType;
            if (contentType == null)
            {
                return null;
            }
            Debug.Assert(_requestInfo.HttpMethod == HttpMethods.Post);
            return _requestInfo.GetPostString(unescape);
        }

        /// <summary>
        /// Get an enum value of type T that was passed as application/json
        /// </summary>
        /// <typeparam name="T"></typeparam>
        /// <remarks>requires something like this:
        ///    axios.post("api/bloom/foo", myEnum, {
        ///       headers: { "Content-Type": "application/json" }});
        /// </remarks>
        /// <returns>An enum value</returns>
        internal T RequiredPostEnumAsJson<T>()
        {
            Debug.Assert(
                typeof(T).IsEnum,
                "Type passed to RequiredPostEnumAsJson() is not an Enum."
            );
            return (T)Enum.Parse(typeof(T), RequiredPostJson());
        }

        /// <summary>
        /// Get a boolean value that was passed as application/json
        /// </summary>
        /// <remarks>
        /// Used by BloomServer.RegisterBooleanEndpointHandler() and requires something like this:
        ///    axios.post("api/bloom/foo", myBool, {
        ///       headers: { "Content-Type": "application/json" }});
        /// </remarks>
        /// <returns></returns>
        internal bool RequiredPostBooleanAsJson()
        {
            // There isn't an obvious choice for passing a simple true/false, but a plain true/false counts as json:
            // https://tools.ietf.org/html/rfc7493#section-4.1  Note we don't have to be compatible with old parsers. so we can just return true or false
            return RequiredPostJson() == "true";
        }

        // NB: This is probably going to fail if the JSON contains anything that isn't a string.
        public string RequiredPostString(string key)
        {
            Debug.Assert(_requestInfo.HttpMethod == HttpMethods.Post);
            NameValueCollection postData = null;
            if (RequestContentType.ToLowerInvariant().Contains("application/x-www-form-urlencoded"))
            {
                postData = _requestInfo.GetPostDataWhenFormEncoded();
            }
            else if (RequestContentType.ToLowerInvariant().Contains("application/json"))
            {
                postData = _requestInfo.GetPostDataWhenSimpleJsonEncoded();
            }

            var values = postData?.GetValues(key);

            if (values != null && values.Length == 1)
            {
                return values[0];
            }
            throw new ApplicationException(
                "The query " + _requestInfo.RawUrl + " should have 1 value for " + key
            );
        }

        public byte[] RawPostData => _requestInfo.GetRawPostData();
        public Stream RawPostStream => _requestInfo.GetRawPostStream();

        public NameValueCollection GetPostDataWhenFormEncoded()
        {
            return _requestInfo.GetPostDataWhenFormEncoded();
        }

        public void ReplyWithBoolean(bool value)
        {
            // https://tools.ietf.org/html/rfc7493#section-4.1  Note we don't have to be compatible with old parsers. so we can just return true or false
            ReplyWithJson(value);
        }

        public void ReplyWithEnum<T>(T value)
        {
            ReplyWithJson(Enum.GetName(typeof(T), value));
        }
    }
}
