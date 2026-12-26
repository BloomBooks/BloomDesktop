using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using Bloom.AiImagePlans;
using Bloom.Api;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bloom.web.controllers
{
    /// <summary>
    /// Lets the AI Image Editor make images with the person's own ChatGPT or Google plan. A web page cannot start the
    /// companies' programs, so the AI Image Editor asks for that here. lib/httpSubscriptionHost.ts of
    /// bloom-ai-image-tools has the seven calls and their JSON. The launch reply of AiImageEditorApi says where they are.
    ///
    /// These requests start programs on the person's computer and use up their plan, and any page in any browser on this
    /// computer can send a request to Bloom's server. See FindReasonToRefuse for who may.
    /// </summary>
    public class AiImagePlansApi : IDisposable
    {
        internal const string kEndpoint = "aiImageEditor/plans";

        /// <summary>
        /// The AI Image Editor sends this with every call. It keeps out only what does not know these calls. It does not
        /// keep out the pages of other sites, because Bloom's server tells every browser that any page may send any header.
        /// The origin and the token of the session keep those out.
        /// </summary>
        internal const string kPlansHeader = "X-Bloom-Subscriptions";

        /// <summary>Has the token of the session of the AI Image Editor.</summary>
        internal const string kSessionHeader = "X-Bloom-Session";

        // Room for a request with many pictures.
        private const long kLargestRequest = 200 * 1024 * 1024;

        private readonly AiImageEditorApi _aiImageEditorApi;

        // Made when the AI Image Editor first asks, because every Bloom makes this class, also one that only runs a command.
        private readonly Lazy<PlanService> _service;

        /// <summary>Created per project, like AiImageEditorApi, whose session these calls belong to.</summary>
        public AiImagePlansApi(AiImageEditorApi aiImageEditorApi)
            : this(aiImageEditorApi, () => new PlanService(PlanProviders.Create())) { }

        /// <summary>For tests.</summary>
        internal AiImagePlansApi(AiImageEditorApi aiImageEditorApi, Func<PlanService> makeService)
        {
            _aiImageEditorApi = aiImageEditorApi;
            _service = new Lazy<PlanService>(makeService);
            _aiImageEditorApi.Closed += CancelImages;
        }

        /// <summary>Where the AI Image Editor finds these calls.</summary>
        internal static string Url =>
            BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/" + kEndpoint;

        /// <summary>Register the seven calls.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            void RegisterWithRequest(
                string call,
                Func<PlanService, JObject, ApiRequest, object> answer
            ) =>
                apiHandler.RegisterEndpointHandler(
                    $"{kEndpoint}/{call}",
                    request => Answer(request, (service, body) => answer(service, body, request)),
                    // None of them waits for a program. They keep their own lock.
                    handleOnUiThread: false,
                    requiresSync: false
                );

            void Register(string call, Func<PlanService, JObject, object> answer) =>
                RegisterWithRequest(call, (service, body, _) => answer(service, body));

            void RegisterForPlan(string call, Action<PlanService, string> act) =>
                Register(
                    call,
                    (service, body) =>
                    {
                        act(service, (string)body["providerId"]);
                        return new object();
                    }
                );

            Register(
                "status",
                (service, body) =>
                    new
                    {
                        statuses = service.GetStatuses(
                            (bool?)body["recheck"] == true,
                            (string)body["providerId"]
                        ),
                    }
            );
            RegisterForPlan("install", (service, providerId) => service.Install(providerId));
            RegisterForPlan("sign-in", (service, providerId) => service.SignIn(providerId));
            RegisterForPlan(
                "cancel-setup",
                (service, providerId) => service.CancelSetup(providerId)
            );
            RegisterWithRequest(
                "images",
                (service, body, request) =>
                    new
                    {
                        jobId = service.StartImage(
                            body.ToObject<PlanImageRequest>(),
                            // The AI Image Editor can have closed since Answer looked, while the pictures came in.
                            () => MayUsePlans(request)
                        ),
                    }
            );
            Register("images/status", (service, body) => service.GetImage((string)body["jobId"]));
            Register(
                "images/cancel",
                (service, body) =>
                {
                    service.CancelImage((string)body["jobId"]);
                    return new object();
                }
            );
        }

        private void Answer(ApiRequest request, Func<PlanService, JObject, object> answer)
        {
            // What a browser asks before a page of another origin may send our headers. In development, the AI Image Editor
            // can come from its own dev server. The answer allows nothing yet: the real request is checked below.
            if (request.HttpMethod == HttpMethods.Options)
            {
                request.ReplyWithText("");
                return;
            }
            var reason = FindReasonToRefuse(
                request.GetHeader,
                request.HttpMethod,
                BloomServer.ServerUrl,
                AiImageEditorApi.GetLinkedEditorUrlOverride()
            );
            if (reason == null && !MayUsePlans(request))
                reason = "This is not the session of the AI Image Editor that is open.";
            if (reason != null)
            {
                Fail(
                    request,
                    HttpStatusCode.Forbidden,
                    new PlanException(PlanErrorCode.Failed, reason)
                );
                return;
            }
            try
            {
                request.ReplyWithJson(PlanJson.Write(answer(_service.Value, ReadBody(request))));
            }
            catch (PlanException e)
            {
                Fail(request, HttpStatusCode.BadRequest, e);
            }
        }

        private bool MayUsePlans(ApiRequest request) =>
            _aiImageEditorApi.MayUsePlans(request.GetHeader(kSessionHeader));

        private static void Fail(ApiRequest request, HttpStatusCode code, PlanException e) =>
            request.FailedWithJson(code, PlanJson.Write(new { error = e.Failure }));

        private static JObject ReadBody(ApiRequest request)
        {
            var hasSize = long.TryParse(
                request.GetHeader("Content-Length"),
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var size
            );
            if (!hasSize || size > kLargestRequest)
                throw new PlanException(PlanErrorCode.BadInput, "The pictures are too large.");
            return PlanJson.ParseOrNull(request.GetPostJson())
                ?? throw new PlanException(
                    PlanErrorCode.BadInput,
                    "The request body is not a JSON object."
                );
        }

        /// <summary>
        /// Say why a request cannot be from the page of the AI Image Editor, or return null when it can. The token of the
        /// session alone would not do, because any page can get one: it can ask Bloom's server to open a session. A browser
        /// always says which origin a POST comes from, and a page cannot change that.
        /// </summary>
        /// <param name="serverUrl">Bloom's own server, which the AI Image Editor comes from</param>
        /// <param name="linkedEditorUrl">the dev server that it comes from instead, or null</param>
        internal static string FindReasonToRefuse(
            Func<string, string> getHeader,
            HttpMethods method,
            string serverUrl,
            string linkedEditorUrl
        )
        {
            var allowedOrigins = new List<string> { GetOrigin(serverUrl) };
            if (!string.IsNullOrWhiteSpace(linkedEditorUrl))
                allowedOrigins.Add(GetOrigin(linkedEditorUrl));
            if (
                !allowedOrigins.Contains(getHeader("Origin"))
                || getHeader("Sec-Fetch-Site") == "cross-site"
            )
                return "Only the AI Image Editor may use the plans.";
            if (method != HttpMethods.Post)
                return "Only POST is accepted.";
            var contentType = (getHeader("Content-Type") ?? "").Split(';').First().Trim();
            if (!contentType.Equals("application/json", StringComparison.OrdinalIgnoreCase))
                return "Only JSON is accepted.";
            if (getHeader(kPlansHeader) != "1")
                return "A header is missing.";
            return null;
        }

        private static string GetOrigin(string url) =>
            new Uri(url).GetLeftPart(UriPartial.Authority);

        // Nobody is left who could use them.
        private void CancelImages()
        {
            if (_service.IsValueCreated)
                _service.Value.CancelAllImages();
        }

        /// <summary>Stop everything that runs for the plans, such as when the collection closes.</summary>
        public void Dispose()
        {
            _aiImageEditorApi.Closed -= CancelImages;
            if (_service.IsValueCreated)
                _service.Value.Dispose();
        }
    }
}
