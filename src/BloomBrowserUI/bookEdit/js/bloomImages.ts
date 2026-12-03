import {
    getAsync,
    getWithConfig,
    getWithConfigAsync,
    postJson,
    postJsonAsync,
} from "../../utils/bloomApi";

// Enhance: this could be turned into a Typescript Module with only two public methods

import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";

import {
    kBackgroundImageClass,
    kBloomCanvasClass,
    kBloomCanvasSelector,
    kCanvasElementSelector,
    kImageContainerClass,
    kImageContainerSelector,
} from "../toolbox/canvas/canvasElementConstants";
import { updateCanvasElementClass } from "../toolbox/canvas/canvasElementDomUtils";
import { kVideoContainerClass } from "./videoUtils";

import { farthest } from "../../utils/elementUtils";
import { EditableDivUtils } from "./editableDivUtils";
import { playingBloomGame } from "../toolbox/games/DragActivityTabControl";
import { getWorkspaceBundleExports } from "./workspaceFrames";
import { changeImage, IImageInfo } from "./bloomEditing";
import {
    addRequestPageContentDelay,
    removeRequestPageContentDelay,
    wrapWithRequestPageContentDelay,
} from "./pageContentDelays";
import { getCanvasElementManager } from "../toolbox/canvas/canvasElementPageBridge";
import BloomMessageBoxSupport from "../../utils/bloomMessageBoxSupport";
import $ from "jquery";
import {
    kBrowserDpi,
    kPrintDpi,
    getSuggestedImageTargetForContainer,
    IDigitalScreen,
    isDeviceLayoutPage,
    parseBloomPubImageLimit,
} from "./imageTargetResolution";

// Declared in canvasElementConstants.ts, which nothing imports anything else from, and
// re-exported here because most of Bloom names an image slot through this module.
export { kImageContainerClass, kImageContainerSelector };

// We don't use actual placeHolder.png files anymore, but we do continue to use
// src="placeHolder.png" to mark placeholders
export function isPlaceHolderImage(url: string | null | undefined): boolean {
    if (!url) {
        return false;
    }
    return url.toLowerCase().includes("placeholder.png");
}

function isCustomLayoutOutsideFrontCoverPage(
    page: Element | null,
): page is HTMLElement {
    return (
        page instanceof HTMLElement &&
        page.classList.contains("bloom-customLayout") &&
        page.classList.contains("outsideFrontCover")
    );
}

// The images that belong to the book itself: one inside an image container, or the old shape of a
// background image sitting straight inside the bloom-canvas. Being *somewhere* under the
// bloom-canvas is not enough, because on a custom layout the branding and licence images are canvas
// elements inside that same bloom-canvas, alongside the real picture. We refuse branding, licence
// and QR images by class as well. That is belt and braces against a branding pack wrapping its logo
// in an image container -- unlike the equivalent search in Book.cs, where the cost of being wrong is
// a wrong book icon, being wrong here writes a wrong cover image into the book. See BL-16776.
function getContentImages(page: HTMLElement): HTMLImageElement[] {
    return Array.from(page.querySelectorAll("img")).filter(
        (img) =>
            !img.closest(".bloom-ui") &&
            (!!img.closest(kImageContainerSelector) ||
                // The old shape: a background image sitting straight inside the bloom-canvas, not
                // yet converted to a canvas element with an image container. Book.cs makes the same
                // allowance, and only for a direct child -- deeper descendants of the bloom-canvas
                // are the other canvas elements on the cover, branding among them.
                img.parentElement?.classList.contains(kBloomCanvasClass) ===
                    true) &&
            !img.classList.contains("branding") &&
            !img.classList.contains("licenseImage") &&
            !img.classList.contains("bloom-qrcode"),
    );
}

function getFirstNonPlaceholderImage(
    candidates: HTMLElement[],
): HTMLElement | undefined {
    return candidates.find((img) => !isPlaceHolderImage(GetRawImageUrl(img)));
}

// This is called when we add or remove images on a page. If it is the outside front
// cover and has a custom layout, we want to make sure that
// - there is at most one image marked as the cover image,
// - if there is a real (non-placeholder) background image, it is marked as the cover image
// - otherwise, the first real image is marked as the cover image
// If the page is not a custom layout outside front cover or has no real image,
// this function does nothing.
export function normalizeCoverImageDesignation(page: HTMLElement): void {
    if (!isCustomLayoutOutsideFrontCoverPage(page)) {
        return;
    }

    const contentImages = getContentImages(page);
    const markedImages = Array.from(
        page.querySelectorAll('[data-book="coverImage"]'),
    ) as HTMLElement[];
    // A mark on something that is not one of the book's own images is wrong however it got there,
    // so it does not get a vote here, and the loop below strips it. That is what heals a book
    // already saved with its branding logo marked as the cover image.
    const markedContentImages = markedImages.filter((element) =>
        contentImages.includes(element as HTMLImageElement),
    );
    const backgroundImages = contentImages.filter((img) =>
        img.closest(`.${kBackgroundImageClass}`),
    );

    const backgroundImage = getFirstNonPlaceholderImage(backgroundImages);
    const markedRealImage = getFirstNonPlaceholderImage(markedContentImages);
    const firstRealImage = getFirstNonPlaceholderImage(contentImages);

    // The one we want to be marked as the cover image. The last resort is the background image
    // even when it is still a placeholder: on a custom cover that is the cover image's slot, so
    // handing the mark back to it restores what a book looked like before it was mis-marked. We
    // still never mark a placeholder that is not the background image, which would be inventing
    // a cover image the book does not have.
    const chosenElement =
        backgroundImage ??
        markedRealImage ??
        firstRealImage ??
        markedContentImages[0] ??
        backgroundImages[0];

    for (const markedElement of markedImages) {
        if (markedElement !== chosenElement) {
            markedElement.removeAttribute("data-book");
        }
    }

    chosenElement?.setAttribute("data-book", "coverImage");
}

export function cleanupImages() {
    $(".bloom-imageContainer").css("opacity", ""); //comes in on img containers from an old version of myimgscale, and is a major problem if the image is missing
    $(".bloom-imageContainer").css("overflow", ""); //review: also comes form myimgscale; is it a problem?
    // I'm not clear about the source of the problem we're trying to fix here, so it MIGHT happen
    // on bloom-canvas elements (could they get migrated before some bloom did the fix above?).  So let's keep the old code above and
    // also fix if we see these on bloom-canvas.
    $(kBloomCanvasSelector).css("opacity", "");
    $(kBloomCanvasSelector).css("overflow", "");
}

export function SetupImagesInContainer(container) {
    // Prevent problems in case an ancestor has rtl, e.g. on xmatter pages of RTL language books (BL-15653)
    $(container)
        .find(".bloom-imageContainer, .bloom-videoContainer")
        .css("direction", "ltr");

    $(container)
        .find(".bloom-imageContainer > img") // the ">" here prevents finding img's of ui affordances deep in canvas elements
        .each(function () {
            SetupImage(this);
        });
    // I think this is redundant, but it might be important for a bloom-canvas
    // where the background img has not yet been converted to a background canvas element.
    $(container)
        .find(".bloom-canvas > img") // the ">" here prevents finding img's of ui affordances deep in canvas elements
        .each(function () {
            SetupImage(this);
        });

    $(container)
        .find(kBloomCanvasSelector)
        .each((index, element) => {
            // For now, bookButtons aren't editable
            if (!element.closest(".bloom-bookButton")) {
                SetupBloomCanvas(element as HTMLHtmlElement);
            }
        });

    //todo: this had problems. Check out the later approach, seen in draggableLabel (e.g. move handle on the inside, using a background image on a div)
    $(container)
        .find(".bloom-draggable")
        .mouseenter(function () {
            $(this).prepend(
                "<button class='moveButton' title='Move'></button>",
            );
            $(this)
                .find(".moveButton")
                .mousedown(function (e) {
                    //reviewSlog added the <any>
                    $(this)
                        .parent()
                        .trigger(<any>e);
                });
        });
    $(container)
        .find(".bloom-draggable")
        .mouseleave(function () {
            $(this)
                .find(".moveButton")
                .each(function () {
                    $(this).remove();
                });
        });

    $(container)
        .find("img")
        .each(function () {
            SetAlternateTextOnImages(this);
        });
}

