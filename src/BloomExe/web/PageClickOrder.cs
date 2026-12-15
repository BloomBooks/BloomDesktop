namespace Bloom.web
{
    /// <summary>
    /// Keeps a page click from undoing a later one (BL-17258). Page clicks wait for the API lock,
    /// which does not let requests through in the order they came, so two clicks made while
    /// something else held the lock can reach us newest first. A click made while a page is still
    /// loading replaces that page, so acting on the older click second would end on the page the
    /// user clicked first. The front end numbers each click in the order it was made (see
    /// numberPageClick in workspaceFrames.ts), and a click numbered below one already acted on is
    /// ignored. The numbers count within one session, the workspace document that numbered them;
    /// a click from another session (the workspace was reloaded) starts the comparison afresh. A
    /// click with no number (one from a test or other caller that does not say) is always acted on.
    /// </summary>
    internal class PageClickOrder
    {
        private string _session;
        private int _newestClickNumber;

        /// <summary>
        /// True if the click numbered <paramref name="clickNumber"/> in
        /// <paramref name="session"/> should be acted on: no later click of that session has been.
        /// Remembers it as the newest when it is.
        /// </summary>
        public bool IsNewest(string session, int? clickNumber)
        {
            if (clickNumber == null)
                return true;
            if (session == _session && clickNumber < _newestClickNumber)
                return false;
            _session = session;
            _newestClickNumber = clickNumber.Value;
            return true;
        }
    }
}
