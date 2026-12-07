// The toolbar of a selected picture when the Edit tab shows all the pages of the book (BL-17153).
//
// The toolbar is drawn over the page but is not part of it: Bloom places it where the picture is
// when the picture is selected, below it, or above it when there is no room below in the window.
// With all the pages showing, laying the other pages out moves the page being edited within the
// view, and Bloom must place the toolbar again after that, or it is left where the picture used to
// be (BL-17153). A zoom change is the move this test makes: the other pages are laid out again at
// the new size and the page is scrolled back to where it was, after Bloom's own realignment for
// the zoom, so without the fix the toolbar ends up out of sight. Scrolling must also move the
// toolbar to whichever side of the picture has room for it.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    expectCanvasElementToolbarShownBesideElement,
    scrollSelectedCanvasElementTo,
} from "../helpers/canvasElements";
import {
    chooseImageFile,
    fixtureImagePath,
    selectImage,
} from "../helpers/images";
import { choosePageView } from "../helpers/pageView";
import { getZoom, setZoom } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "all-pages-picture-toolbar", languages: ["en"] },
});

test("a selected picture keeps its toolbar in sight beside it when All Pages is shown, when the zoom changes and when the view scrolls [Test Case ID 865]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image");
    await addPage(page, "Just Text");
    const [picturePage] = await getContentPages(page);
    await goToPage(page, picturePage.id);
    await choosePageView(page, "one");
    await chooseImageFile(page, fixtureImagePath("bird.png"));
    await selectImage(page);
    await expectCanvasElementToolbarShownBesideElement(
        page,
        "test setup: with one page showing",
    );

    // THE ACTION UNDER TEST: show all the pages with the picture selected, then zoom in.
    await choosePageView(page, "all");
    await expectCanvasElementToolbarShownBesideElement(
        page,
        "After All Pages was shown",
    );
    const zoom = await getZoom(page);
    const largerZoom = Math.min(zoom.zoom + 50, zoom.maxZoom);
    expect(
        largerZoom,
        "test setup: the zoom should be able to grow",
    ).toBeGreaterThan(zoom.zoom);
    await setZoom(page, largerZoom);
    await expectCanvasElementToolbarShownBesideElement(
        page,
        `After zooming from ${zoom.zoom}% to ${largerZoom}% with all the pages showing`,
    );

    // Scrolling the picture to the bottom of the view leaves no room below it, so the toolbar has
    // to move above it; scrolling it back to the middle makes room below again.
    await scrollSelectedCanvasElementTo(page, "bottom");
    await expectCanvasElementToolbarShownBesideElement(
        page,
        "After scrolling the picture to the bottom of the view",
    );
    await scrollSelectedCanvasElementTo(page, "middle");
    await expectCanvasElementToolbarShownBesideElement(
        page,
        "After scrolling the picture back to the middle of the view",
    );
    await setZoom(page, zoom.zoom);
});
