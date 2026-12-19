using System.IO;
using System.Linq;
using Bloom.Api;
using Bloom.Book;
using Bloom.Edit;
using SIL.IO;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// Handles Api requests for the toolbox itself.
    /// </summary>
    public class ToolboxApi
    {
        private readonly BookSelection _bookSelection;

        /// <summary>
        /// Set by the EditingView, as for the other APIs that need it.
        /// </summary>
        public EditingModel Model { get; set; }

        // Called by autofac, which creates the one instance and registers it with the server.
        public ToolboxApi(BookSelection _bookSelection)
        {
            this._bookSelection = _bookSelection;
        }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // On the UI thread, behind the API lock, like the toolbox/leveled and
            // toolbox/decodable handlers below, so this answer is ordered with their changes.
            apiHandler.RegisterEndpointHandler(
                "toolbox/bookToolState",
                HandleBookToolStateRequest,
                true
            );
            apiHandler.RegisterEndpointHandler("toolbox/fileExists", HandleFileExistsRequest, true);
            apiHandler.RegisterBooleanEndpointHandler(
                "toolbox/decodable",
                null,
                (request, b) =>
                {
                    CurrentBook.SetIsDecodable(b);
                    // That changed the book's body, outside the page, so the page's own save
                    // would not write it.
                    Model.NoteBookChangedOutsideThePage();
                },
                true
            );
            apiHandler.RegisterBooleanEndpointHandler(
                "toolbox/leveled",
                null,
                (request, b) =>
                {
                    CurrentBook.SetIsLeveled(b);
                    // That changed the book's body, outside the page, so the page's own save
                    // would not write it.
                    Model.NoteBookChangedOutsideThePage();
                },
                true
            );
        }

        private Bloom.Book.Book CurrentBook => _bookSelection.CurrentSelection;

        /// <summary>
        /// What the toolbox needs to know about the book when it loads: the tools the book has
        /// enabled, and whether the book is a leveled reader and a decodable reader. The toolbox
        /// asks once, when it loads, and Bloom loads the toolbox afresh for each visit to the
        /// Edit tab; after that, only the reader tools' switches change the two reader facts.
        /// </summary>
        public void HandleBookToolStateRequest(ApiRequest request)
        {
            var book = CurrentBook;
            // CurrentBook can legitimately be null for this call (BL-16017)
            request.ReplyWithJson(
                new
                {
                    enabledTools = book?.BookInfo?.Tools?.Where(t => t.Enabled)
                        .Select(t => t.ToolId)
                        .ToArray() ?? new string[0],
                    isLeveledReader = book?.IsLeveledReader ?? false,
                    isDecodableReader = book?.IsDecodableReader ?? false,
                }
            );
        }

        public void HandleFileExistsRequest(ApiRequest request)
        {
            var fileName = request.RequiredParam("filename");
            var folderPath = CurrentBook?.FolderPath;
            if (folderPath == null)
            {
                request.ReplyWithText("false");
            }
            else
            {
                var path = Path.Combine(folderPath, fileName);
                request.ReplyWithText(RobustFile.Exists(path) ? "true" : "false");
            }
        }
    }
}
