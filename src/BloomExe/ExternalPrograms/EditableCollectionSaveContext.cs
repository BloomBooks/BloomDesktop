using Bloom.Book;

namespace Bloom.ExternalPrograms
{
    /// <summary>
    /// Implementation of ISaveContext for TheOneEditableCollection when it is not a Team Collection:
    /// changes can be saved unless an AI is changing the book's files.
    /// </summary>
    class EditableCollectionSaveContext : ISaveContext
    {
        public static readonly EditableCollectionSaveContext Singleton =
            new EditableCollectionSaveContext();

        /// <inheritdoc />
        public bool CanSaveChanges(BookInfo info) =>
            BookLocks.Current?.IsLocked(info.FolderPath) != true;

        /// <inheritdoc />
        public bool CanChangeBookInstanceId(BookInfo info) => true;
    }
}
