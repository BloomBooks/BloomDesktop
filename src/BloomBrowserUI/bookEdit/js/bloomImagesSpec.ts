import { describe, expect, it } from "vitest";
import {
    getDisplayNameFromImageUrl,
    getImageFromCanvasElement,
    getImageTransparencyMode,
    isOverlayOnBackgroundImage,
    isBrandingImage,
    normalizeCoverImageDesignation,
    refreshImgTransparentParam,
    restoreCoverImageDesignation,
    refreshTransparencyIfBackgroundImage,
} from "./bloomImages";
import { getOwnCanvasElementContent } from "../toolbox/canvas/canvasElementDomUtils";

// The markup here mirrors what a real custom cover has: every picture that belongs to the book
// sits in a bloom-imageContainer inside a canvas element, while branding markup is dropped into
// a canvas element of its own without a container. That difference is what tells the book's own
// pictures apart from the branding (BL-16776), so the tests have to carry it.
function makeCustomCover(innerHtml: string): HTMLElement {
    const page = document.createElement("div");
    page.className = "bloom-page bloom-customLayout outsideFrontCover";
    page.innerHTML = `<div class="bloom-canvas">${innerHtml}</div>`;
    return page;
}

function picture(id: string, src: string, extraClasses = ""): string {
    return `
        <div class="bloom-canvas-element ${extraClasses}">
            <div class="bloom-imageContainer"><img id="${id}" src="${src}" /></div>
        </div>`;
}

describe("normalizeCoverImageDesignation", () => {
    it("marks a newly changed real image on a custom outside front cover", () => {
        const page = makeCustomCover(
            picture("first", "placeHolder.png") +
                picture("second", "cover.png"),
        );

        normalizeCoverImageDesignation(page);

        const second = page.querySelector("#second") as HTMLElement;
        expect(second.getAttribute("data-book")).toBe("coverImage");
    });

    it("moves the marker from a placeholder to a real remaining image", () => {
        const page = makeCustomCover(
            picture("placeholder", "placeHolder.png") +
                picture("real", "real-cover.png"),
        );
        (page.querySelector("#placeholder") as HTMLElement).setAttribute(
            "data-book",
            "coverImage",
        );

        normalizeCoverImageDesignation(page);

        const placeholder = page.querySelector("#placeholder") as HTMLElement;
        const real = page.querySelector("#real") as HTMLElement;
        expect(placeholder.hasAttribute("data-book")).toBe(false);
        expect(real.getAttribute("data-book")).toBe("coverImage");
    });

    it("does not create a new placeholder marker when no real images remain", () => {
        const page = makeCustomCover(
            picture("first", "placeHolder.png") +
                picture("second", "placeHolder.png"),
        );

        normalizeCoverImageDesignation(page);

        expect(page.querySelector('[data-book="coverImage"]')).toBeNull();
    });

    it("keeps an existing real cover image", () => {
        const page = makeCustomCover(
            picture("existing", "existing.png") +
                picture("preferred", "preferred.png"),
        );
        (page.querySelector("#existing") as HTMLElement).setAttribute(
            "data-book",
            "coverImage",
        );

        normalizeCoverImageDesignation(page);

        const existing = page.querySelector("#existing") as HTMLElement;
        const preferred = page.querySelector("#preferred") as HTMLElement;
        expect(existing.getAttribute("data-book")).toBe("coverImage");
        expect(preferred.hasAttribute("data-book")).toBe(false);
    });

    it("prefers a non-placeholder background image over another designated image", () => {
        const page = makeCustomCover(
            picture("background", "background.png", "bloom-backgroundImage") +
                picture("existing", "existing.png"),
        );
        (page.querySelector("#existing") as HTMLElement).setAttribute(
            "data-book",
            "coverImage",
        );

        normalizeCoverImageDesignation(page);

        const background = page.querySelector("#background") as HTMLElement;
        const existing = page.querySelector("#existing") as HTMLElement;
        expect(background.getAttribute("data-book")).toBe("coverImage");
        expect(existing.hasAttribute("data-book")).toBe(false);
    });

    // The old shape: a background image sitting straight inside the bloom-canvas, not yet
    // converted to a canvas element with an image container. It is one of the book's own pictures,
    // so it must still be eligible -- otherwise normalizing would strip the mark off a legacy
    // cover instead of keeping it.
    it("counts a background image sitting directly in the bloom-canvas", () => {
        const page = document.createElement("div");
        page.className = "bloom-page bloom-customLayout outsideFrontCover";
        page.innerHTML = `
            <div class="bloom-canvas">
                <img id="old-style" src="the-cover.jpg" data-book="coverImage" />
            </div>`;

        normalizeCoverImageDesignation(page);

        const old = page.querySelector("#old-style") as HTMLElement;
        expect(old.getAttribute("data-book")).toBe("coverImage");
    });

    // The reported case: a branded cover whose own picture is still the placeholder. The branding
    // logo is a real image and comes first on the page, so before BL-16776 it was designated as
    // the book's cover image and saved that way.
    it("never designates a branding image as the cover image", () => {
        const page = makeCustomCover(
            picture("cover", "placeHolder.png", "bloom-backgroundImage") +
                `<div class="bloom-canvas-element">
                    <div data-book="cover-branding-bottom-html">
                        <img id="logo" class="branding" src="Little-Zebra.png" />
                    </div>
                </div>`,
        );

        normalizeCoverImageDesignation(page);

        const logo = page.querySelector("#logo") as HTMLElement;
        expect(logo.hasAttribute("data-book")).toBe(false);
    });

    // Books saved while the bug was live carry the bad mark on disk. Opening the cover has to put
    // it back rather than leaving the branding logo as the book's cover image forever.
    it("heals a cover already saved with the branding image marked", () => {
        const page = makeCustomCover(
            picture("cover", "placeHolder.png", "bloom-backgroundImage") +
                `<div class="bloom-canvas-element">
                    <div data-book="cover-branding-bottom-html">
                        <img id="logo" class="branding" src="Little-Zebra.png"
                             data-book="coverImage" />
                    </div>
                </div>`,
        );

        // Sanity check: the page really does start out mis-marked, which is the point of the test.
        expect(
            (page.querySelector("#logo") as HTMLElement).getAttribute(
                "data-book",
            ),
        ).toBe("coverImage");

        normalizeCoverImageDesignation(page);

        const logo = page.querySelector("#logo") as HTMLElement;
        const cover = page.querySelector("#cover") as HTMLElement;
        expect(logo.hasAttribute("data-book")).toBe(false);
        expect(cover.getAttribute("data-book")).toBe("coverImage");
    });
});