export function SetupImage(image) {
    // Caution! image may or may not be a jQuery object.

    // Remove any obsolete explicit image size and position left over from earlier versions of Bloom, before we had object-fit:contain.
    // Note: any changes to this should probably also be made to (C#) Book.RemoveObsoleteImageAttributes(), if it still exists.
    if (image.style) {
        // Note, in BL-9460 we had to return to having width and height in some cases.
        // As of 6.1, canvas element images make use of explicit width, left, and top in styles for cropping.
        // Since canvas element images were added (2022) long after we switched to object-fit:contain (2018),
        // we can safely suppress removing width and height for those as well as for ones explicitly
        // marked to fix BL-9460 (as of August 2024, the latter is just one cover image in Kyrg2020).
        // Ones in targetWrapper divs are copied from canvas elements and may also have cropping.
        if (
            !$(image.parent).hasClass("bloom-scale-with-code") &&
            !image.closest(kCanvasElementSelector) &&
            !image.closest(".bloom-targetWrapper")
        ) {
            image.style.width = "";
            image.style.height = "";
        }
        image.style.marginLeft = "";
        image.style.marginTop = "";
    }
    if (image.removeAttribute) {
        if (image.getAttribute && image.getAttribute("style") === "") {
            image.removeAttribute("style");
        }
        image.removeAttribute("width");
        image.removeAttribute("height");
    }
    if (image.getAttribute) {
        const hndlr = image.getAttribute("onerror");
        if (!hndlr) {
            // Cover images get a handler assigned in C# code because assigning it here
            // doesn't work for the initial load on cover pages.  (The image resource load
            // fails before this bootstrap code is called in document.ready(), but only
            // for the cover image for some reason.)  The C# code also doesn't preserve
            // the bloom-imageLoadError class from earlier editing sessons.
            // The onerror handler can be null if this is not a cover image and the error
            // handler has not yet been assigned.  In that case, we want to initialize the
            // error handler and class.  See BL-14241.
            // Note that the error handler assigned this way will not be persisted as an
            // attribute in the image element in the HTML.
            image.classList.remove("bloom-imageLoadError");
            image.onerror = HandleImageError;
        }
    }
}

// This handler behaves exactly the same as the one assigned in C# code to the
// cover image elementin BookData.cs/UpdateImageFromDataSet().  Any change here
// should be reflected there as well.  This might be difficult since the C# code
// adds the very simple "this.classList.add('bloom-imageLoadError');" as the content
// of the onerror attribute.  Anything much more complicated would probably require
// more javascript work to bundle up the error handler appropriately for access.
export function HandleImageError(event: Event | string) {
    if (typeof event === "string") {
        return;
    }
    const target = event.target as HTMLImageElement;
    target.classList.add("bloom-imageLoadError");
    // console.error("Image failed to load:", target.src);
}

function getPasteImageApiErrorMessage(
    responseOrError: unknown,
): string | undefined {
    const getMessageFromValue = (value: unknown): string | undefined => {
        if (typeof value === "string" && value.trim().length > 0) {
            return value;
        }

        if (!value || typeof value !== "object") {
            return undefined;
        }

        const valueRecord = value as Record<string, unknown>;
        const candidateKeys = ["message", "Message", "error", "Error", "text"];
        for (const key of candidateKeys) {
            const keyValue = valueRecord[key];
            if (typeof keyValue === "string" && keyValue.trim().length > 0) {
                return keyValue;
            }
        }

        return undefined;
    };

    const errorLike = responseOrError as {
        data?: unknown;
        response?: { data?: unknown };
        request?: { responseText?: unknown };
        responseText?: unknown;
    };

    const messageCandidates = [
        errorLike.response?.data,
        errorLike.data,
        errorLike.request?.responseText,
        errorLike.responseText,
    ];

    for (const candidate of messageCandidates) {
        const message = getMessageFromValue(candidate);
        if (message) {
            return message;
        }
    }

    return undefined;
}

/** Tells the user why an editView/pasteImage request failed. */
export function handlePasteImageApiError(responseOrError: unknown): void {
    const message =
        getPasteImageApiErrorMessage(responseOrError) ??
        theOneLocalizationManager.getText(
            "EditTab.NoImageFoundOnClipboard",
            "Bloom did not find an image on your clipboard. Copy one first, then paste again.",
        );
    BloomMessageBoxSupport.CreateAndShowSimpleMessageBoxWithLocalizedText(
        message,
    );
}

// The pastes of a picture (editView/pasteImage) that are waiting for C# to answer, by the imageId
// each one sent. C# answers with that id, by calling changeImage with the picture or removeImageId
// when there is none, including when importing the picture fails (EditingView.OnPasteImage always
// does one or the other), and both call endImagePaste. Each pending paste holds a page-content
// delay with its imageId as the delay's id, so that a save made before the picture arrives waits
// for it. If an answer were ever lost, saves of this page would wait out requestPageContent's
// limit and later pastes onto that image would be ignored (see startImagePaste), until the page
// is loaded again.
const imagePastesAwaitingPicture = new Set<string>();

/**
 * Records that a paste has asked C# for the picture on the clipboard, with this imageId, and makes
 * page saves wait until endImagePaste is called with the same id. Returns false, and does nothing,
 * if a paste with this id is already waiting: C# would answer both with the one id, and the first
 * answer takes a temporary id off its img (changeImage), so the second could not find it. The
 * second paste would only put the same clipboard picture there again, so the caller drops it.
 */
export function startImagePaste(imageId: string): boolean {
    if (imagePastesAwaitingPicture.has(imageId)) return false;
    imagePastesAwaitingPicture.add(imageId);
    addRequestPageContentDelay(imageId);
    return true;
}

/**
 * Ends the paste that is waiting with this imageId, if there is one, and lets a waiting save go
 * ahead. changeImage and removeImageId call it for every id C# sends them, once the page is up to
 * date, so it does nothing for an id that no paste is waiting for.
 */
export function endImagePaste(imageId: string): void {
    if (imagePastesAwaitingPicture.delete(imageId))
        removeRequestPageContentDelay(imageId);
}

export function doImageCommand(
    img: HTMLElement | undefined,
    command: "copy" | "paste" | "change",
) {
    if (!img) {
        return;
    }
    const imageSrc = GetRawImageUrl(img);

    if (command === "paste") {
        // A temporary id is needed so the server-side callback can find the right
        // image element when C# calls changeImage() by id.
        let imageId = img.getAttribute("id");
        if (!imageId) {
            imageId = EditableDivUtils.createUuid();
            img.setAttribute("id", imageId);
        }
        // A second paste over this image before C# has answered the first is dropped; see
        // startImagePaste.
        if (!startImagePaste(imageId)) return;
        const pasteId = imageId;
        const topDiv = img.closest(kCanvasElementSelector);
        const imageIsGif = topDiv?.classList.contains("bloom-gif") ?? false;
        const pageBackgroundColor = getOwningPageBackgroundColor(img);
        postJson(
            "editView/pasteImage",
            { imageId, imageSrc, imageIsGif, pageBackgroundColor },
            undefined,
            (error) => {
                endImagePaste(pasteId);
                handlePasteImageApiError(error);
            },
        );
        return;
    }

    if (command === "copy") {
        const copyTopDiv = img.closest(kCanvasElementSelector);
        const copyImageIsGif =
            copyTopDiv?.classList.contains("bloom-gif") ?? false;
        postJson("editView/copyImage", {
            imageSrc,
            imageIsGif: copyImageIsGif,
        });
        return;
    }

    // command === "change"
    const topDiv = img.closest(kCanvasElementSelector);
    // Currently Gifs can only be added using the Games tool.
    // A gif is always an img in a canvas element div, and we put a special class
    // on the canvas element and use it in various ways where GIFs need to behave
    // differently from other imgs.
    const imageIsGif = topDiv?.classList.contains("bloom-gif") ?? false;

    if (imageIsGif) {
        // GIF images bypass the gallery and go straight to a native file picker.
        // A temporary id is needed so the wrapWithRequestPageContentDelay / changeImage
        // round-trip can locate the element.
        let imageId = img.getAttribute("id");
        if (!imageId) {
            imageId = EditableDivUtils.createUuid();
            img.setAttribute("id", imageId);
        }
        wrapWithRequestPageContentDelay(
            () => doChangeGifImage(img, imageId!),
            "doChangeGifImage",
        );
    } else {
        // The gallery dialog holds a direct JS reference to img, so no temporary id
        // is needed and requestPageContent cannot capture a stale attribute.
        getImageSearchLanguage().then((searchLang) => {
            getWorkspaceBundleExports().showImageGalleryDialog(img, searchLang);
        });
    }
}

