using System;
using System.Collections.Generic;
using System.Linq;
using Bloom.Api;
using Bloom.Collection;
using SIL.Progress;

namespace Bloom.Book
{
    public class BookSelection
    {
        private Book _currentSelection;

        // Both of these are raised when the selected book changes, but the HighPriority subscribers
        // are notified first.
        public event EventHandler<BookSelectionChangedEventArgs> SelectionChanged;
        public event EventHandler<BookSelectionChangedEventArgs> SelectionChangedHighPriority;

        // The handlers of the two events above that belong to the whole run of Bloom rather than to
        // one opening of a collection. Empty until RecordApplicationLevelSubscribers is called.
        private HashSet<Delegate> _applicationLevelSubscribers = new HashSet<Delegate>();

        /// <summary>
        /// Mark every handler now subscribed to SelectionChanged or SelectionChangedHighPriority as
        /// application-level, so that ClearProjectLevelSubscribers leaves it alone. This object lasts
        /// for Bloom's whole run; ApplicationContainer calls this once its own objects have
        /// subscribed. (BL-17439)
        /// </summary>
        public void RecordApplicationLevelSubscribers()
        {
            _applicationLevelSubscribers = new HashSet<Delegate>(
                (SelectionChanged?.GetInvocationList() ?? Array.Empty<Delegate>()).Concat(
                    SelectionChangedHighPriority?.GetInvocationList() ?? Array.Empty<Delegate>()
                )
            );
        }

        /// <summary>
        /// Remove every handler that RecordApplicationLevelSubscribers did not record. A collection
        /// closing calls this, so that objects which belonged to that collection, and did not
        /// unsubscribe, stop reacting to book selection after the workspace reopens. (BL-17439)
        /// </summary>
        public void ClearProjectLevelSubscribers()
        {
            SelectionChanged = KeepOnlyApplicationLevelSubscribers(SelectionChanged);
            SelectionChangedHighPriority = KeepOnlyApplicationLevelSubscribers(
                SelectionChangedHighPriority
            );
        }

        /// <summary>
        /// True if anything is subscribed to SelectionChanged.
        /// </summary>
        internal bool HasSelectionChangedSubscribers => SelectionChanged != null;

        /// <summary>
        /// The handlers in current that RecordApplicationLevelSubscribers recorded, in current's order.
        /// </summary>
        private EventHandler<BookSelectionChangedEventArgs> KeepOnlyApplicationLevelSubscribers(
            EventHandler<BookSelectionChangedEventArgs> current
        )
        {
            if (current == null)
                return null;
            return (EventHandler<BookSelectionChangedEventArgs>)
                Delegate.Combine(
                    current
                        .GetInvocationList()
                        .Where(_applicationLevelSubscribers.Contains)
                        .ToArray()
                );
        }

        /// <summary>
        /// Make this the selected book, and notify subscribers.
        /// </summary>
        /// <remarks>
        /// Deliberately has no other side effects outside this object. In particular, it does NOT
        /// remember the book for the next launch: that is WorkspaceView's job (see
        /// PersistSelectedBookPath there), because only a selection made in the running UI, of a
        /// book we could actually restore, is worth persisting. This method used to write
        /// Settings.Default.CurrentBookPath itself, which meant every caller wrote global settings
        /// whether that made sense or not (BL-16660). Please don't put it back.
        /// </remarks>
        public void SelectBook(Book book, bool aboutToEdit = false)
        {
            if (_currentSelection == book)
                return;
            // If the previously selected book has a pending "Created" history event, record it now
            // before we switch away. This gives the event the book's final title (whatever the user
            // typed while editing – or empty if they didn't type anything).
            _currentSelection?.RecordPendingCreatedHistoryEvent();

            // We don't need to reload the collection just because we make changes bringing the book up to date.
            if (book != null)
                BookCollection.TemporariliyIgnoreChangesToFolder(book.FolderPath);

            // The bookdata null test prevents doing this on books not sufficiently initialized to
            // BringUpToDate, typically only in unit tests.
            if (book != null && book.BookData != null && book.IsSaveable)
            {
                book.EnsureUpToDate();
            }

            _currentSelection = book;

            InvokeSelectionChanged(aboutToEdit);
        }

        public void ClearSelectionWithoutNotifications()
        {
            _currentSelection = null;
        }

        // virtual for mocking
        public virtual Book CurrentSelection
        {
            get { return _currentSelection; }
        }

        public void InvokeSelectionChanged(bool aboutToEdit)
        {
            var args = new BookSelectionChangedEventArgs() { AboutToEdit = aboutToEdit };
            SelectionChangedHighPriority?.Invoke(this, args);
            SelectionChanged?.Invoke(this, args);
        }
    }
}