describe("restoreCoverImageDesignation", () => {
    // A cover on which an undo has just put the picture "restored" back, still with the mark it
    // had when it was taken off. `stayed` is the picture that was on the page all along.
    function coverWithRestoredPicture(stayedSrc: string): {
        page: HTMLElement;
        restored: HTMLElement;
        stayed: HTMLElement;
    } {
        const page = makeCustomCover(
            picture("stayed", stayedSrc) + picture("restored", "restored.png"),
        );
        const restored = page
            .querySelector("#restored")!
            .closest(".bloom-canvas-element") as HTMLElement;
        restored.querySelector("img")!.setAttribute("data-book", "coverImage");
        const stayed = page.querySelector("#stayed") as HTMLElement;
        return { page, restored, stayed };
    }
    const marked = (page: HTMLElement) =>
        Array.from(page.querySelectorAll('[data-book="coverImage"]')).map(
            (img) => img.id,
        );

    it("keeps the mark of a restored picture when nothing was marked while it was away", () => {
        // A placeholder does not take the mark over.
        const { page, restored } = coverWithRestoredPicture("placeHolder.png");

        restoreCoverImageDesignation(page, restored, undefined);

        expect(marked(page)).toEqual(["restored"]);
    });

    it("takes the mark back from the picture that got it when the restored one was taken off", () => {
        const { page, restored, stayed } =
            coverWithRestoredPicture("stayed.png");
        stayed.setAttribute("data-book", "coverImage");
        // sanity check: both are marked until the restore settles it
        expect(marked(page)).toEqual(["stayed", "restored"]);

        restoreCoverImageDesignation(page, restored, stayed);

        expect(marked(page)).toEqual(["restored"]);
    });

    it("drops the mark of a restored picture when another picture was marked while it was away", () => {
        const { page, restored, stayed } =
            coverWithRestoredPicture("stayed.png");
        stayed.setAttribute("data-book", "coverImage");

        // "stayed" was still a placeholder when the other picture was taken off, so nothing was
        // marked then. It has been given a real picture since, and the mark with it.
        restoreCoverImageDesignation(page, restored, undefined);

        expect(marked(page)).toEqual(["stayed"]);
    });
});