/**
 * Returns the preferred image search language, mirroring the old WinForms logic:
 *   1. Settings.Default.ImageSearchLanguage (explicit user choice)
 *   2. Settings.Default.UserInterfaceLanguage stripped to its primary subtag
 *   3. "en" as a final fallback
 */
async function getImageSearchLanguage(): Promise<string> {
    try {
        const r = await getAsync(
            "app/userSetting?settingName=ImageSearchLanguage",
        );
        const lang = r?.data?.settingValue as string;
        if (lang) return lang;
    } catch {
        // fall through
    }
    try {
        const r = await getAsync(
            "app/userSetting?settingName=UserInterfaceLanguage",
        );
        const lang = r?.data?.settingValue as string;
        if (lang) {
            const idx = lang.search(/[-_]/);
            return idx > 0 ? lang.substring(0, idx) : lang;
        }
    } catch {
        // fall through
    }
    return "en";
}

// Handles the "change image" flow for GIF elements: picks a file via C# and applies it.
async function doChangeGifImage(
    img: HTMLElement,
    imageId: string,
): Promise<void> {
    try {
        const pickResponse = await postJsonAsync(
            "imageGallery/pickLocalImageFile",
            {
                gifOnly: true,
            },
        );
        const { filePath } = pickResponse!.data as { filePath: string };
        if (!filePath) {
            // User cancelled — remove the temporary id.
            img.removeAttribute("id");
            return;
        }
        const changeResponse = await postJsonAsync(
            "imageGallery/imageGalleryResult",
            {
                localPath: filePath,
                // Say where this came from, or the endpoint records it as an image-chooser pick
                // from an "unknown" provider (see ImageGalleryApi.TrackPictureChosenFromGallery).
                // A GIF change never opens the chooser at all: it goes straight to the native file
                // picker, so it belongs with the other pictures the user took off their own disk.
                // "local-disk" is the id the chooser uses for that route too.
                provider: "local-disk",
            },
        );
        const result = changeResponse!.data as {
            src: string;
            copyright: string;
            creator: string;
            license: string;
        };
        const imageInfo: IImageInfo = {
            imageId,
            src: result.src,
            copyright: result.copyright,
            creator: result.creator,
            license: result.license,
            undoable: "true",
        };
        changeImage(imageInfo);
    } catch {
        img.removeAttribute("id");
    }
}

export function getOwningPageBackgroundColor(element: HTMLElement): string {
    const page = element.closest(".bloom-page") as HTMLElement | null;
    if (!page) {
        return "";
    }

    const marginBox = page.querySelector(".marginBox") as HTMLElement | null;
    const pageSurface = marginBox ?? page;
    // Enhance: I think we only have two cases: marginBox is often transparent on the cover,
    // while it has an opaque color if a content page has color. So returning one or the
    // other is enough. If we start using marginBoxes which are partly transparent, we may
    // need to get smarter.
    const result = normalizeCssColorToHexOrEmpty(
        getComputedStyle(pageSurface).backgroundColor,
    );
    if (!result && marginBox) {
        // If the marginBox has no background color, check the page itself.
        return normalizeCssColorToHexOrEmpty(
            getComputedStyle(page).backgroundColor,
        );
    }
    return result;
}

// Transparency mode for a single img, mirroring the C# ImageTransparencyMode enum.
// "none"  = no transparent param (bloom-opaque, or white page and not an overlay on a background image)
// "auto"  = transparent=yes (auto-detect line art)
// "force" = transparent=force (bloom-transparent: always apply, skip line-art check)
type TransparencyMode = "none" | "auto" | "force";

// Returns true when `bloomCanvas` has a real (not placeholder) background image, i.e., the image
// in its background canvas element. (Every bloom-canvas on a page being edited has one, since
// the canvas element manager converts any legacy background img when the page is set up.)
// Mirrors the C# HtmlDom.BloomCanvasHasRealBackgroundImage, which must also handle the legacy
// form because publishing converts back to it.
export function bloomCanvasHasRealBackgroundImage(
    bloomCanvas: HTMLElement,
): boolean {
    const src =
        getBackgroundImageFromBloomCanvas(bloomCanvas)?.getAttribute("src");
    return !!src && !isPlaceHolderImage(src);
}

// Returns true when `img` is in a canvas element layered over a real background image
// (i.e., in any canvas element other than the background image, on a canvas whose background
// image is not a placeholder). A white line-art background on such an overlay would hide the
// picture beneath it, so it needs transparency even on a white page (BL-16993).
// Mirrors the C# HtmlDom.IsInCanvasOverlayOnBackgroundImage.
export function isOverlayOnBackgroundImage(img: HTMLElement): boolean {
    // On a custom-layout cover the branding logo and QR code are canvas elements beside the
    // cover picture. They are not pictures layered over it, and making a QR code transparent
    // could make it harder to scan.
    if (
        img.classList.contains("branding") ||
        img.classList.contains("bloom-qrcode")
    ) {
        return false;
    }
    const canvasElement = img.closest(kCanvasElementSelector);
    if (
        !canvasElement ||
        canvasElement.classList.contains(kBackgroundImageClass)
    ) {
        return false;
    }
    const bloomCanvas = canvasElement.closest(
        kBloomCanvasSelector,
    ) as HTMLElement | null;
    return !!bloomCanvas && bloomCanvasHasRealBackgroundImage(bloomCanvas);
}

// Returns the transparency mode for an img element given whether the owning page
// has a colored background. bloom-transparent/bloom-opaque are explicit user overrides
// that take precedence over the page-background gate. Images in canvas overlays on a real
// background image get "auto" even on a white page, since they would otherwise hide the
// picture beneath them (BL-16993).
export function getImageTransparencyMode(
    img: HTMLElement,
    pageNeedsTransparent: boolean,
): TransparencyMode {
    // bloom-opaque: explicit "never transparent" override.
    if (img.classList.contains("bloom-opaque")) return "none";
    // bloom-transparent: explicit "always force transparent" override, even on images
    // that don't look (at least to our algorithm) like line art.
    // This can also 'erase' very light-colored parts of an image, even on a white page.
    if (img.classList.contains("bloom-transparent")) return "force";
    if (!pageNeedsTransparent && !isOverlayOnBackgroundImage(img))
        return "none";
    return "auto";
}

