using Bloom.Book;
using Bloom.Edit;
using Bloom.ExternalPrograms;
using Bloom.Workspace;
using Moq;
using NUnit.Framework;

namespace BloomTests.ExternalPrograms
{
    [TestFixture]
    public class BloomUIStateTests
    {
        [Test]
        public void PageId_IsThatOfAPageOfTheSelectedBook_InTheEditTab()
        {
            var tab = new WorkspaceTabSelection { ActiveTab = WorkspaceTab.edit };
            var pages = new PageSelection();
            var books = new Mock<BookSelection>();
            var state = new BloomUIState(tab, pages, books.Object);
            var earlierBook = new Bloom.Book.Book();
            var newBook = new Bloom.Book.Book();
            books.Setup(b => b.CurrentSelection).Returns(earlierBook);
            Assert.That(state.PageId, Is.Null, "no page yet");
            pages.SelectPage(MakePage("earlier", earlierBook));
            Assert.That(state.PageId, Is.EqualTo("earlier"));

            books.Setup(b => b.CurrentSelection).Returns(newBook);
            Assert.That(state.PageId, Is.Null, "the page is still that of the earlier book");

            pages.SelectPage(MakePage("new", newBook));
            Assert.That(state.PageId, Is.EqualTo("new"));
            tab.ActiveTab = WorkspaceTab.collection;
            Assert.That(state.PageId, Is.Null, "the Edit tab is not showing");
        }

        private static IPage MakePage(string id, Bloom.Book.Book book) =>
            Mock.Of<IPage>(page => page.Id == id && page.Book == book);
    }
}