// A canvas element holding a table whose second cell is a picture cell. The picture cell has a
// canvas element of its own (as Bloom's picture cells do), holding the picture.
function makeTableCanvasElement(): {
    tableElement: HTMLElement;
    cellPictureElement: HTMLElement;
} {
    const page = document.createElement("div");
    page.innerHTML = `
        <div class="bloom-canvas">
            <div class="bloom-canvas-element" id="tableElement">
                <div class="bloom-table">
                    <div class="bloom-cell"><div class="bloom-translationGroup"></div></div>
                    <div class="bloom-cell" data-content-type="image">
                        <div class="bloom-canvas">
                            <div class="bloom-canvas-element bloom-backgroundImage" id="cellPicture">
                                <div class="bloom-imageContainer"><img src="flower.png" /></div>
                            </div>
                        </div>
                    </div>
                    <div class="bloom-cell" data-content-type="video">
                        <div class="bloom-videoContainer"><video></video></div>
                    </div>
                </div>
            </div>
        </div>`;
    document.body.appendChild(page);
    return {
        tableElement: page.querySelector<HTMLElement>("#tableElement")!,
        cellPictureElement: page.querySelector<HTMLElement>("#cellPicture")!,
    };
}

describe("a canvas element's own picture", () => {
    it("is none for a canvas element holding a table, though a cell holds a picture and a video", () => {
        const { tableElement } = makeTableCanvasElement();
        // Sanity check: the pictures are there to be found.
        expect(tableElement.getElementsByTagName("img").length).toBe(1);
        expect(tableElement.getElementsByTagName("video").length).toBe(1);

        expect(getImageFromCanvasElement(tableElement)).toBeNull();
        expect(
            getOwnCanvasElementContent(tableElement, "bloom-videoContainer"),
        ).toBeUndefined();
    });

    it("is the picture of a picture cell's own canvas element, inside the table", () => {
        const { cellPictureElement } = makeTableCanvasElement();
        expect(
            getImageFromCanvasElement(cellPictureElement)?.getAttribute("src"),
        ).toBe("flower.png");
    });

    it("is none for a canvas element holding a table with a sound button in a cell, which is the button's own", () => {
        const { tableElement, cellPictureElement } = makeTableCanvasElement();
        const button = document.createElement("div");
        button.className = "bloom-canvas-element";
        button.innerHTML = `<div class="bloom-svg bloom-imageContainer"><svg></svg></div>`;
        cellPictureElement.parentElement!.appendChild(button);
        // Sanity check: the button is inside the table's canvas element.
        expect(tableElement.querySelector(".bloom-svg")).not.toBeNull();

        expect(
            getOwnCanvasElementContent(tableElement, "bloom-svg"),
        ).toBeUndefined();
        expect(getOwnCanvasElementContent(button, "bloom-svg")).toBe(
            button.firstElementChild,
        );
    });

    it("is the picture of an ordinary picture canvas element", () => {
        const element = document.createElement("div");
        element.className = "bloom-canvas-element";
        element.innerHTML = `<div class="bloom-imageContainer"><img src="cat.png" /></div>`;
        expect(getImageFromCanvasElement(element)?.getAttribute("src")).toBe(
            "cat.png",
        );
    });
});

describe("getDisplayNameFromImageUrl", () => {
    it("leaves a plain name alone", () => {
        expect(getDisplayNameFromImageUrl("flower.jpg")).toBe("flower.jpg");
    });

    it("decodes spaces", () => {
        expect(getDisplayNameFromImageUrl("my%20photo.jpg")).toBe(
            "my photo.jpg",
        );
    });

    // The reported name from BL-16658. decodeURI left the reserved characters escaped,
    // so the alt text read "This Image !%40%23%24%^%26()2.jpg".
    it("decodes the reserved characters that decodeURI would have left escaped", () => {
        expect(
            getDisplayNameFromImageUrl(
                "This%20Image%20!%40%23%24%25%5e%26()2.jpg",
            ),
        ).toBe("This Image !@#$%^&()2.jpg");
    });

    it("drops the query string", () => {
        expect(getDisplayNameFromImageUrl("flower.jpg?thumbnail=1")).toBe(
            "flower.jpg",
        );
    });

    it("returns the name unchanged when it has a stray % that isn't an escape", () => {
        // decodeURIComponent would throw on this; we must still produce alt text.
        expect(getDisplayNameFromImageUrl("50%.jpg")).toBe("50%.jpg");
    });

    it("decodes a non-ASCII name", () => {
        expect(
            getDisplayNameFromImageUrl("%E0%B8%A0%E0%B8%B2%E0%B8%9E.jpg"),
        ).toBe("ภาพ.jpg");
    });
});

