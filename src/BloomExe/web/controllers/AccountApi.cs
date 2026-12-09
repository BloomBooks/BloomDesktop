using System;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Properties;
using Bloom.TeamCollection;
using Bloom.WebLibraryIntegration;

namespace Bloom.web.controllers
{
    /// <summary>
    /// App-wide API for the Bloom Library login state. This is the single place the front end goes
    /// to find out whether the user is logged in to Bloom Library, and to log in or out. It is
    /// intentionally independent of any particular screen (e.g. the Publish-to-Web screen): the
    /// underlying login state lives in BloomLibraryBookApiClient, and this class just exposes it over
    /// the API and broadcasts changes via websocket so every screen can stay in sync.
    /// </summary>
    public class AccountApi : IDisposable
    {
        // This goes out with our messages and, on the client side (typescript), messages are filtered
        // down to the context that requested them.
        private const string kWebSocketContext = "account";
        private const string kWebSocketEventId_loginStateChanged = "loginStateChanged";

        private readonly BloomLibraryBookApiClient _client;
        private readonly BloomWebSocketServer _webSocketServer;
        private readonly AvatarCache _avatarCache;
        private readonly ITeamCollectionManager _tcManager;

        // Whether we still owe the user the "please sign in" invitation described in
        // HandleSignInInvitationNeeded. It is used up once the front end reports having shown the
        // dialog, so we invite the user at most once per Bloom run.
        private bool _signInInvitationStillOwed = true;

        /// <summary>
        /// Created by autofac, which creates the one instance and registers it with the server.
        /// Subscribes to the BloomLibraryBookApiClient's LoginDataChanged event so that every change
        /// to the login state (however it happens -- interactive login, logout, restoring a saved
        /// login at startup) gets broadcast to the front end.
        /// </summary>
        public AccountApi(
            BloomLibraryBookApiClient client,
            BloomWebSocketServer webSocketServer,
            AvatarCache avatarCache,
            ITeamCollectionManager tcManager
        )
        {
            _client = client;
            _webSocketServer = webSocketServer;
            _avatarCache = avatarCache;
            _tcManager = tcManager;
            _client.LoginDataChanged += OnLoginDataChanged;
        }

        // Fires whenever the login state changes (interactive login, logout, or a restored login at
        // startup); re-broadcasts the current state so every screen stays in sync.
        private void OnLoginDataChanged(object sender, EventArgs e)
        {
            BroadcastLoginState();
        }

