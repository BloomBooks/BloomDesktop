using Bloom.Workspace;
using NUnit.Framework;

namespace BloomTests.Workspace
{
    [TestFixture]
    public class WorkspaceTabSelectionTests
    {
        [Test]
        public void Path_NothingOpenWithinTab_IsTheTab()
        {
            var selection = new WorkspaceTabSelection { ActiveTab = WorkspaceTab.edit };
            Assert.That(selection.Path, Is.EqualTo("edit"));
        }

        [Test]
        public void Path_PublishToolOpen_NamesTabAndTool()
        {
            var selection = new WorkspaceTabSelection { ActiveTab = WorkspaceTab.publish };
            selection.PathInTab = "epub";
            Assert.That(selection.Path, Is.EqualTo("publish/epub"));
        }

        [Test]
        public void ActiveTab_Changed_ForgetsWhereUserWasInTheOldTab()
        {
            var selection = new WorkspaceTabSelection { ActiveTab = WorkspaceTab.publish };
            selection.PathInTab = "epub";

            selection.ActiveTab = WorkspaceTab.collection;
            Assert.That(selection.Path, Is.EqualTo("collection"));

            selection.ActiveTab = WorkspaceTab.publish;
            Assert.That(selection.Path, Is.EqualTo("publish"));
        }

        [Test]
        public void Path_PublishToolNamedAfterTheUserLeftTheTab_IsTheTab()
        {
            var selection = new WorkspaceTabSelection { ActiveTab = WorkspaceTab.publish };
            selection.ActiveTab = WorkspaceTab.collection;
            selection.PathInTab = "epub";
            Assert.That(selection.Path, Is.EqualTo("collection"));

            selection.ActiveTab = WorkspaceTab.publish;
            Assert.That(selection.Path, Is.EqualTo("publish"));
        }
    }
}