// BL-16993: a white (uncolored) page whose canvas holds a background image (whose src is given)
// and an overlay, plus a plain image container. An overlay gets Auto transparency even on a white
// page when the canvas has a real background image, because it would otherwise hide that picture;
// everything else only gets it on a colored page.
function makeTransparencyTestPage(
    overlayImgClasses = "",
    backgroundSrc = "background.jpg",
): HTMLElement {
    const page = document.createElement("div");
    page.className = "bloom-page";
    page.innerHTML = `
        <div class="bloom-imageContainer"><img id="plain" src="plain.png" /></div>
        <div class="bloom-canvas bloom-has-canvas-element">
            <img id="obsolete" src="placeHolder.png" />
            <div class="bloom-canvas-element bloom-backgroundImage">
                <div class="bloom-imageContainer"><img id="background" src="${backgroundSrc}" /></div>
            </div>
            <div class="bloom-canvas-element">
                <div class="bloom-imageContainer"><img id="overlay" class="${overlayImgClasses}" src="overlay.png" /></div>
            </div>
        </div>`;
    document.body.appendChild(page);
    return page;
}

function getTestImg(page: HTMLElement, id: string): HTMLElement {
    const img = page.querySelector(`#${id}`) as HTMLElement | null;
    if (!img) {
        throw new Error(`test setup should have an img with id ${id}`);
    }
    return img;
}

describe("isOverlayOnBackgroundImage", () => {
    it("is true only for an image in a non-background canvas element over a real background image", () => {
        const page = makeTransparencyTestPage();

        expect(isOverlayOnBackgroundImage(getTestImg(page, "overlay"))).toBe(
            true,
        );
        expect(isOverlayOnBackgroundImage(getTestImg(page, "background"))).toBe(
            false,
        );
        expect(isOverlayOnBackgroundImage(getTestImg(page, "plain"))).toBe(
            false,
        );
        page.remove();
    });

    it.each(["branding", "bloom-qrcode"])(
        "is false for a %s image, even over a real background image",
        (imgClass) => {
            const page = makeTransparencyTestPage(imgClass);
            const overlay = getTestImg(page, "overlay");
            expect(overlay.classList.contains(imgClass)).toBe(true);

            expect(isOverlayOnBackgroundImage(overlay)).toBe(false);
            page.remove();
        },
    );

    it("is false when the background image is a placeholder", () => {
        const page = makeTransparencyTestPage("", "placeHolder.png");

        expect(isOverlayOnBackgroundImage(getTestImg(page, "overlay"))).toBe(
            false,
        );
        page.remove();
    });

    it("is false when the canvas has no background image at all", () => {
        const page = makeTransparencyTestPage();
        page.querySelector(".bloom-backgroundImage")!.remove();
        page.querySelector("#obsolete")!.remove();
        expect(page.querySelector("#overlay")).not.toBeNull();

        expect(isOverlayOnBackgroundImage(getTestImg(page, "overlay"))).toBe(
            false,
        );
        page.remove();
    });
});