// Set (or remove) the transparent query param on a single img's src.
// "none"  → remove any existing transparent param
// "auto"  → transparent=yes
// "force" → transparent=force (bypasses line-art detection on the server)
// We add these params so that when bloom-server is asked for the image, it can apply
// the appropriate transparency transform. Other information it needs can be obtained
// from the image itself, but it doesn't have access to the img element whose src caused
// the retrieval, so it can't check for itself whether the image has bloom-transparent
// or bloom-opaque classes, or whether the page background is colored.
// The downside of this approach is that if the raw HTML file in the book folder is
// simply opened, images will not have transparent backgrounds. We think it is worth
// the price to have the original image around, and maybe do a better job of making
// the background transparent wth a better future algorithm, or if the page background
// changes. For actual publications (BloomPubs, epubs, videos) we export files with
// real transparent backgrounds. PDFs, of course, capture what the BloomServer returns.
// Returns `src` with the transparent query parameter set for `mode`, or removed
// when mode is "none". All other existing query parameters are preserved.
export function buildSrcWithTransparentParam(
    src: string,
    mode: TransparencyMode,
): string {
    const qIndex = src.indexOf("?");
    const path = qIndex < 0 ? src : src.substring(0, qIndex);
    const params =
        qIndex < 0
            ? []
            : src
                  .substring(qIndex + 1)
                  .split("&")
                  .filter((p) => !p.startsWith("transparent="));

    if (mode !== "none") {
        params.push(`transparent=${mode === "force" ? "force" : "yes"}`);
    }

    return params.length > 0 ? `${path}?${params.join("&")}` : path;
}

// Mark the given img element's src with an appropriate transparent query parameter
// so BloomServer can apply the correct transparency transform when asked for the image.
export function setImgTransparentParam(
    img: HTMLElement,
    mode: TransparencyMode,
): void {
    const src = img.getAttribute("src");
    if (!src) return;
    const newSrc = buildSrcWithTransparentParam(src, mode);
    if (newSrc !== src) img.setAttribute("src", newSrc);
}

// Recompute and apply the transparent param for a single img from its classes, its role
// on the canvas (overlay or not), and its owning page's background color. Call after
// changing any of those for one img. Like updateImageTransparencyForPage, it leaves
// branding and QR code images alone.
export function refreshImgTransparentParam(img: HTMLElement): void {
    if (
        img.classList.contains("branding") ||
        img.classList.contains("bloom-qrcode")
    )
        return;
    setImgTransparentParam(
        img,
        getImageTransparencyMode(
            img,
            pageBackgroundNeedsTransparency(getOwningPageBackgroundColor(img)),
        ),
    );
}

// Recompute the transparent param of every canvas element image on `bloomCanvas`. Call after
// anything that can change whether the canvas has a real background image (choosing, pasting,
// deleting or swapping it), since that decides whether its overlays get Auto transparency.
export function refreshTransparentParamsInBloomCanvas(
    bloomCanvas: HTMLElement,
): void {
    for (const img of Array.from(
        bloomCanvas.querySelectorAll(`${kCanvasElementSelector} img`),
    )) {
        refreshImgTransparentParam(img as HTMLElement);
    }
}

// If `img` is the background image of a canvas, recompute the transparent params on that
// canvas, since its overlays depend on whether there is a real background image.
export function refreshTransparencyIfBackgroundImage(img: HTMLElement): void {
    const canvasElement = img.closest(kCanvasElementSelector);
    if (!canvasElement?.classList.contains(kBackgroundImageClass)) {
        return;
    }
    const bloomCanvas = canvasElement.closest(
        kBloomCanvasSelector,
    ) as HTMLElement | null;
    if (bloomCanvas) {
        refreshTransparentParamsInBloomCanvas(bloomCanvas);
    }
}

// Update img src attributes on `page` to add or remove the transparent query
// parameter. Pass the raw CSS color string just applied (empty when clearing).
// Call immediately after changing --page-background-color so the browser
// re-fetches images with the correct transparency setting.
export function updateImageTransparencyForPage(
    page: HTMLElement,
    newColor: string,
): void {
    const pageNeedsTransparent = pageBackgroundNeedsTransparency(newColor);
    for (const img of Array.from(page.querySelectorAll("img"))) {
        const imgEl = img as HTMLElement;
        if (
            imgEl.classList.contains("branding") ||
            imgEl.classList.contains("bloom-qrcode")
        )
            continue;
        setImgTransparentParam(
            imgEl,
            getImageTransparencyMode(imgEl, pageNeedsTransparent),
        );
    }
}

function normalizeCssColorToHexOrEmpty(color: string): string {
    const trimmed = color.trim();
    if (
        !trimmed ||
        trimmed === "transparent" ||
        trimmed === "rgba(0, 0, 0, 0)"
    ) {
        return "";
    }

    const match = trimmed.match(
        /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/,
    );
    if (!match) {
        return trimmed;
    }

    if (match[4] && Number(match[4]) === 0) {
        return "";
    }

    return `#${[match[1], match[2], match[3]]
        .map((component) => Number(component).toString(16).padStart(2, "0"))
        .join("")}`.toUpperCase();
}

// Returns true when `color` represents a near-white value (every channel ≥ 253/255),
// matching the C# ImageUtils.ShouldMakeTransparentForPageBackground threshold so that
// white or near-white page backgrounds do not trigger image transparency.
function isNearWhite(color: string): boolean {
    const normalized = normalizeCssColorToHexOrEmpty(color);
    if (!normalized) return false;

    // After normalizeCssColorToHexOrEmpty, rgb/rgba values become uppercase #RRGGBB.
    const hexMatch = normalized.match(
        /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/,
    );
    if (hexMatch) {
        const r = parseInt(hexMatch[1], 16);
        const g = parseInt(hexMatch[2], 16);
        const b = parseInt(hexMatch[3], 16);
        return r >= 253 && g >= 253 && b >= 253;
    }

    // Short hex (#FFF → each channel 0xFF = 255). Only #FFF reaches ≥ 253 in this form.
    const shortHexMatch = normalized.match(
        /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/,
    );
    if (shortHexMatch) {
        const r = parseInt(shortHexMatch[1] + shortHexMatch[1], 16);
        const g = parseInt(shortHexMatch[2] + shortHexMatch[2], 16);
        const b = parseInt(shortHexMatch[3] + shortHexMatch[3], 16);
        return r >= 253 && g >= 253 && b >= 253;
    }

    // "white" is the only CSS named color that passes the ≥ 253 threshold (#FFFFFF).
    return normalized.toLowerCase() === "white";
}

// Returns true when `color` is a non-empty, non-transparent, non-near-white CSS color string
// — i.e., when a page with this background color needs image transparency applied.
// Matches the behavior of the C# ImageUtils.ShouldMakeTransparentForPageBackground.
export function pageBackgroundNeedsTransparency(color: string): boolean {
    if (!color) return false;
    const normalized = normalizeCssColorToHexOrEmpty(color);
    if (!normalized) return false; // transparent / zero-alpha / no background
    return !isNearWhite(normalized);
}

export function handleMouseEnterBloomCanvas(bloomCanvas: HTMLElement): void {
    if (!bloomCanvas) {
        return;
    }
    if (playingBloomGame(bloomCanvas)) {
        // I wish this knowledge was not here, but I don't see a better way to prevent image editing
        // and hover effects when in test mode.
        return;
    }
    const img = getBackgroundImageFromBloomCanvas(bloomCanvas);

    if (!img) {
        return;
    }
    SetImageTooltip(bloomCanvas);

    if (
        bloomCanvas.getElementsByClassName(
            "bloom-playbackOrderControlsContainer",
        ).length > 0
    ) {
        return; // Playback order controls are active, deactivate bloom-canvas stuff.
    }
}

function SetupChangeImageButton(bloomCanvas: HTMLElement) {
    for (const oldButton of Array.from(
        bloomCanvas.getElementsByClassName("changeImageButton"),
    )) {
        oldButton.remove();
    }
    const button = bloomCanvas.ownerDocument.createElement("button");
    button.className = `changeImageButton imageButton imageOverlayButton bloom-ui`;
    button.addEventListener("click", (e: MouseEvent) => {
        const img = getBackgroundImageFromBloomCanvas(bloomCanvas);
        if ((e as any).detail > 1 || !img) {
            return;
        }
        doImageCommand(img, "change");
    });
    const titleId = "EditTab.Image.ChangeImage";
    const titleText = "Change image";
    theOneLocalizationManager
        .asyncGetText(titleId, titleText, "tooltip text")
        .done((translation) => {
            button.title = translation;
            bloomCanvas.prepend(button);
        })
        .fail(() => {
            button.title = titleText;
            bloomCanvas.prepend(button);
        });
}

