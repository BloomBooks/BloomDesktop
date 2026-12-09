using Bloom.WebLibraryIntegration;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// A Bloom Library client that reports being signed in with the given session token, without
    /// touching the real login settings (which live in the developer's persisted configuration).
    /// The session token is all BloomLibraryBookApiClient.LoggedIn looks at. useSandbox says
    /// whether the login is to the sandbox Bloom Library.
    /// </summary>
    internal class SignedInClient : BloomLibraryBookApiClient
    {
        private readonly bool _useSandbox;

        public SignedInClient(string sessionToken, bool useSandbox = false)
        {
            _authenticationToken = sessionToken;
            _useSandbox = useSandbox;
        }

        internal override bool UsesSandbox => _useSandbox;
    }
}