describe("getImageTransparencyMode", () => {
    it.each([
        ["overlay", "", "background.jpg", "auto"],
        ["overlay", "", "placeHolder.png", "none"],
        ["overlay", "bloom-opaque", "background.jpg", "none"],
        ["overlay", "bloom-transparent", "background.jpg", "force"],
        ["overlay", "bloom-transparent", "placeHolder.png", "force"],
        ["background", "", "background.jpg", "none"],
        ["plain", "", "background.jpg", "none"],
    ])(
        "on a white page, %s with classes '%s' over %s gives %s",
        (imgId, overlayImgClasses, backgroundSrc, expected) => {
            const page = makeTransparencyTestPage(
                overlayImgClasses,
                backgroundSrc,
            );

            expect(
                getImageTransparencyMode(getTestImg(page, imgId), false),
            ).toBe(expected);
            page.remove();
        },
    );

    it.each(["overlay", "background", "plain"])(
        "on a colored page, %s gives auto even over a placeholder background",
        (imgId) => {
            const page = makeTransparencyTestPage("", "placeHolder.png");

            expect(
                getImageTransparencyMode(getTestImg(page, imgId), true),
            ).toBe("auto");
            page.remove();
        },
    );
});

describe("refreshImgTransparentParam", () => {
    it("adds the param to an overlay and removes a stale one from a background on a white page", () => {
        const page = makeTransparencyTestPage();
        const overlay = getTestImg(page, "overlay");
        const background = getTestImg(page, "background");
        // Simulate the srcs having been swapped by "Become Background".
        background.setAttribute("src", "background.jpg?transparent=yes");
        expect(overlay.getAttribute("src")).toBe("overlay.png");

        refreshImgTransparentParam(overlay);
        refreshImgTransparentParam(background);

        expect(overlay.getAttribute("src")).toBe("overlay.png?transparent=yes");
        expect(background.getAttribute("src")).toBe("background.jpg");
        page.remove();
    });
});

describe("refreshTransparencyIfBackgroundImage", () => {
    it("updates the overlays when the background image changes between real and placeholder", () => {
        const page = makeTransparencyTestPage("", "placeHolder.png");
        const overlay = getTestImg(page, "overlay");
        const background = getTestImg(page, "background");
        expect(overlay.getAttribute("src")).toBe("overlay.png");

        background.setAttribute("src", "background.jpg");
        refreshTransparencyIfBackgroundImage(background);
        expect(overlay.getAttribute("src")).toBe("overlay.png?transparent=yes");

        background.setAttribute("src", "placeHolder.png");
        refreshTransparencyIfBackgroundImage(background);
        expect(overlay.getAttribute("src")).toBe("overlay.png");

        // The obsolete placeholder img directly in the bloom-canvas is not a canvas element
        // image, so it is left alone.
        expect(getTestImg(page, "obsolete").getAttribute("src")).toBe(
            "placeHolder.png",
        );
        page.remove();
    });

    it("does nothing when the changed image is an overlay", () => {
        const page = makeTransparencyTestPage("", "placeHolder.png");
        const overlay = getTestImg(page, "overlay");
        const background = getTestImg(page, "background");
        // Make the background real without refreshing, so a refresh would change the overlay.
        background.setAttribute("src", "background.jpg");

        refreshTransparencyIfBackgroundImage(overlay);

        expect(overlay.getAttribute("src")).toBe("overlay.png");
        page.remove();
    });
});

// Branding images get no missing-image alt text, because that alt would be saved into book-wide data.
describe("isBrandingImage", () => {
    function imageIn(html: string): HTMLElement {
        const page = document.createElement("div");
        page.innerHTML = html;
        const img = page.querySelector("#img");
        if (!img) throw new Error("The test markup has no #img");
        return img as HTMLElement;
    }

    it("recognises an image marked as branding", () => {
        expect(
            isBrandingImage(
                imageIn(`<img id="img" class="branding" src="logo.png" />`),
            ),
        ).toBe(true);
    });

    it("recognises an unmarked image inside a branding block", () => {
        expect(
            isBrandingImage(
                imageIn(
                    `<div data-book="outside-back-cover-branding-bottom-html" lang="*">
                        <div><img id="img" src="lang-qr-code.png" /></div>
                    </div>`,
                ),
            ),
        ).toBe(true);
    });

    it("does not count a picture in the book", () => {
        expect(
            isBrandingImage(
                imageIn(
                    `<div class="bloom-imageContainer"><img id="img" src="tiger.png" /></div>`,
                ),
            ),
        ).toBe(false);
    });

    it("does not count an image in other book-wide data", () => {
        expect(
            isBrandingImage(
                imageIn(
                    `<div data-book="licenseImage"><img id="img" src="license.png" /></div>`,
                ),
            ),
        ).toBe(false);
    });
});