        /// <summary>
        /// Register the account/* endpoints: status (GET), sessionToken (GET), login (POST),
        /// logout (POST), signInInvitationNeeded (GET), signInInvitationShown (POST).
        /// </summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler.RegisterEndpointHandler(
                "account/status",
                HandleStatus,
                handleOnUiThread: false
            );
            apiHandler.RegisterEndpointHandler(
                "account/sessionToken",
                HandleSessionToken,
                handleOnUiThread: false
            );
            apiHandler.RegisterEndpointHandler(
                "account/login",
                HandleLogin,
                handleOnUiThread: false
            );
            apiHandler.RegisterEndpointHandler(
                "account/logout",
                HandleLogout,
                handleOnUiThread: false
            );
            apiHandler.RegisterEndpointHandler(
                "account/signInInvitationNeeded",
                HandleSignInInvitationNeeded,
                handleOnUiThread: false
            );
            apiHandler.RegisterEndpointHandler(
                "account/signInInvitationShown",
                HandleSignInInvitationShown,
                handleOnUiThread: false
            );
        }

        // GET account/status: report whether we are logged in, and to whom (the email, or empty).
        private void HandleStatus(ApiRequest request)
        {
            request.ReplyWithJson(new { email = CurrentEmail });
        }

        /// <summary>
        /// GET account/sessionToken: the Parse session token of the current Bloom Library login, as
        /// plain text, or the empty string when nobody is logged in. The Image Chooser sends it to
        /// Bloom's Pixabay gateway, which uses it to tie each search to an account.
        ///
        /// The token is the user's whole Bloom Library credential, and Bloom's server lets any
        /// origin read its replies (see RequestInfo.AppendCorsHeaders). So this refuses a request
        /// from any page that is not Bloom's own; otherwise any web page open in the user's
        /// browser could read the token from localhost. For the same reason the token never goes
        /// out over the websocket, which any page can listen to: the front end asks here again
        /// when it hears loginStateChanged.
        /// </summary>
        internal void HandleSessionToken(ApiRequest request)
        {
            if (!IsFromBloomsOwnPage(request.Origin, request.FetchSite))
            {
                request.Failed(
                    System.Net.HttpStatusCode.Forbidden,
                    "Only Bloom's own pages may ask for the login token."
                );
                return;
            }
            request.ReplyWithText(_client.SessionToken ?? "");
        }

        /// <summary>
        /// Whether a request with these Origin and Sec-Fetch-Site headers came from one of Bloom's
        /// own pages. A browser sends no Origin with a GET from a page of the same origin, which is
        /// how Bloom's pages call this server. In development they may come from the Vite dev
        /// server instead, on another port of localhost. Every other web page sends its own origin,
        /// which is refused, as is the "null" origin of a sandboxed frame or a local file.
        /// However, a page can also load a URL with a plain script tag, which sends no Origin; for
        /// that, Chromium sends Sec-Fetch-Site "cross-site", which is refused too. (A page served
        /// from localhost on another port is "same-site", like the Vite dev server.)
        /// </summary>
        internal static bool IsFromBloomsOwnPage(string origin, string fetchSite)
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

        // POST account/login: launch the external-browser login (the browser calls us back at
        // external/login when it succeeds).
        private void HandleLogin(ApiRequest request)
        {
            BloomLibraryAuthentication.LogIn();
            request.PostSucceeded();
        }

        private void HandleLogout(ApiRequest request)
        {
            // Capture the email BEFORE logging out (Logout clears it) so we can drop this user's known
            // avatar photo from the cache, reverting them to Gravatar. Cached image files may remain;
            // that's harmless.
            var emailBeforeLogout = Settings.Default.WebUserId;
            _client.Logout();
            if (!string.IsNullOrEmpty(emailBeforeLogout))
                _avatarCache.RemoveKnownPhotoUrl(AvatarCache.Md5OfEmail(emailBeforeLogout));
            // The state-change broadcast happens via the LoginDataChanged event handler above.
            request.PostSucceeded();
        }

        /// <summary>
        /// GET account/signInInvitationNeeded: should the front end show the "Please sign in to Bloom"
        /// invitation? Team Collection members will need a BloomLibrary.org account as team
        /// collaboration moves to the web (BL-16692), so whenever they open a Team Collection while
        /// nobody is signed in, we invite them to sign in now. There is deliberately no "don't show
        /// this again" setting: they get the invitation each time they open the collection until they
        /// sign in.
        ///
        /// The front end asks (when the collection tab mounts) rather than us pushing a websocket
        /// event at startup, because the workspace page can finish loading well after the startup
        /// actions run -- especially in a Team Collection, whose sync comes first -- and a pushed
        /// event with nobody listening yet is simply lost.
        ///
        /// Asking does NOT use up the invitation; the front end reports back to
        /// HandleSignInInvitationShown once it has actually put the dialog on screen. Otherwise a
        /// page reload in the moment between the two would silently swallow the invitation for the
        /// rest of the run.
        /// </summary>
        private void HandleSignInInvitationNeeded(ApiRequest request)
        {
            request.ReplyWithJson(new { needed = SignInInvitationNeeded });
        }

        /// <summary>
        /// POST account/signInInvitationShown: the front end has shown the invitation, so this run
        /// has delivered it. We remember that here rather than in the front end because the
        /// collection tab is unmounted whenever the user visits the Edit or Publish tab, which would
        /// lose any memory it kept -- and coming back to the collection tab is not opening the
        /// collection again, so it must not bring the dialog back.
        /// </summary>
        private void HandleSignInInvitationShown(ApiRequest request)
        {
            NoteSignInInvitationShown();
            request.PostSucceeded();
        }

        /// <summary>
        /// Whether the user should be invited to sign in right now. See
        /// HandleSignInInvitationNeeded, whose answer this is.
        /// </summary>
        internal bool SignInInvitationNeeded =>
            _signInInvitationStillOwed
            // Only members of a team need an account. A disconnected or disabled Team Collection
            // still counts: the user is part of a team, and signing in is what gets them ready.
            && _tcManager.CurrentCollectionEvenIfDisconnected != null
            && !_client.LoggedIn
            // An automated run has nobody to dismiss a modal dialog, and this one would sit on
            // top of the collection tab for the whole run.
            && !Program.RunningE2eTests;

        /// <summary>
        /// Record that this run's invitation has been delivered. Called when the front end reports
        /// it showed the dialog (and directly by tests).
        /// </summary>
        internal void NoteSignInInvitationShown()
        {
            _signInInvitationStillOwed = false;
        }

        // The email of the logged-in user, or empty when not logged in.
        private string CurrentEmail => _client.LoggedIn ? Settings.Default.WebUserId : "";

        /// <summary>
        /// Called once at startup (from ProjectContext, after this API's endpoints are registered) to
        /// restore a previously-saved login, if there is one for the current upload destination.
        /// If a login is restored, the LoginDataChanged event fires and broadcasts the new state to
        /// any UI that is already listening. Afterward, kicks off (fire-and-forget) a background
        /// validation of the restored token, in case it has since been revoked.
        /// </summary>
        public void RestoreSavedLoginIfAny()
        {
            if (_client.TryRestoreSavedLogin(BookUpload.Destination))
            {
                Task.Run(() => _client.ValidateTokenAsync());
            }
        }

        // Send the current login state to the front end over the "account" websocket context so every
        // screen listening for it updates.
        private void BroadcastLoginState()
        {
            dynamic bundle = new DynamicJson();
            bundle.email = CurrentEmail;
            _webSocketServer.SendBundle(
                kWebSocketContext,
                kWebSocketEventId_loginStateChanged,
                bundle
            );
        }

        /// <summary>
        /// Unsubscribe from the client's event so this instance doesn't leak a subscription onto a
        /// singleton that will outlive it (the project scope disposes IDisposable singletons it
        /// created, which is when this runs).
        /// </summary>
        public void Dispose()
        {
            _client.LoginDataChanged -= OnLoginDataChanged;
        }
    }
}
