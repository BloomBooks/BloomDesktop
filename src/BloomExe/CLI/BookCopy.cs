using System;
using System.IO;
using System.Linq;
using Bloom.Book;
using SIL.IO;

namespace Bloom.CLI
{
    /// <summary>
    /// Temporary copies of a book, for a command that works on one so as to leave the book alone.
    /// </summary>
    internal static class BookCopy
    {
        /// <summary>
        /// Copy a book into <paramref name="destination"/>, in a copy of its collection's own files: its
        /// settings, and any style sheet that all its books use. (Without TeamCollectionLink.txt, so the
        /// copy is not in a Team Collection.) Returns the folder of the copy.
        /// </summary>
        /// <param name="foldersToSkip">the names of folders of the book to leave out</param>
        public static string WithItsCollection(
            string bookFolder,
            string settingsPath,
            string destination,
            out string settingsCopy,
            params string[] foldersToSkip
        )
        {
            var collectionCopy = Path.Combine(destination, "collection");
            Directory.CreateDirectory(collectionCopy);
            foreach (
                var file in Directory.EnumerateFiles(Path.GetDirectoryName(settingsPath), "*.css")
            )
                RobustFile.Copy(file, Path.Combine(collectionCopy, Path.GetFileName(file)));
            settingsCopy = Path.Combine(collectionCopy, Path.GetFileName(settingsPath));
            RobustFile.Copy(settingsPath, settingsCopy);

            var bookCopy = Path.Combine(collectionCopy, Path.GetFileName(bookFolder));
            Directory.CreateDirectory(bookCopy);
            foreach (var file in Directory.EnumerateFiles(bookFolder))
                RobustFile.Copy(file, Path.Combine(bookCopy, Path.GetFileName(file)));
            foreach (var folder in Directory.EnumerateDirectories(bookFolder))
            {
                var name = Path.GetFileName(folder);
                if (!foldersToSkip.Contains(name, StringComparer.OrdinalIgnoreCase))
                    BookStorage.CopyDirectory(folder, Path.Combine(bookCopy, name));
            }
            return bookCopy;
        }
    }
}
