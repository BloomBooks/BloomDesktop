namespace Bloom.web
{
    /// <summary>
    /// Keeps a page click from undoing a later one (BL-17258). Page clicks wait for the API lock,
    /// which does not let requests through in the order they came, so two clicks made while
    /// something else held the lock can reach us newest first. A click made while a page is still
    /// loading now replaces that page, so acting on the older click second would end on the page
    /// the user clicked first. The front end stamps each click with the time it was made, and a
    /// click older than one already acted on is ignored. A click with no time (one from a test or
    /// other caller that does not say) is always acted on.
    /// </summary>
    internal class PageClickOrder
    {
        private double _newestClickTime = double.NegativeInfinity;

        /// <summary>
        /// True if the click made at <paramref name="clickTime"/> (milliseconds since 1970, as the
        /// browser's Date.now() gives it) should be acted on: it is not older than any click
        /// already acted on. Remembers it as the newest when it is.
        /// </summary>
        public bool IsNewest(double? clickTime)
        {
            if (clickTime == null)
                return true;
            if (clickTime < _newestClickTime)
                return false;
            _newestClickTime = clickTime.Value;
            return true;
        }
    }
}
