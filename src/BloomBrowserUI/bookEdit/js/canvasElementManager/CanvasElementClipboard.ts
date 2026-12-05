// Clipboard/paste helpers extracted from CanvasElementManager.
//
// This module owns the logic for pasting images from the clipboard into a bloom-canvas.

import { Point, PointScaling } from "../point";
import {
    IImageInfo,
    kMakeNewCanvasElement,
    changeImageInfo,
    notifyToolOfChangedImage,
} from "../bloomEditing";
import { wrapWithRequestPageContentDelay } from "../pageContentDelays";
import {
    commitPendingImageOperationUndo,
    prepareUndoForImageOperation,
} from "../ImageUndoManager";
import {
    getBackgroundCanvasElementFromBloomCanvas,
    isPlaceHolderImage,
    kImageContainerClass,
    SetupMetadataButton,
} from "../bloomImages";
import {
    adjustTarget,
    correctTabIndex,
    getActiveGameTab,
    playTabIndex,
    startTabIndex,
    wrongTabIndex,
} from "../../toolbox/games/GameTool";
import { postJson, get } from "../../../utils/bloomApi";
import { FeatureStatus } from "../../../react_components/featureStatus";
import { showRequiresSubscriptionDialogInEditView } from "../../../react_components/requiresSubscription";
import BloomMessageBoxSupport from "../../../utils/bloomMessageBoxSupport";
import {
    kBackgroundImageClass,
    kCanvasElementClass,
} from "../../toolbox/canvas/canvasElementConstants";
import { makeTargetAndMatchSize } from "../../toolbox/canvas/CanvasElementItem";
import { pageAllowsCanvasElements } from "../../toolbox/canvas/canvasElementDomUtils";
import { getTarget } from "bloom-player";
import $ from "jquery";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import { CanvasSnapProvider } from "./CanvasSnapProvider";
import { setCanvasElementRotation } from "./canvasElementRotation";

export interface ICanvasElementClipboardHost {
    getActiveOrFirstBloomCanvasOnPage: () => HTMLElement | null;
    getActiveElement: () => HTMLElement | undefined;

    adjustBackgroundImageSize: (
        bloomCanvas: HTMLElement,
        bgCanvasElement: HTMLElement,
        useSizeOfNewImage: boolean,
    ) => void;

    adjustContainerAspectRatio: (
        canvasElement: HTMLElement,
        useSizeOfNewImage?: boolean,
    ) => void;

    addPictureCanvasElement: (
        location: Point,
        bloomCanvasJQuery: JQuery,
        rightTopOffset?: string,
        imageInfo?: {
            imageId: string;
            src: string; // must already appropriately URL-encoded.
            copyright: string;
            creator: string;
            license: string;
        },
        size?: { width: number; height: number },
        doAfterElementCreated?: (newElement: HTMLElement) => void,
    ) => HTMLElement;

    setDoAfterNewImageAdjusted: (callback: (() => void) | undefined) => void;
}

export class CanvasElementClipboard {
    private host: ICanvasElementClipboardHost;
    private snapProvider: CanvasSnapProvider;
    private minWidth: number;
    private minHeight: number;

    public constructor(
        host: ICanvasElementClipboardHost,
        snapProvider: CanvasSnapProvider,
        minWidth: number,
        minHeight: number,
    ) {
        this.host = host;
        this.snapProvider = snapProvider;
        this.minWidth = minWidth;
        this.minHeight = minHeight;
    }