export function handleMouseLeaveBloomCanvas(containerDiv: Element): void {
    DisableImageTooltip(containerDiv as HTMLElement);
}

export function DisableImageEditing(bloomCanvas: HTMLElement) {
    bloomCanvas.classList.add("bloom-hideImageButtons");
    UpdateImageTooltipVisibility(bloomCanvas);
}

/**
 * Undo the effect of calling DisableImageEditing()
 */
export function EnableImageEditing(bloomCanvas: HTMLElement) {
    bloomCanvas.classList.remove("bloom-hideImageButtons");
    UpdateImageTooltipVisibility(bloomCanvas);
}

/**
 * Like EnableImageEditing, but for the entire document instead of a single container.
 */
export function EnableAllImageEditing() {
    // getElementsByClassName returns these in document order.
    // EnableImageEditing has side effects. Whose should win?
    // We'd rather have the first bloom-canvas win, rather than the last child container,
    // so apply these in reverse document order.
    // (This may not be strictly needed because currently, all calls to this function
    // occur when the side effects don't matter. But just in case.)
    Array.from(document.getElementsByClassName("bloom-hideImageButtons"))
        .reverse()
        .forEach(EnableImageEditing);
}

// Bloom "bloom-canvas" elements are <div>'s which wrap various kinds of canvas elements.
// In legacy books and in publication mode, they may directly wrap an img (or have a
// background image) which acts as a background for any other content.
// Precondition: bloomCanvas must be just a single HTMLElement
function SetupBloomCanvas(bloomCanvas: HTMLElement) {
    // Now that we can overlay things on top of images, we don't want to show the flower placeholder
    // if the bloom-canvas contains a canvas element.
    updateCanvasElementClass(bloomCanvas);

    // This will fix cover image on Kyrgyzstan books that we created before we switched to this
    // new border system. Going forward, say 5.1, we could remove this and just
    // rely on a call to SetImageDisplaySize() when the image is added.
    const img = $(bloomCanvas).find("img");
    SetImageDisplaySizeIfCalledFor($(bloomCanvas), img);
    // In a table cell we leave the image with no overlay button at all. The button is
    // 63 by 52 pixels, which is larger than many cells, so it hides the picture it is
    // supposed to edit. Clicking the picture selects the background image instead, and
    // that puts the canvas element toolbar under the cell, where there is room for it.
    if (!bloomCanvas.closest(".bloom-cell")) {
        SetupChangeImageButton(bloomCanvas);
    }

    $(bloomCanvas)
        .mouseenter(function () {
            handleMouseEnterBloomCanvas(this);
        })
        .mouseleave(function (e: JQueryMouseEventObject) {
            // Page numbers displaying inside the bloom-canvas must have their
            // width and height constrained.  That way, hovering over the page number
            // triggers the mouseleave event, and the image editing buttons are hidden
            // before the mouse cursor actually leaves the bloom-canvas, but hovering
            // above or beside the page number does nothing.  See BL-13098 and BL-13221.
            handleMouseLeaveBloomCanvas(this);
        });
}

export function getImageUrlFromImageContainer(
    HTMLElement: HTMLElement,
): string {
    return GetRawImageUrl(getImageFromContainer(HTMLElement));
}

export function getImageFromContainer(
    imageContainer: HTMLElement, // in one possibly obsolete caller, might be a bloom-canvas
): HTMLImageElement | null {
    // If there is ever a case where the img we want is not a direct child of the container,
    // be careful not to fix this in a way that might accidentally return a canvas element image
    // when we want the parent image (or accidentally return all of them, especially if
    // you use jquery).
    // The bloom-ui filter prevents returning controls we add to canvas elements.
    // Note: x instanceof HTMLImageElement did not work reliably.
    return Array.from(imageContainer.children).find(
        (x) => x.nodeName === "IMG",
    ) as HTMLImageElement;
}

/**
 * The canvas element's own content of `className`: a child of the canvas element, which is
 * where its picture, video or text box always sits. Content further down belongs to something
 * the canvas element holds. A picture in a table cell, for instance, has a canvas element of its
 * own inside the cell, so it must not make the canvas element holding the whole table act like a
 * picture: keep its aspect ratio when resized, offer cropping, or have the picture's crop
 * rewritten.
 */
export function getOwnCanvasElementContent(
    canvasElement: HTMLElement,
    className: string,
): HTMLElement | undefined {
    return Array.from(canvasElement.children).find((child) =>
        child.classList.contains(className),
    ) as HTMLElement | undefined;
}

/** Whether the canvas element has its own content of `className` (see getOwnCanvasElementContent). */
export function isCanvasElementWithClass(
    canvasElement: HTMLElement,
    className: string,
): boolean {
    return !!getOwnCanvasElementContent(canvasElement, className);
}

/** Whether the canvas element is a picture: it has its own image container. */
export function isPictureCanvasElement(canvasElement: HTMLElement): boolean {
    return isCanvasElementWithClass(canvasElement, kImageContainerClass);
}

/** Whether the canvas element is a video: it has its own video container. */
export function isVideoCanvasElement(canvasElement: HTMLElement): boolean {
    return isCanvasElementWithClass(canvasElement, kVideoContainerClass);
}

/** The canvas element's own picture or video element, if it has one. */
export function getImageOrVideoFromCanvasElement(
    canvasElement: HTMLElement,
): HTMLElement | undefined {
    return (
        getImageFromCanvasElement(canvasElement) ??
        getOwnCanvasElementContent(
            canvasElement,
            kVideoContainerClass,
        )?.getElementsByTagName("video")[0]
    );
}

// Given a canvas element which may or may not be an image canvas element, if it IS an image canvas element,
// find its image. Otherwise, return null.
export function getImageFromCanvasElement(
    canvasElement: HTMLElement,
): HTMLImageElement | null {
    const imageContainer = getOwnCanvasElementContent(
        canvasElement,
        kImageContainerClass,
    );
    if (!imageContainer) {
        return null;
    }
    return getImageFromContainer(imageContainer as HTMLElement);
}

// The background image in a bloom-canvas doesn't behave quite like other canvas elements,
// since code keeps it centered and filling the container in at least one dimension. (Currently
// we mainly mimic object-fit:contain, but some pages really want object-fit:cover). The internal
// representation, however, is the same as for other canvas elements, so we can use many of the
// same functions. That is, the background image is an element with the bloom-canvas-element
// class (with a determined size and position in its style top, left, width, and height),
// an image-container (with 100% size) and an img (which may have top, left, and width
// attributes to crop it, as well as the src that determines the actual image).
// (It also has bloom-backgroundImage).
// There are enough common behaviors to make it useful to use the same structure, and I
// (JohnT) at least find it useful to think of it as a background canvas element.
//
// We search descendants rather than direct children, because the Image Description tool
// temporarily wraps the background image in a bloom-describedImage. A bloom-canvas can also be
// nested inside another (a table's picture cell holds one, and a table can sit on a canvas page).
// On a real page the background image is the first canvas element, so the first match is always
// this bloom-canvas's own; we check that its nearest bloom-canvas is this one just for robustness,
// so an outer canvas never treats a nested canvas's background image as its own. Looping over the
// live collection lets the search stop at the first match, as a plain [0] would.
export function getBackgroundCanvasElementFromBloomCanvas(
    bloomCanvas: HTMLElement,
): HTMLElement | undefined {
    const candidates = bloomCanvas.getElementsByClassName(
        kBackgroundImageClass,
    );
    for (let i = 0; i < candidates.length; i++) {
        if (candidates[i].closest(`.${kBloomCanvasClass}`) === bloomCanvas) {
            return candidates[i] as HTMLElement;
        }
    }
    return undefined;
}

// Shortcut to get the img element from the background canvas element (if any) of a bloom-canvas.
// This, rather than the obsolete img that is a direct child and is always placeHolder.png,
// is the background image that is actually displayed.
export function getBackgroundImageFromBloomCanvas(
    bloomCanvas: HTMLElement,
): HTMLElement | null {
    const bgCanvasElement =
        getBackgroundCanvasElementFromBloomCanvas(bloomCanvas);
    if (!bgCanvasElement) {
        return null;
    }
    return getImageFromCanvasElement(bgCanvasElement as HTMLElement);
}

