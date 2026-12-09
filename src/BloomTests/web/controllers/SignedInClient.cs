using Bloom.WebLibraryIntegration;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// A Bloom Library client that reports being signed in with the given session token, without
    /// touching the real login settings (which live in the developer's persisted configuration).
    /// The session token is all BloomLibraryBookApiClient.LoggedIn looks at.
    /// </summary>
    internal class SignedInClient : BloomLibraryBookApiClient
    {
        public SignedInClient(string sessionToken)
        {
            _authenticationToken = sessionToken;
        }
    }
}