    private static getPasteImageApiErrorMessage(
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
            const candidateKeys = [
                "message",
                "Message",
                "error",
                "Error",
                "text",
            ];
            for (const key of candidateKeys) {
                const keyValue = valueRecord[key];
                if (
                    typeof keyValue === "string" &&
                    keyValue.trim().length > 0
                ) {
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

    private static handlePasteImageApiError(responseOrError: unknown): void {
        const message =
            CanvasElementClipboard.getPasteImageApiErrorMessage(
                responseOrError,
            ) ??
            theOneLocalizationManager.getText(
                "EditTab.NoImageFoundOnClipboard",
                "Bloom did not find an image on your clipboard. Copy one first, then paste again.",
            );
        BloomMessageBoxSupport.CreateAndShowSimpleMessageBoxWithLocalizedText(
            message,
        );
    }

    // This is called when the user pastes an image from the clipboard (Ctrl+V or the top-bar
    // Paste button). It works on the bloom canvas that has the active element, or the first one
    // on the page if no element is active. (If there is no canvas, it returns false.)
    // The rules the paste then follows, in the order finishPasteImageFromClipboard() applies them:
    // 1. If the canvas holds nothing but a background that is still a placeholder, that
    //    background becomes the pasted image.
    // 2. If an image canvas element is selected (background or overlay), its image is replaced.
    // 3. If the page cannot hold canvas elements at all — a standard-layout xmatter page, e.g. a
    //    Standard Layout front cover — its background image is replaced, even if it already holds
    //    a real image and nothing is selected, since an overlay is not an option there (BL-16542).
    // 4. Otherwise, if canvas is allowed by the subscription tier, add the image as a canvas/game
    //    item. Make it up to 1/3 width and 1/3 height of the canvas, roughly centered on the
    //    canvas. Is it a draggable item? Yes, if we are in the "Start" mode of a game.
    //    In that case, we put it a bit higher and further left, so there is room for the target.
    //    Otherwise it's just a normal canvas overlay item (restricted to the appropriate state,
    //    if we're in the Correct or Wrong state of a game).
    // Note that a background holding a real image is left alone on a page that does allow
    // overlays; select it first if you want to replace it there.
    public pasteImageFromClipboard(): boolean {
        const bloomCanvas = this.host.getActiveOrFirstBloomCanvasOnPage();
        if (!bloomCanvas) {
            return false; // No canvas to paste into.
        }
        const activeGameTab = getActiveGameTab();
        if (activeGameTab === playTabIndex) {
            // Can't paste an image into the play tab.
            return false;
        }

        this.postPasteImageRequest();

        return true;
    }

    private postPasteImageRequest(): void {
        // The rest of the job happens after the C# code calls changeImage(), passing this fake ID along
        // with the rest of the information about the new image. The special ID causes a call back to
        // finishPastingImageFromClipboard() with the real image information.
        postJson(
            "editView/pasteImage",
            {
                imageId: kMakeNewCanvasElement,
                imageSrc: "",
                imageIsGif: false,
            },
            undefined,
            CanvasElementClipboard.handlePasteImageApiError,
        );
    }

    // Put a pasted image into an image that is already on the page, then bring the canvas
    // element up to date the way the ordinary (non-clipboard) image-change path does.
    // changeImage() in bloomEditing.ts routes through
    // CanvasElementManager.updateCanvasElementForChangedImage(), which fixes the geometry and,
    // for a background image, rebuilds the copyright/metadata button. The clipboard path gets
    // dispatched here before that happens, so it has to do the equivalent itself; forgetting
    // the metadata button is what BL-16605 was about.
    // Only background images have a metadata button (see SetupMetadataButton), so there is
    // nothing to refresh on the overlay path.
    // Like changeImage(), it records an undo step that puts the old picture back, when the
    // change is undoable.
    private replaceImageInCanvasElement(
        bloomCanvas: HTMLElement,
        canvasElement: HTMLElement,
        img: HTMLImageElement,
        imageInfo: IImageInfo,
    ): void {
        const undoable = imageInfo.undoable === "true";
        if (undoable) {
            prepareUndoForImageOperation(img);
        }
        changeImageInfo(img, imageInfo);
        // As in updateCanvasElementForChangedImage(), the new picture starts upright and
        // uncropped: the old picture's rotation, mirror and crop, and the rotation of its box,
        // do not carry over to it.
        img.style.width = "";
        img.style.height = "";
        img.style.left = "";
        img.style.top = "";
        img.style.transform = "";
        setCanvasElementRotation(canvasElement, 0);
        if (canvasElement.classList.contains(kBackgroundImageClass)) {
            this.host.adjustBackgroundImageSize(
                bloomCanvas,
                canvasElement,
                true,
            );
            // changeImageInfo() has already set src and the data-copyright/creator/license
            // attributes synchronously, so the button we build now reflects the new image.
            SetupMetadataButton(canvasElement);
        } else {
            this.host.adjustContainerAspectRatio(canvasElement, true);
            adjustTarget(canvasElement, getTarget(canvasElement));
        }
        if (undoable) {
            commitPendingImageOperationUndo(img);
        }
        notifyToolOfChangedImage(img);
    }

    public finishPasteImageFromClipboard(imageInfo: IImageInfo): void {
        const bloomCanvas = this.host.getActiveOrFirstBloomCanvasOnPage()!;
        const canvasElements =
            bloomCanvas.getElementsByClassName(kCanvasElementClass);
        // If it's an empty canvas, make this its background image.  An empty canvas may already
        // have a background placeholder image, but no other content.  See BL-16542.
        // A possible special case is the custom game page, where the only canvas element is the
        // header. But that works out to our advantage, since we think a background is unlikely
        // in games, and would prefer to interpret the pasted image as a game item.
        if (
            canvasElements.length === 1 &&
            canvasElements[0].classList.contains(kBackgroundImageClass)
        ) {
            const bgimg = canvasElements[0].getElementsByTagName("img")[0];
            // Use the shared placeholder test rather than an exact match on the src: at
            // runtime a placeholder src is not always the bare "placeHolder.png" we write
            // into the templates, and every other place in the code that asks "is this
            // still empty?" goes through isPlaceHolderImage().
            const src = bgimg?.getAttribute("src");
            if (bgimg && (!src?.trim() || isPlaceHolderImage(src))) {
                this.replaceImageInCanvasElement(
                    bloomCanvas,
                    canvasElements[0] as HTMLElement,
                    bgimg,
                    imageInfo,
                );
                return;
            }
        }

        // If an image canvas element is currently selected, replace its image rather than
        // creating a new overlay on top of it. This applies whether the selected element is the
        // background image (as when a Standard Layout cover's picture is selected) or an overlay,
        // and whether or not it currently holds a placeholder. It matches the behavior of the
        // image context menu's Paste command and the expectation that pasting onto a selected
        // image replaces that image. See BL-16542.
        const activeElement = this.host.getActiveElement();
        if (activeElement) {
            const img = activeElement
                .getElementsByClassName(kImageContainerClass)[0]
                ?.getElementsByTagName("img")[0];
            if (img) {
                // Reuse the shared helper rather than duplicating its geometry sequence, so the
                // background-image case also rebuilds the copyright/metadata button (BL-16605).
                // Inlining the geometry-only steps here previously skipped that rebuild.
                this.replaceImageInCanvasElement(
                    bloomCanvas,
                    activeElement as HTMLElement,
                    img,
                    imageInfo,
                );
                return;
            }
        }

        // Reaching here means nothing suitable was selected. On a page that cannot hold canvas
        // elements — a standard-layout xmatter page, classically a Standard Layout front cover —
        // "paste as a new overlay" is not a thing, so a paste can only mean "replace this page's
        // picture", even when that picture is a real image rather than a placeholder. See BL-16542.
        // This is not gated on the canvas subscription feature: replacing the cover picture is not
        // the overlay feature.
        const page = bloomCanvas.closest(".bloom-page");
        if (!pageAllowsCanvasElements(page)) {
            const bgCanvasElement =
                getBackgroundCanvasElementFromBloomCanvas(bloomCanvas);
            if (bgCanvasElement) {
                const bgImg = bgCanvasElement
                    .getElementsByClassName(kImageContainerClass)[0]
                    ?.getElementsByTagName("img")[0];
                if (bgImg) {
                    this.replaceImageInCanvasElement(
                        bloomCanvas,
                        bgCanvasElement,
                        bgImg,
                        imageInfo,
                    );
                }
            }
            // Return either way: we must never add a canvas element to a page that can't hold one.
            return;
        }

        // Otherwise we will add a new canvas element...but only if subscription allows it.
        // Keep this wrapper even though adjustContainerAspectRatio now manages its own image-load delay.
        // This branch still has a separate async feature-status request before we even know whether a
        // new element will be created. Without this wrapper, requestPageContent can run before the
        // callback adds the pasted element or decides to show the subscription dialog instead.
        wrapWithRequestPageContentDelay(
            () =>
                new Promise<void>((resolve) => {
                    get(
                        "features/status?featureName=canvas&forPublishing=false",
                        (c) => {
                            const features = c.data as FeatureStatus;
                            if (features.enabled) {
                                // If the feature is enabled, we can proceed with adding the canvas element.
                                const width = Math.max(
                                    this.snapProvider.getSnappedX(
                                        bloomCanvas.offsetWidth / 3,
                                        undefined,
                                    ),
                                    this.minWidth,
                                );
                                const height = Math.max(
                                    this.snapProvider.getSnappedY(
                                        bloomCanvas.offsetHeight / 3,
                                        undefined,
                                    ),
                                    this.minHeight,
                                );
                                if (
                                    width > bloomCanvas.offsetWidth ||
                                    height > bloomCanvas.offsetHeight
                                ) {
                                    // Can't paste image into such a tiny canvas
                                    resolve();
                                    return;
                                }

                                const activeGameTab = getActiveGameTab();
                                let positionX =
                                    (bloomCanvas.offsetWidth - width) / 2;
                                let positionY =
                                    (bloomCanvas.offsetHeight - height) / 2;
                                if (activeGameTab === startTabIndex) {
                                    // If we're in the start tab, we want to put it further towards the top left,
                                    // so there is room for the target.
                                    positionX = positionX / 2;
                                    positionY = positionY / 2;
                                }
                                const { x: adjustedX, y: adjustedY } =
                                    this.snapProvider.getPosition(
                                        undefined,
                                        positionX,
                                        positionY,
                                    );
                                const positionInBloomCanvas = new Point(
                                    adjustedX,
                                    adjustedY,
                                    PointScaling.Scaled,
                                    "pasteImageFromClipboard",
                                );

                                this.host.addPictureCanvasElement(
                                    positionInBloomCanvas,
                                    $(bloomCanvas),
                                    undefined,
                                    imageInfo,
                                    { width, height },
                                    (newCanvasElement) => {
                                        const applyBehaviorByGameTab: Record<
                                            number,
                                            (element: HTMLElement) => void
                                        > = {
                                            [startTabIndex]: (
                                                element: HTMLElement,
                                            ) => {
                                                // make it a draggable, with a target.
                                                // We want to do this after its shape and position are stable, so we arrange for a callback
                                                // after the aspect ratio is adjusted.
                                                // (It would be nice to do this using async and await, or by passing this action as a param
                                                // all the way down to adjustContainerAspectRatio, but there are eight layers of methods
                                                // and at least one settimeout in between, and if each has to await the others, yet other
                                                // callers of those methods have to become async. It would be a mess.)
                                                // We do this as an action passed to addPictureCanvasElement so that doAfterNewImageAdjusted
                                                // is set before the call to adjustContainerAspectRatio, which would be hard to guarantee
                                                // if we did it after the call to addPictureCanvasElement.
                                                this.host.setDoAfterNewImageAdjusted(
                                                    () => {
                                                        makeTargetAndMatchSize(
                                                            element,
                                                        );
                                                    },
                                                );
                                            },
                                            [correctTabIndex]: (
                                                element: HTMLElement,
                                            ) => {
                                                element.classList.add(
                                                    "drag-item-correct",
                                                );
                                            },
                                            [wrongTabIndex]: (
                                                element: HTMLElement,
                                            ) => {
                                                element.classList.add(
                                                    "drag-item-wrong",
                                                );
                                            },
                                        };
                                        const applyBehavior =
                                            applyBehaviorByGameTab[
                                                activeGameTab
                                            ];
                                        if (applyBehavior) {
                                            applyBehavior(newCanvasElement);
                                        }
                                    },
                                );
                                notifyToolOfChangedImage();
                            } else {
                                // If the feature is not enabled, we need to show the subscription dialog.
                                showRequiresSubscriptionDialogInEditView(
                                    "canvas",
                                );
                            }
                            resolve();
                        },
                        () => {
                            resolve();
                        },
                    );
                }),
            "pasteImageFromClipboardAddCanvasElement",
        );
    }
}