/**
 * Disables the current image tooltip
 */
function DisableImageTooltip(container: HTMLElement | undefined | null) {
    const canvasElementManager = getCanvasElementManager();
    if (canvasElementManager) {
        // If this is set up, since we only want this tooltip for one container that has an active
        // background image, the most complete thing is to remove them all.
        canvasElementManager
            .getAllBloomCanvasesOnPage()
            .forEach((bloomCanvas) => {
                bloomCanvas.title = "";
            });
        return;
    }
    if (!container) {
        return;
    }

    // If the canvas element manager hasn't been set up at all we can at least clear the current one.
    const bloomCanvas = container.closest(kBloomCanvasSelector) as HTMLElement; // this is the one we want to clear the title on, if any

    if (bloomCanvas) {
        bloomCanvas.title = "";
    }
}

// Note: since this function (obviously) updates state / has side effects,
// callers should consider the order operations are done if multiple operations happen at or near the same time
// to ensure that the final state is the one they desire.
export function UpdateImageTooltipVisibility(
    container: HTMLElement | undefined | null,
) {
    const theOneCanvasElementManager = getCanvasElementManager();
    if (
        !container ||
        container.classList.contains("bloom-hideImageButtons") ||
        playingBloomGame(container) ||
        EditableDivUtils.isInHiddenLanguageBlock(container) ||
        !theOneCanvasElementManager ||
        container.getElementsByClassName("bloom-backgroundImage")[0] !==
            theOneCanvasElementManager.getActiveElement()
    ) {
        // We don't want the tooltip unless this container's background image is active.
        DisableImageTooltip(container);
    } else {
        const dataTitle = container.getAttribute("data-title");

        // If dataTitle is null for some unexpected reason, let's just leave the title unchanged.
        if (dataTitle !== null) {
            // Set title on the main bloom-canvas
            // The intuitive thing to do would be to set each container's title individually.
            // However, that relies on each container being able to receive mouse events.
            // Canvas element images have problems receiving mouse events on the majority of their surface area
            // because the canvas is above them.
            // One could mess around with an invisible layer for each canvas element image above the canvas, and it seems to work
            // but that's a lot more complicated z-index wise and introduces other undesired side effects which need to be coded against.
            // It's less complicated to just set the title of the main container (its events trigger because the canvas is its descendant,
            // and the canvas is receiving events)
            const bloomCanvas = container.closest(
                kBloomCanvasSelector,
            ) as HTMLElement;

            if (bloomCanvas) {
                bloomCanvas.title = dataTitle;
            } else {
                console.assert(false, ".bloom-canvas expected but not found.");
            }
        }
    }
}

async function SetImageTooltip(bloomCanvas: HTMLElement) {
    const title = await DetermineImageTooltipAsync(bloomCanvas);

    // We use data-title to store what the tooltip should be, regardless of whether the tooltip should actually be currently visible
    // Use the real title attribute to show the tooltip only when desired
    // (e.g. show when no canvas element selected but hide when a canvas element is selected)
    bloomCanvas.setAttribute("data-title", title);

    UpdateImageTooltipVisibility(bloomCanvas);
}

// Corresponds with ImageApi.cs::HandleImageInfo
interface IImageInfoResponse {
    name: string;
    bytes: number;
    width: number;
    height: number;
    bitDepth: string;
}

// The screen a digital copy of this book is made for: the BloomPUB image limit the user set in
// Book Settings > BloomPUB > Resolution, which is the size the publish step shrinks images to.
// Undefined when the settings cannot be fetched, and then the tooltip says nothing about the
// size an image wants rather than quoting a screen this book may not use.
// Corresponds with BookSettingsApi.cs::HandleBookSettings, whose `publish` is PublishSettings.
async function getBloomPubImageLimitAsync(): Promise<
    IDigitalScreen | undefined
> {
    const result = await getWithConfigAsync<{
        publish?: {
            bloomPUB?: {
                imageSettings?: { maxWidth?: number; maxHeight?: number };
            };
        };
    }>("book/settings", {});
    if (!result) {
        return undefined;
    }
    return parseBloomPubImageLimit(result.data.publish);
}

async function DetermineImageTooltipAsync(
    bloomCanvas: HTMLElement,
): Promise<string> {
    const imgElement = getBackgroundImageFromBloomCanvas(bloomCanvas);

    if (!imgElement) {
        return "";
    }
    const url = GetRawImageUrl(imgElement);
    // Don't try to go getting image info for a built in Bloom image (like cogGrey.svg).
    // It'll just throw an exception.
    if (url.startsWith("/bloom/")) {
        return "";
    }

    const containerJQ = $(bloomCanvas);
    // The same size advice the AI image editor gets, so the two never disagree. On a
    // screen-sized page this asks for the container's share of a device screen instead of
    // 300 DPI, and print advice is then left out below because it would be misleading.
    //
    // Only a screen-sized page needs the book's BloomPUB image limit, so a paper page does
    // not pay for the extra request and passes null, which that path never looks at.
    const pageElement = bloomCanvas.closest(".bloom-page");
    const isDeviceLayout = !!pageElement && isDeviceLayoutPage(pageElement);
    const digitalScreen = isDeviceLayout
        ? await getBloomPubImageLimitAsync()
        : undefined;
    // A screen-sized page whose setting could not be read has nothing to size against, so it
    // gets no advice at all, exactly as a container that cannot be measured does.
    const suggestedTarget =
        isDeviceLayout && !digitalScreen
            ? null
            : getSuggestedImageTargetForContainer(
                  bloomCanvas,
                  digitalScreen ?? null,
              );
    // Whether this page is read on a screen rather than printed, which decides what the
    // rest of the tooltip may say. Taken from the layout rather than from suggestedTarget,
    // which is absent when the container or the setting could not be read.
    const isDigital = isDeviceLayout;
    const isPlaceHolder = isPlaceHolderImage(url);

    const result = await getWithConfigAsync<IImageInfoResponse>("image/info", {
        params: { image: url },
    });

    if (!result) {
        return "";
    }

    const imageFileInfo = result.data;
    let linesAboutThisFile: string;
    const fileFound = imageFileInfo.bytes >= 0;
    let dpiLine = "";
    if (isPlaceHolder) {
        linesAboutThisFile = "";
    } else if (!fileFound) {
        linesAboutThisFile = `${imageFileInfo.name} not found\n`;
    } else {
        const dpi = getDpi(
            bloomCanvas,
            imageFileInfo.width,
            imageFileInfo.height,
        );
        const bulletForDpi = dpi < 300 ? "⚠" : "✓";
        // removed because only devs care! Bit Depth: ${imageFileInfo.bitDepth.toString()}
        linesAboutThisFile = `Name: ${
            imageFileInfo.name
        } Size: ${getFileLengthString(imageFileInfo.bytes)} Dots: ${
            imageFileInfo.width
        } x ${imageFileInfo.height}\n\n`;
        // On a screen-sized page nothing is printed, so a printing DPI would only mislead.
        if (!isPlaceHolder && !isDigital) {
            dpiLine = `${bulletForDpi} This image would print at ${dpi} DPI.\n`;
        }
    }

    let targetLine = "";
    // digitalScreen is fetched exactly on a screen-sized page, so naming it here is both
    // the digital/paper test and what lets the line quote the screen's size.
    if (suggestedTarget && digitalScreen) {
        targetLine = `  • An image with ${suggestedTarget.width} x ${suggestedTarget.height} dots would fill this container on a ${digitalScreen.longEdgePx} x ${digitalScreen.shortEdgePx} screen.`;
    } else if (suggestedTarget) {
        targetLine = `  • An image with ${suggestedTarget.width} x ${suggestedTarget.height} dots would fill this container at ${kPrintDpi} DPI.`;
    }
    // Print resolution advice belongs only to a page that will be printed.
    const printAdviceLine = isDigital
        ? ""
        : `  • For print publications, you want between 300-600 DPI (Dots Per Inch).\n`;

    // This is really talking about the bloom-canvas, but for UI we'll stick with image container.
    const linesAboutThisContext =
        (isDigital
            ? `For the current page size:\n`
            : `For the current paper size:\n`) +
        `  • The image container is ${containerJQ.width()} x ${containerJQ.height()} dots.\n` +
        printAdviceLine +
        dpiLine +
        targetLine;

    // if there is a data-href, start with that url
    let hyperlinkInfo = "";
    const hyperlink = bloomCanvas.getAttribute("data-href");
    if (hyperlink) {
        // Enhance: we should eventually give book names and page numbers, but perhaps that will
        // require clicking something to see all that instead of doing that lookup just in case
        // someone looks at the tooltip.
        hyperlinkInfo = `Hyperlink: ${hyperlink}\n`; // don't worry about localization yet
    }
    return hyperlinkInfo + linesAboutThisFile + linesAboutThisContext;
}
function getDpi(
    container: HTMLElement,
    imageWidth: number,
    imageHeight: number,
): number {
    const containerJQ = $(container);

    const containerAspectRatio =
        containerJQ.width() / Math.max(1, containerJQ.height());
    const imageAspectRatio = imageWidth / Math.max(1, imageHeight);

    // Image is skinnier than the container, so the image will be
    // stretched/squeezed to fit the height of the container.
    if (imageAspectRatio < containerAspectRatio) {
        return Math.round(imageHeight / (containerJQ.height() / kBrowserDpi));
    }
    // Image is fatter than the container, so the image will be
    // stretched/squeezed to fit the width of the container.
    else {
        return Math.round(imageWidth / (containerJQ.width() / kBrowserDpi));
    }
}

