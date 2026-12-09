using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.WebLibraryIntegration;

namespace Bloom.web.controllers
{
    /// <summary>
    /// Passes Bloom's pages' requests on to Bloom's API gateway (api.bloomlibrary.org/v1/gateway),
    /// which holds Bloom-owned keys for outside services such as Pixabay. A GET of
    /// gateway/&lt;service&gt;?&lt;query&gt; here goes to &lt;gateway&gt;/&lt;service&gt;?&lt;query&gt; there,
    /// with the user's Bloom Library login added, so that the gateway can tie each request to an
    /// account. The login stays in C#: Bloom's pages never see it.
    ///
    /// The gateway's answer comes back as it was sent: its status and its JSON body, which carries
    /// details such as { code: "busy", retryAfterSeconds } that the pages read. When the gateway
    /// cannot be reached at all, the answer is 502 with { code: "unreachable" }, which the pages
    /// take to mean that the computer is offline.
    /// </summary>
    public class GatewayApi
    {
        internal const string kGatewayBaseUrl = "https://api.bloomlibrary.org/v1/gateway";

        // The header in which the gateway looks for the Bloom Library login.
        internal const string kSessionTokenHeader = "X-Bloom-Session-Token";

        // The gateway's services that Bloom's pages may reach through here. Any other service
        // name is an unknown endpoint, so this cannot be used to reach anything else.
        private static readonly string[] kServices = { "pixabay" };

        // A search should take a second or two; one that takes longer than this is treated as the
        // gateway being out of reach.
        private static readonly TimeSpan kTimeout = TimeSpan.FromSeconds(30);

        private static readonly HttpClient s_httpClient = CreateHttpClient();

        private readonly BloomLibraryBookApiClient _client;
        private readonly HttpClient _httpClient;

        /// <summary>
        /// Created by autofac, which creates the one instance for the project.
        /// </summary>
        public GatewayApi(BloomLibraryBookApiClient client)
            : this(client, s_httpClient) { }

        /// <summary>
        /// Lets tests answer for the gateway.
        /// </summary>
        internal GatewayApi(BloomLibraryBookApiClient client, HttpClient httpClient)
        {
            _client = client;
            _httpClient = httpClient;
        }

        private static HttpClient CreateHttpClient()
        {
            var client = ImageGalleryApi.CreateHttpClient();
            client.Timeout = kTimeout;
            return client;
        }

        /// <summary>
        /// Register gateway/&lt;service&gt; for each service in kServices.
        /// </summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            foreach (var service in kServices)
            {
                apiHandler.RegisterAsyncEndpointHandler(
                    "gateway/" + service,
                    request => PassOnToGateway(request, service),
                    handleOnUiThread: false,
                    requiresSync: false
                );
            }
        }

        /// <summary>
        /// Send the request's query to the gateway's service, with the user's login when they are
        /// logged in, and reply with what the gateway answered.
        /// </summary>
        internal async Task PassOnToGateway(ApiRequest request, string service)
        {
            using var message = new HttpRequestMessage(
                HttpMethod.Get,
                GatewayUrl(request, service)
            );
            if (_client.LoggedIn)
                message.Headers.Add(kSessionTokenHeader, _client.SessionToken);
            HttpResponseMessage response;
            try
            {
                response = await _httpClient.SendAsync(message);
            }
            catch (Exception e) when (ImageGalleryApi.IsConnectionFailure(e))
            {
                request.FailedWithJson(HttpStatusCode.BadGateway, "{\"code\":\"unreachable\"}");
                return;
            }
            using (response)
            {
                var body = await response.Content.ReadAsStringAsync();
                if (response.IsSuccessStatusCode)
                    request.ReplyWithJson(body);
                else
                    request.FailedWithJson(response.StatusCode, body);
            }
        }

        // The gateway URL for the service, with the same query parameters as the request.
        private static string GatewayUrl(ApiRequest request, string service)
        {
            var parameters = request.Parameters;
            var query = string.Join(
                "&",
                parameters.AllKeys.SelectMany(key =>
                    parameters
                        .GetValues(key)
                        .Select(value =>
                            Uri.EscapeDataString(key) + "=" + Uri.EscapeDataString(value)
                        )
                )
            );
            return $"{kGatewayBaseUrl}/{service}?{query}";
        }
    }
}
