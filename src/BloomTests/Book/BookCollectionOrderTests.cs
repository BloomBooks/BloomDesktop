using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.Book;
using Bloom.Collection;
using NUnit.Framework;

namespace BloomTests.Book
{
    /// <summary>
    /// Tests of the order of a BookCollection's list, which needs no collection on disk (unlike
    /// BookCollectionTests, whose setup makes one).
    /// </summary>
    [TestFixture]
    public class BookCollectionOrderTests
    {
        [Test]
        public void AddBookInfo_NewBookSortsBeforeOthers_IsInSortedPlaceWhenCollectionChangedFires()
        {
            // The Collections tab redraws its tiles from the list when CollectionChanged fires, so a
            // new book (CollectionModel.CreateFromSourceBook) must already be in its sorted place
            // then; otherwise its tile shows last and later jumps under the pointer (BL-17682).
            var infoB = new BookInfo("Collection/Book B", true);
            var infoC = new BookInfo("Collection/Book C", true);
            var infoNew = new BookInfo("Collection/Book A", true);
            var state = new List<BookInfo>(new[] { infoB, infoC });
            var collection = new BookCollection(state);
            List<string> orderWhenChanged = null;
            collection.CollectionChanged += (sender, args) =>
                orderWhenChanged = state.Select(i => Path.GetFileName(i.FolderPath)).ToList();

            collection.AddBookInfo(infoNew);

            Assert.That(
                orderWhenChanged,
                Is.EqualTo(new[] { "Book A", "Book B", "Book C" }),
                "the new book should be in its sorted place when the Collections tab is told to redraw"
            );
        }
    }
}
