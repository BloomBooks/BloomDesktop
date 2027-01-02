using System;
using Bloom;
using Bloom.CollectionTab;
using Bloom.web.controllers;
using BloomTests.MiscUI;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    [TestFixture]
    public class BookCommandsApiTests
    {
        /// <summary>
        /// The Collections tab asks bookCommand/enhanceLabel for each book on the server thread,
        /// often while the splash screen or a dialog closes on the UI thread. Looking for the
        /// main window then must not throw "Collection was modified" (BL-17654).
        /// </summary>
        [Test]
        public void RequestButtonLabelUpdate_FormsOpenAndCloseOnAnotherThread_DoesNotThrow()
        {
            var collectionModel = new CollectionModel(
                null,
                null,
                null,
                null,
                null,
                null,
                new CreateFromSourceBookCommand(),
                null,
                null,
                null,
                null,
                null,
                null,
                null
            );
            var churn = new FormChurn();
            var requests = 0;
            int formsOpenedBeforeRequests;
            try
            {
                churn.WaitUntilFormsOpen();
                formsOpenedBeforeRequests = churn.FormsOpened;
                // Go on until enough requests have met enough forms opening and closing.
                var giveUpAt = DateTime.UtcNow.AddSeconds(10);
                while (
                    (requests <= 100 || churn.FormsOpened - formsOpenedBeforeRequests <= 100)
                    && DateTime.UtcNow < giveUpAt
                )
                {
                    // A new BookCommandsApi has no label waiting, so each call looks for the
                    // main window to subscribe to Application.Idle on.
                    var api = new BookCommandsApi(collectionModel, null, null, null);
                    api.RequestButtonLabelUpdate("collection", "book" + requests);
                    requests++;
                }
            }
            finally
            {
                churn.Stop();
            }
            churn.AssertStoppedCleanly();
            Assert.That(requests, Is.GreaterThan(100), "too few requests to meet the race");
            Assert.That(
                churn.FormsOpened - formsOpenedBeforeRequests,
                Is.GreaterThan(100),
                "too few forms opened and closed during the requests to meet the race"
            );
        }
    }
}