function SetImageDisplaySizeIfCalledFor(container: JQuery, img: JQuery) {
    //const $container = $(containerDiv);
    // For Kyrgyzstan covers, we needed a white border around images.
    // object-fit:contain would leave the border of the image around the inside
    // of the parent, instead of around the fitted image. See
    // https://issues.bloomlibrary.org/youtrack/issue/BL-9460.
    // So this allows us to do things the old fashioned way, essentially
    // implementing object-fit ourselves, so that a style can be applied to add
    // a border that will fit snugly.

    if (container.hasClass("bloom-scale-with-code")) {
        const url = GetRawImageUrl(img);
        // Don't touch images for a built in Bloom image (like cogGrey.svg).
        if (url.startsWith("/bloom/")) {
            return;
        }
        // Fetching the image info and applying the size is ASYNCHRONOUS, so this fix-up is NOT complete
        // when SetupElements()/bootstrap() returns. Register a requestPageContent delay around it so any
        // save/capture in flight waits for the sizing to finish before reading the DOM. In particular
        // the off-screen book processor's captureContentForExternalProcessing() honors these delays, so
        // it captures the sized page rather than the un-sized one. Mirrors adjustBackgroundImageSize().
        wrapWithRequestPageContentDelay(async () => {
            const result = await getWithConfigAsync<IImageInfoResponse>(
                "image/info",
                { params: { image: GetRawImageUrl(img) } },
            );
            if (!result) {
                return;
            }
            const imageInfo = result.data;
            const containerAspectRatio =
                container.width() / Math.max(1, container.height());
            const imageAspectRatio =
                imageInfo.width / Math.max(1, imageInfo.height);

            // image is skinnier than the container
            if (imageAspectRatio < containerAspectRatio) {
                $(img).css(
                    "width",
                    `${container.height() * imageAspectRatio}px`,
                );
                $(img).css("height", "100%");
            }
            // image is fatter than the container
            else {
                $(img).css(
                    "height",
                    `${
                        imageInfo.height *
                        (container.width() / Math.max(1, imageInfo.width))
                    }px`,
                );
                $(img).css("width", "100%");
            }
            // This isn't actually needed once we have the height and width
            // here. However, when a new the book is previewed *before we've
            // had a chance to set this stuff*, it will look awful unless we
            // can put object-fit:contain on it. That won't make the border
            // fit tightly, but at least the image won't be distorted. So we
            // do set it that way in the stylesheet, and then overwrite that here once
            // we have the height and width set.
            $(img).css("object-fit", "cover");
        }, "SetImageDisplaySizeIfCalledFor");
    }
}

function getFileLengthString(bytes): string {
    const units = ["bytes", "kb", "mb"];
    for (let i = units.length; i-- > 0; ) {
        const unit = Math.pow(1024, i);
        if (bytes >= unit)
            //reviewSlog
            return (
                (Math.round((bytes / unit) * 100) / 100).toFixed(2).toString() +
                " " +
                units[i]
            );
        //return parseFloat(Math.round(bytes / unit * 100) / 100).toFixed(2) + ' ' + units[i];
    }
    return "";
}

