using System;
using System.Threading;
using Bloom.Utils;

namespace Bloom.Api
{
    /// <summary>
    /// Counts how many times a collection has closed, so that work that waits for the UI thread can
    /// tell, when its turn comes, whether the collection that it belongs to has closed meanwhile.
    /// </summary>
    internal static class CollectionClosings
    {
        private static int s_count;

        /// <summary>
        /// How many times a collection has closed since Bloom started. Read it before queuing work
        /// for the UI thread, and pass it to <see cref="CollectionClosedSince"/> when the work comes
        /// up, so that work belonging to a collection that has closed since is dropped rather than
        /// run against a disposed project.
        /// </summary>
        internal static int Count => Volatile.Read(ref s_count);

        /// <summary>
        /// True if a collection has closed since <paramref name="closingCount"/> was read from
        /// <see cref="Count"/>.
        /// </summary>
        internal static bool CollectionClosedSince(int closingCount) => closingCount != Count;

        /// <summary>
        /// Record that a collection has closed. Only BloomApiHandler.ClearProjectLevelHandlers calls
        /// this.
        /// </summary>
        internal static void RecordClosing()
        {
            Interlocked.Increment(ref s_count);
        }

        /// <summary>
        /// Run <paramref name="action"/> on the UI thread and wait for it to finish, unless a
        /// collection has closed since <paramref name="closingCount"/> was read from
        /// <see cref="Count"/>. In that case the action does not run, because it would
        /// work on a project that has been disposed, and this method throws. The count is compared
        /// when the action's turn comes, so a collection that closes while the caller waits for the
        /// UI thread counts too. An exception that the action throws reaches the caller.
        /// </summary>
        /// <exception cref="InvalidOperationException">A collection has closed since.</exception>
        internal static void InvokeUnlessCollectionClosedSince(int closingCount, Action action)
        {
            UiThread.Current.Invoke(() =>
            {
                if (CollectionClosedSince(closingCount))
                    throw new InvalidOperationException(
                        "Bloom did not finish this, because the collection was closed."
                    );
                action();
            });
        }
    }
}
