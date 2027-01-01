using System.Collections.Generic;
using System.Linq;
using Bloom.Book;
using Bloom.SafeXml;
using Newtonsoft.Json.Linq;

namespace Bloom.Edit
{
    /// <summary>
    /// What Copy Page or Copy Game has copied, for Paste Page or Paste Game: one page, or all the pages of a game with the
    /// game itself. It stays as it was when it was copied, whatever happens to the originals after that.
    /// </summary>
    public class CopiedPages
    {
        private readonly List<SafeXmlElement> _pageDivs;
        private readonly string _pathOfBook;

        /// <summary>The game, when the whole of it was copied. Null for one page.</summary>
        public JObject Game { get; }

        /// <param name="pages">Pages of one book, in order</param>
        /// <param name="game">The game that they are all the pages of, or null for Copy Page</param>
        public CopiedPages(IReadOnlyList<IPage> pages, JObject game = null)
        {
            // Clone, so that if the user changes the page after doing the copy, when they paste
            // they get the page as it was, not as it is now.
            _pageDivs = pages
                .Select(page => (SafeXmlElement)page.GetDivNodeForThisPage().CloneNode(true))
                .ToList();
            _pathOfBook = pages[0].Book.GetPathHtmlFile();
            Game = game;
        }

        /// <summary>The copied pages, to be inserted into this book.</summary>
        public List<IPage> GetPagesToInsert(Book.Book destination, ITemplateFinder bookFinder)
        {
            var templateBook = destination; // default is to assume it's from the same book
            bool fromAnotherBook = templateBook.GetPathHtmlFile() != _pathOfBook;
            if (fromAnotherBook)
            {
                // Copying from some other book. We need an actual book object, just like when we insert a page from a template,
                // at least in order to properly copy any images and styles used on the page that are not in the
                // destination book.
                // If for some reason (since renamed?) we can't get it, just do the best we can...images and styles may
                // not be right, but we can still paste the content of the page.
                templateBook =
                    bookFinder.FindAndCreateTemplateBookByFullPath(_pathOfBook) ?? templateBook;
            }
            return _pageDivs
                .Select(div => (IPage)new Page(templateBook, div, "not used", "not used", x => div))
                .ToList();
        }
    }
}