// Gets the src attribute out of images, and the background-image:url() of everything else
export function GetRawImageUrl(imgOrDivWithBackgroundImage): string {
    if ($(imgOrDivWithBackgroundImage).hasAttr("src")) {
        return $(imgOrDivWithBackgroundImage).attr("src");
    }
    //handle divs with background-image in an inline style attribute
    if ($(imgOrDivWithBackgroundImage).hasAttr("style")) {
        const style = $(imgOrDivWithBackgroundImage).attr("style");
        // see http://stackoverflow.com/questions/9723889/regex-to-match-urls-in-inline-styles-div-style-url
        //var result = (/url\(\s*(['"]?)(.*?)\1\s*\)/.exec(style) || [])[2];
        // Various things don't expect this to return null or undefined, which the regex just might do.
        return (/url\s*\(\s*(['"]?)(.*?)\1\s*\)/.exec(style) || [])[2] ?? "";
    }
    return "";
}

/* appears to be unused
export function SetImageElementUrl(imgOrDivWithBackgroundImage, url) {
    if (imgOrDivWithBackgroundImage.tagName.toLowerCase() === "img") {
        imgOrDivWithBackgroundImage.src = url;
    } else {
        imgOrDivWithBackgroundImage.style =
            "background-image:url('" + url + "')";
    }
}
*/

// While the actual metadata is embedded in the images (Bloom/palaso does that), Bloom sticks some metadata in data-* attributes
// so that we can easily & quickly get to it here.
// Currently this button is only shown on top of background images, which are usually large enough for it.
// This function takes a parent element which is currently the body element.
export function SetupMetadataButton(parent: HTMLElement) {
    // This method is called from bloomEditing.ts / SetupElements with the body element.
    let bgImageCanvasElements: HTMLElement[] = [];
    if (parent.classList.contains(kBackgroundImageClass)) {
        bgImageCanvasElements.push(parent);
    } else {
        bgImageCanvasElements = Array.from(
            parent.getElementsByClassName(kBackgroundImageClass),
        ) as HTMLElement[];
    }
    for (const bgImageCanvasElement of bgImageCanvasElements) {
        const bloomCanvas = bgImageCanvasElement.parentElement as HTMLElement;
        for (const oldButton of Array.from(
            bloomCanvas.getElementsByClassName("editMetadataButton"),
        )) {
            oldButton.remove();
        }
        const container = bgImageCanvasElement.getElementsByClassName(
            kImageContainerClass,
        )[0] as HTMLElement;
        if (!container) {
            continue; // pathological
        }
        const img = getImageFromContainer(container);
        if (!img || !!isPlaceHolderImage(GetRawImageUrl(img))) continue; // placeholder, doesn't get one of these buttons.

        //review: should we also require copyright, illustrator, etc? In many contexts the id of the work-for-hire illustrator isn't available
        const copyright = img.getAttribute("data-copyright");

        // With the bloom-ui class present, we don't have to worry about removing this except when
        // this function is called again.
        let buttonClasses = `editMetadataButton imageButton bloom-ui`;
        let title = "Edit image credits, copyright, & license";
        let titleId = "EditTab.Image.EditMetadata";
        if (!copyright || copyright.length === 0) {
            buttonClasses += " imgMetadataProblem";
            title = "Image is missing information on Credits, Copyright";
            titleId = "EditTab.Image.MissingInfo";
        }
        const button = container.ownerDocument.createElement("button");
        button.className = buttonClasses;
        button.addEventListener("click", () => {
            // Don't do this before it gets clicked; might not be correct at the time we set up the handler.
            const url = img.getAttribute("src");
            // Launch via the workspace (top window) bundle, not this page iframe, so that saving
            // the metadata — which reloads the page iframe — doesn't tear the dialog down.
            getWorkspaceBundleExports().showCopyrightAndLicenseDialog(
                url ?? "",
            );
        });
        theOneLocalizationManager
            .asyncGetText(titleId, title, "tooltip text")
            .done((translation) => {
                const title = translation.replace(/'/g, "&apos;");
                button.title = title;
                bloomCanvas.prepend(button);
            })
            .fail(() => {
                button.title = title;
                bloomCanvas.prepend(button);
            });
    }
}

// Turn the src of an image into the file name we want to show a human in the alt text.
// Strips any query string, then undoes the URL encoding.
//
// decodeURIComponent, not decodeURI: decodeURI deliberately leaves the characters that are
// reserved in a URL (@ # $ & + , / : ; = ?) still escaped, so a file name like
// "This Image !@#$%^&().jpg" came out as the half-decoded "This Image !%40%23%24%^%26().jpg".
// It is a file name here, not a URL, so every escape should be undone.
export function getDisplayNameFromImageUrl(rawImageUrl: string): string {
    const nameWithoutQueryString = rawImageUrl.split("?")[0];
    try {
        return decodeURIComponent(nameWithoutQueryString);
    } catch {
        // decodeURIComponent throws on a stray '%' that isn't a valid escape, which a real file
        // name can certainly contain ("50%.jpg"). Such a name is already readable as it stands,
        // so show it unchanged rather than letting this throw and lose the alt text entirely.
        return nameWithoutQueryString;
    }
}

// The same test as EpubMaker.IsBranding in C#: marked as branding itself, or inside a data-book
// element that holds branding, such as "outside-back-cover-branding-bottom-html".
export function isBrandingImage(img: HTMLElement): boolean {
    return (
        img.classList.contains("branding") ||
        !!img.closest("[data-book*='branding']")
    );
}

// Instead of "missing", we want to show it in the right ui language. We also want the text
// to indicate that it might not be missing, just didn't load (this happens on slow machines)
function SetAlternateTextOnImages(element) {
    // Every branding image is optional, so one that is not there is not worth a message. Its alt
    // comes from the branding and is book-wide data: changing it here would get saved, and make
    // every visit to the page look like an edit to the whole book.
    if (isBrandingImage(element)) return;
    const rawImageUrl = GetRawImageUrl(element);
    if (rawImageUrl.length > 0) {
        if (isPlaceHolderImage(rawImageUrl)) {
            // We now use css to display the placeholder image instead of an actual placeHolder.png file,
            // but we are continuing to set and use  src=placeHolder.png to trigger place holder behavior. So we
            // don't expect to find a placeHolder.png file, and we don't want to display alt text.
            return;
        }
        //don't show this on the empty license image when we don't know the license yet
        const englishText =
            "This image, {0}, is missing or was loading too slowly."; // Also update HtmlDom.cs::IsPlaceholderImageAltText
        const decodedName = getDisplayNameFromImageUrl(rawImageUrl);
        // show English to start with in case localization never returns even a failure
        $(element).attr(
            "alt",
            theOneLocalizationManager.simpleFormat(englishText, [decodedName]),
        );
        theOneLocalizationManager
            .asyncGetText(
                "EditTab.Image.AltMsg",
                englishText,
                "message displayed when the image cannot be displayed",
                decodedName,
            )
            .done((translation) => {
                $(element).attr("alt", translation);
            })
            .fail(() => {
                $(element).attr(
                    "alt",
                    theOneLocalizationManager.simpleFormat(englishText, [
                        decodedName,
                    ]),
                );
            });
    } else {
        $(element).attr("alt", ""); //don't be tempted to show something like a '?' unless you fix the result when you have a custom book license on top of that '?'
    }
}

// Handle elements like the wordAndPicture container in the Picture Dictionary which have the class bloom-resizable.
// This method uses jQuery UI resizable to make it so.
export function SetupResizableElement(element) {
    $(element)
        .mouseenter(function () {
            $(this).addClass("ui-mouseOver");
        })
        .mouseleave(function () {
            $(this).removeClass("ui-mouseOver");
        });
    // When the outer container is resized, the inner bloom-canvas is resized with it.
    const bloomCanvas = $(element).find(kBloomCanvasSelector);
    // A Picture Dictionary Word-And-Image
    if ($(bloomCanvas).length > 0) {
        // This method gets called on elements that have class bloom-resizable, which at the moment
        // is only the wordAndPicture container in the Picture Dictionary. It contains a bloom-canvas,
        // typically just with a picture, but nothing prevents adding canvas elements to it.
        // The idea is to use jquery resizable on the outer element (the argument to this function)
        // which is expected to contain one bloom-canvas and typically some other text.
        // The bloom-canvas is resized by the same amount as the outer element (using jquery's
        // alsoResize). As with an orgami splitter move, we need some magic to make the main
        // image inside the canvas resize in real time, and any other bloom-canvas elements
        // adjust when the drag ends.
        // A previous comment talked about the reason for this strategy being to keep the
        // caption centered, but currently we are NOT centering it. However, it makes sense
        // to resize the picture and its captions together anyway. We at least want the text
        // boxes to stay the same size as the bloom-canvas.)
        const canvasElementManager = getCanvasElementManager();
        const img = $(bloomCanvas).find("img");
        $(element).resizable({
            handles: "nw, ne, sw, se",
            containment: "parent",
            alsoResize: bloomCanvas,
            start(e, ui) {
                canvasElementManager?.suspendCanvasElementEditing(
                    "forJqueryResize",
                );
            },
            stop(e, ui) {
                canvasElementManager?.resumeCanvasElementEditing();
            },
        });
    }
    // It actually IS a bloom-canvas. This old code expects it to directly contain
    // an img and does not account for canvas elements. With no wasy way to test, I'm not
    // going to attempt a full fix.
    else if ($(element).hasClass(kBloomCanvasClass)) {
        alert(
            "applying bloom-resizable to a bloom-canvas may not work. Code in bloomImages.SetupResizableElement needs updating",
        );
        const img = $(element).find("img");
        $(element).resizable({
            handles: "nw, ne, sw, se",
            containment: "parent",
        });
    }
    // some other kind of resizable. (JT Mar 2025: I don't think anything currently uses this,
    // so it has not been tested with any changes we've made in the last few years)
    else {
        $(element).resizable({
            handles: "nw, ne, sw, se",
            containment: "parent",
            stop: ResizeUsingPercentages,
            start: (e, ui) => {
                if (
                    $(ui.element).css("top") == "0px" &&
                    $(ui.element).css("left") == "0px"
                ) {
                    $(ui.element).data("doRestoreRelativePosition", "true");
                }
            },
        });
    }
}

//jquery resizable normally uses pixels. This makes it use percentages, which are mor robust across page size/orientation changes
function ResizeUsingPercentages(e, ui) {
    const parent = ui.element.parent();
    ui.element.css({
        width: (ui.element.width() / parent.width()) * 100 + "%",
        height: (ui.element.height() / parent.height()) * 100 + "%",
    });

    //after any resize jquery adds an absolute position, which we don't want unless the user has resized
    //so this removes it, unless we previously noted that the user had moved it
    if ($(ui.element).data("doRestoreRelativePosition")) {
        ui.element.css({
            position: "",
            top: "",
            left: "",
        });
    }
    $(ui.element).removeData("hadPreviouslyBeenRelocated");
}
