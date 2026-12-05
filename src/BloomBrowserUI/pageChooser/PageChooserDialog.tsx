import { css } from "@emotion/react";

import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { get, postBoolean, postData } from "../utils/bloomApi";
import WebSocketManager from "../utils/WebSocketManager";
import {
    BloomDialog,
    DialogTitle,
    DialogMiddle,
} from "../react_components/BloomDialog/BloomDialog";
import { useL10n } from "../react_components/l10nHooks";
import { getBloomApiPrefix } from "../utils/bloomApi";
import { getToolboxBundleExports } from "../bookEdit/js/workspaceFrames";
import SelectedTemplatePageControls from "./selectedTemplatePageControls";
import TemplateBookPages from "./TemplateBookPages";
import { ShowEditViewDialog } from "../bookEdit/workspaceRoot";
import axios from "axios";
import { getFeatureStatusAsync } from "../react_components/featureStatus";
import {
    kBloomCanvasClass,
    kBloomCanvasSelector,
} from "../bookEdit/toolbox/canvas/canvasElementConstants";

interface IPageChooserDialogProps {
    forChooseLayout: boolean;
    // For Choose Different Layout opened from the page list: the page whose layout is to change.
    // C# changes it only if it is still the current page.
    pageToChangeId?: string;
}

export interface ITemplateBookInfo {
    templateBookFolderUrl: string;
    templateBookPath: string;
}

export interface ITemplateBook {
    pageToolId: any;
    path: string;
    url: string;
    dom: HTMLElement | undefined;
    pages: HTMLElement[];
    id: string; // from meta bloomBookId
}

export interface IBookGroup {
    title: string;
    books: ITemplateBook[];
    errorPath: string; // nonempty if there was an error loading one of the books or parsing it
}

export const getPageLabel = (templatePageDiv: HTMLDivElement): string => {
    const labelList = templatePageDiv.getElementsByClassName("pageLabel");
    return labelList.length > 0
        ? (labelList[0] as HTMLDivElement).innerText.trim()
        : "";
};

export const getTemplatePageImageSource = (
    templateBookFolderUrl: string,
    pageLabel: string,
    orientation: string,
): string => {
    // The result may actually be a png file or an svg, and there may be some delay while the png is generated.

    const urlPrefix = getBloomApiPrefix();

    //NB:  without the generateThumbnailIfNecessary=true, we can run out of worker threads and get deadlocked.
    //See EnhancedImageServer.IsRecursiveRequestContext
    return (
        `${urlPrefix}pageTemplateThumbnail?path=` +
        encodeURIComponent(templateBookFolderUrl) +
        "/template/" +
        encodeURIComponent(pageLabel) +
        // Previously, we checked for a square size and sent "-square" here.
        // But we don't actually have any square thumbnails we ship,
        // so that caused all the thumbnails to be generated.
        // It looks *much* better to just show the portrait ones.
        (orientation === "landscape" ? "-landscape" : "") +
        ".svg?generateThumbnailIfNecessary=true"
    );
};

// To test the AddPage/ChangeLayout dialog in devtools, type 'workspaceBundle.showPageChooserDialog(false)' in
// the Console. Substitute 'true' for the ChangeLayout dialog.

// latest version of the expected JSON initialization string (from PageTemplatesApi.HandleTemplatesRequest)
// "{\"defaultPageToSelect\":\"(guid of template page)\",
//   \"orientation\":\"landscape\",
//   \"groups\":[{\"templateBookFolderUrl\":\"/bloom/localhost/C$/BloomDesktop/DistFiles/factoryGroups/Templates/Basic Book\",
//                     \"templateBookUrl\":\"/bloom/localhost/C$/BloomDesktop/DistFiles/factoryGroups/Templates/Basic Book/Basic Book.htm\"}]}"

export const PageChooserDialog: React.FunctionComponent<
    IPageChooserDialogProps
> = (props) => {
    const [open, setOpen] = useState(true);

    const closeDialog = () => {
        WebSocketManager.closeSocket("page-chooser");
        setOpen(false);
    };

    // If this is false, we get a react render loop and error.
    // Probably because BloomDialog's underlying MUI dialog is already draggable.
    // In any case, the resulting dialog IS draggable.
    const disableDragging = true;

    const key = props.forChooseLayout
        ? "EditTab.AddPageDialog.ChooseLayoutTitle"
        : "EditTab.AddPageDialog.Title";

    const english = props.forChooseLayout
        ? "Choose Different Layout..."
        : "Add Page...";

    const dialogTitle = useL10n(english, key);
    const [selectedTemplateBookPath, setSelectedTemplateBookPath] = useState<
        string | undefined
    >(undefined);
    const [defaultPageId, setDefaultPageId] = useState<string | undefined>(
        undefined,
    );
    const [orientation, setOrientation] = useState("portrait");
    const [templateBooks, setTemplateBooks] = useState<ITemplateBookInfo[]>([]);
    const [selectedTemplatePageDiv, setSelectedTemplatePageDiv] = useState<
        HTMLDivElement | undefined
    >(undefined);

    // Tell C# to lock the workspace tabs while the dialog is up.
    useEffect(() => {
        if (open === undefined) return;

        postBoolean("editView/setModalState", open);
    }, [open]);

    const [bookData, setBookData] = useState<IBookGroup[]>([]);

    // The purpose of this callback:
    //   1) If TemplateBookPages goes to find a template page .svg file, and there isn't one for a
    //      particular page, the thumbnailer will attempt to generate one.
    //   2) When the thumbnailer returns from its task, this allows us to display the newly created
    //      thumbnail.
    const thumbnailUpdatedListener = useCallback((e) => {
        if (e.id !== "thumbnail-updated") {
            return;
        }
        const updatedThumbUrl = ((e as any).src as string).replace(/%21/g, "!");
        const images = document.getElementsByTagName("img");
        for (let i = 0; i < images.length; i++) {
            const img = images[i];
            const imgSrc = img.src.replace(/%2F/g, "/");
            // The 'if' condition here is to make sure we're dealing with the correct image element.
            // We use 'startsWith' because the original 'imgSrc' has the parameter
            // "?generateThumbnailIfNecessary=true" tacked onto the end
            // [See getTemplatePageImageSource()], whereas 'updatedThumbUrl' is just the url
            // to the updated thumbnail image.
            if (imgSrc.startsWith(updatedThumbUrl)) {
                // We want a random thing without a decimal, which gets treated as a file extension.
                const newSrc =
                    imgSrc +
                    "?reload=" +
                    (Math.random() * 100000000).toFixed(0);
                // Force the image to be reloaded by replacing its src attribute with something different.
                img.src = newSrc;
            }
        }
    }, []);

    useEffect(() => {
        WebSocketManager.addListener("page-chooser", thumbnailUpdatedListener);
        get("pageTemplates", (result) => {
            const results = result.data;
            setDefaultPageId(results["defaultPageToSelect"]);
            setOrientation(results["orientation"]);
            setTemplateBooks(
                results["templateBooks"].filter(
                    (book: ITemplateBookInfo) =>
                        !props.forChooseLayout ||
                        (!book.templateBookPath.includes("Games") &&
                            !book.templateBookPath.includes("Activity")),
                ),
            );
        });
        return () => {
            WebSocketManager.removeListener(
                "page-chooser",
                thumbnailUpdatedListener,
            );
        };
    }, [thumbnailUpdatedListener]);

    // Here we grab the actual html file contents so we can process what's
    // available to us in terms of template pages and the content of those pages (especially for the
    // "change layout" functionality).
    // Theoretically a lot more of the processing of template books and their pages could be done on
    // the C# side of things. Then we could just pass a JSON array (perhaps) of template page data.
    // I think that's beyond the scope of what I'm trying to do right now, but it could be tackled later.
    useEffect(() => {
        if (templateBooks.length === 0) return;
        // we're going to run this function once, now. Being async, it won't finish before the
        // useEffect function finishes. But that's fine; when we get the data, we'll call setBookData
        // and that will trigger another render.
        const getTemplateFileDataAsync = async () => {
            const bookData: IBookGroup[] = [];
            // optimize: could we do this in parallel somehow?
            for (const bookInfo of templateBooks) {
                let title = "";
                let dom: HTMLElement | undefined = undefined;
                let pages: HTMLElement[] = [];
                let errorPath = "";
                let id = "";
                let pageToolId = "";
                try {
                    const result = await axios.get(
                        getBloomApiPrefix(false) +
                            encodeURIComponent(bookInfo.templateBookPath),
                    );
                    const fullDom = new DOMParser().parseFromString(
                        result.data,
                        "text/html",
                    );
                    dom = fullDom.body;
                    title =
                        dom
                            .querySelector("div[data-book='bookTitle']")
                            ?.textContent?.trim() ?? "";
                    pages = Array.from(dom.querySelectorAll(".bloom-page"));
                    pages = pages.filter(
                        (page) =>
                            !page.getAttribute(
                                "data-initial-page-orientation",
                            ) ||
                            page.getAttribute(
                                "data-initial-page-orientation",
                            ) === orientation,
                    );
                    id =
                        fullDom.head
                            .querySelector(`meta[name="bloomBookId"]`)
                            ?.getAttribute("content") ?? "";

                    pageToolId =
                        fullDom.head
                            .querySelector(`meta[name="pageToolId"]`)
                            ?.getAttribute("content") ?? "";
                } catch (error) {
                    console.error(error);
                    // We couldn't load a template file that the JSON says should be there.
                    // Just display a message. This should be vanishingly rare except just possibly
                    // during development, so I'm not worried that we can only handle one error book.
                    errorPath = bookInfo.templateBookPath;
                }
                const bookGroup = bookData.find((b) => b.title === title);
                const book = {
                    path: bookInfo.templateBookPath,
                    url: bookInfo.templateBookFolderUrl,
                    dom,
                    pages,
                    id,
                    pageToolId,
                };
                if (bookGroup) {
                    bookGroup.books.push(book);
                } else {
                    bookData.push({
                        title,
                        books: [book],
                        errorPath,
                    });
                }
            }
            // Note that this happens considerably later, when all the axios calls have returned
            // and all the books been processed.
            // Sort all but the first group by title.
            // (This wasn't necessary when each book was its own group because the titles matched the
            // file names and we sort the files on the C# side. But C# can't get at the titles without doing its
            // own parsing. So we sort them here. The first one, however, is the template that this
            // book was made from, and we want it to stay first.)
            const booksToSort = bookData.slice(1);
            booksToSort.sort((a, b) => a.title.localeCompare(b.title));

            if (
                bookData[0].books[0].pages.filter(
                    (elem) =>
                        elem.id && elem.getAttribute("data-page") === "extra",
                ).length === 0
            ) {
                // The first book (often the template the book was made from) has no pages
                // that can be used in this dialog. It won't show. For such books we want
                // the basic pages book to be first. First, find that book.
                const basicBookIndex = booksToSort.findIndex(
                    // Basic book should always be the first (and only) book in its group
                    (x) =>
                        x.books[0].id ===
                        "056B6F11-4A6C-4942-B2BC-8861E62B03B3",
                );
                if (basicBookIndex >= 0) {
                    // paranoia
                    //we'll remove it and later use it in place of the old first book.
                    const basicBook = booksToSort.splice(basicBookIndex, 1)[0];
                    // if the first book has a value it wants set on data-tool-id for
                    // the pages from basic book, add them.
                    // Note that adding them here will not directly cause them to be
                    // in the added pages, because the source for the cloning is the
                    // C# version of the corresponding page. We do some extra magic
                    // to send it to the add page API. But setting it here is the
                    // source that magic works from, and one day we might be making
                    // the clone directly from the DOM here, so it's good to put it in.
                    const pageToolId = bookData[0].books[0].pageToolId;
                    if (pageToolId)
                        basicBook.books[0].pages.forEach((page) => {
                            page.setAttribute("data-tool-id", pageToolId);
                        });
                    setBookData([basicBook, ...booksToSort]);
                }
            } else {
                setBookData([bookData[0], ...booksToSort]);
            }
        };
        // deliberately not awaited. When we have all the data, setBookData will cause another render.
        getTemplateFileDataAsync();
    }, [templateBooks]);

    const getToolId = (templatePageDiv: HTMLDivElement | undefined): string => {
        if (templatePageDiv) {
            const pageToolId = getAttributeStringSafely(
                templatePageDiv,
                "data-tool-id",
            );
            if (pageToolId) {
                return pageToolId;
            }
            const featureName = getAttributeStringSafely(
                templatePageDiv,
                "data-feature",
            );
            if (featureName === "canvas") {
                const canvas =
                    templatePageDiv.querySelector(kBloomCanvasSelector);
                const canvasToolId = (canvas as Element)?.getAttribute(
                    "data-tool-id",
                );
                if (canvasToolId) {
                    return canvasToolId;
                }
            }
        }
        return "";
    };

    // "Safely" from a type-checking point of view. The calling code is responsible
    // to make sure that empty string is handled.
    const getTextOfFirstElementByClassNameSafely = (
        element: Element,
        className: string,
    ): string => {
        if (!element) {
            return "";
        }
        const queryResult = element.querySelector("." + className);
        if (!queryResult) {
            return "";
        }
        const text = (queryResult as Element).textContent;
        return text ? text : "";
    };

    const isDigitalOnly = (templatePageDiv: HTMLElement): boolean => {
        const classList = templatePageDiv.classList;
        return (
            classList.contains("bloom-nonprinting") &&
            !classList.contains("bloom-noreader")
        );
    };

    const learnMoreLink = selectedTemplatePageDiv
        ? getAttributeStringSafely(selectedTemplatePageDiv, "help-link")
        : "";

    const getPageDescription = (templatePageDiv: HTMLElement): string => {
        return getTextOfFirstElementByClassNameSafely(
            templatePageDiv,
            "pageDescription",
        );
    };

    const templatePageClickHandler = (
        selectedPageDiv: HTMLDivElement,
        selectedTemplateBookUrl: string,
    ): void => {
        setSelectedTemplatePageDiv(selectedPageDiv);
        setSelectedTemplateBookPath(selectedTemplateBookUrl);
    };

    // Double-click handler should select a template page and then do the default action, if possible.
    const templatePageDoubleClickHandler = (
        selectedPageDiv: HTMLDivElement,
    ): void => {
        executeDoubleClickActionAsync(selectedPageDiv);
    };

    // N.B. The double click handler in the inner component does the single-click actions first.
    async function executeDoubleClickActionAsync(
        selectedPageDiv: HTMLDivElement,
    ) {
        // If the page has a feature, ensure the user has permission to use it.
        const featureName =
            selectedPageDiv.getAttribute("data-feature") || undefined;
        if (featureName) {
            const featureStatus = await getFeatureStatusAsync(featureName);
            if (!featureStatus || !featureStatus.enabled) return;
        }

        const convertAnywayCheckbox = document.getElementById(
            "convertAnywayCheckbox",
        ) as HTMLInputElement;
        const convertWholeBookCheckbox = document.getElementById(
            "convertWholeBookCheckbox",
        ) as HTMLInputElement;
        const bookPath = selectedTemplateBookPath
            ? selectedTemplateBookPath
            : "";
        handleAddPageOrChooseLayoutButtonClick(
            props.forChooseLayout,
            selectedPageDiv.id,
            bookPath,
            convertAnywayCheckbox ? convertAnywayCheckbox.checked : false,
            willLoseData(selectedPageDiv),
            convertWholeBookCheckbox ? convertWholeBookCheckbox.checked : false,
            props.forChooseLayout ? -1 : 1,
            getToolId(selectedPageDiv),
            getToolId(selectedPageDiv),
        );
    }

    const getTemplateBooks = (): JSX.Element[] | undefined => {
        if (bookData.length === 0) {
            return undefined;
        }
        return bookData.map((titleGroup, index) => {
            return (
                <TemplateBookPages
                    selectedPageId={
                        selectedTemplatePageDiv
                            ? selectedTemplatePageDiv.id
                            : undefined
                    }
                    defaultPageIdToSelect={
                        selectedTemplatePageDiv ? undefined : defaultPageId
                    }
                    firstGroup={index === 0}
                    titleGroup={titleGroup}
                    orientation={orientation}
                    forChooseLayout={props.forChooseLayout}
                    // This is a bit dubious. It allows a TemplateBookPages component to be reused
                    // for a different titleGroup at the same position. If something causes us to
                    // re-parse the template books, we'll get a new titleGroup at the same index.
                    // It will probably have the same content, since there's no way for the templates
                    // list to change while the dialog is open. But the fact that it's a different
                    // object instance can cause problems, as happened in BL-13948. I don't see how
                    // to improve it, though. A new titleGroup will probably have the same title, and
                    // key has to be a number or string. I don't think we have any current situation
                    // that re-parses the template books while the dialog is open, so I'm leaving it
                    // for now. https://stackoverflow.com/questions/31394774/reactjs-using-object-ref-as-key
                    // has some ideas that may be useful if we ever need to fix this.
                    key={index}
                    onTemplatePageSelect={templatePageClickHandler}
                    onTemplatePageDoubleClick={templatePageDoubleClickHandler}
                />
            );
        });
    };

    // It doesn't work to put this scrolling-on-selection mechanism in TemplateBookPages, because we need
    // the entire dialog (left half anyway) to render before we scroll, otherwise we may end up rendering
    // another group above the selected one and scrolling it off the screen again.
    useEffect(() => {
        // In order to scroll predictably to the last page added when we open the dialog, we must ensure that
        // all of the axios calls to get the pages of the various templates have returned BEFORE we try to scroll.
        if (bookData.length === 0) return;
        const selectedNode = document.getElementsByClassName(
            "selectedTemplatePage",
        )[0];
        // If the original initializationObject defined the optional 'defaultPageToSelect', then it will be
        // loaded into 'defaultPageId' and that page selected on rendering it. Here we scroll to show it.
        // There's no point in scrolling on every select, since the user has to see a page to click on it.
        if (selectedNode && defaultPageId === selectedTemplatePageDiv?.id) {
            selectedNode.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
            });
        }
        // We were having trouble with the scrolling to the last page added being triggered before some of
        // the earlier (in the list) template books had loaded their pages. Now we wait until all of the
        // template books have returned from their respective axios calls with their pages (or errored out).
        // This keeps the scrolling linked to the actual size of the dialog, since the groupDisplay section
        // of the dialog grows to accomodate all the pages as it's being rendered.
    }, [defaultPageId, selectedTemplatePageDiv, bookData.length]);

    // Return true if choosing the current layout will cause loss of data
    const willLoseData = (
        templatePageDiv: HTMLDivElement | undefined,
    ): boolean => {
        if (templatePageDiv === undefined) {
            return true;
        }
        const selectedTemplateTranslationGroupCount =
            countTranslationGroupsForChangeLayout(templatePageDiv);
        // Bloom canvases are never nested!
        const selectedTemplateBloomCanvasCount =
            templatePageDiv.getElementsByClassName(kBloomCanvasClass).length;
        const selectedTemplateVideoCount = countEltsOfClassNotInBloomCanvas(
            templatePageDiv,
            "bloom-videoContainer",
        );
        const selectedTemplateWidgetCount = countEltsOfClassNotInBloomCanvas(
            templatePageDiv,
            "bloom-widgetContainer",
        );

        const page = window.parent.document.getElementById(
            "page",
        ) as HTMLIFrameElement;
        const current =
            page && page.contentWindow
                ? page.contentWindow.document.body
                : undefined;
        if (!current) {
            return true;
        }
        const currentTranslationGroupCount =
            countTranslationGroupsForChangeLayout(current);
        const currentBloomCanvasCount =
            current.getElementsByClassName(kBloomCanvasClass).length;
        // ".bloom-videoContainer:not(.bloom-noVideoSelected)" is not working reliably as a selector.
        // It's also insufficient if we allow the user to change multiple pages at once to look at
        // only the current page for content.  Not checking for actual video content matches what is
        // done for text and pictures, and means that the check is equally valid for any number of
        // pages with the same layout.  See https://issues.bloomlibrary.org/youtrack/issue/BL-6921.
        const currentVideoCount = countEltsOfClassNotInBloomCanvas(
            current,
            "bloom-videoContainer",
        );
        const currentWidgetCount = countEltsOfClassNotInBloomCanvas(
            current,
            "bloom-widgetContainer",
        );

        return (
            selectedTemplateTranslationGroupCount <
                currentTranslationGroupCount ||
            selectedTemplateBloomCanvasCount < currentBloomCanvasCount ||
            selectedTemplateVideoCount < currentVideoCount ||
            selectedTemplateWidgetCount < currentWidgetCount
        );
    };

    // This method handles the button click in the Add Page or Change Layout dialog.
    // It gets passed to the React component that displays the page preview and deals with all the
    // various checkbox logic.
    const handleAddPageOrChooseLayoutButtonClick = (
        forChangeLayout: boolean,
        pageId: string,
        templateBookPath: string,
        convertAnywayChecked: boolean,
        willLoseData: boolean,
        convertWholeBookChecked: boolean,
        numberToAdd: number,
        dataToolId: string,
        requiredTool?: string,
    ): void => {
        // If the new or changed page requires a certain Toolbox tool, make sure the Toolbox is
        // open with that tool checked and active.
        const activateRequiredTool = () => {
            if (!requiredTool) return;
            const toolbox = getToolboxBundleExports()?.getTheOneToolbox();
            if (!toolbox) return; // Shouldn't happen; paranoia.
            toolbox.activateToolFromId(requiredTool);
        };
        if (forChangeLayout) {
            if (willLoseData && !convertAnywayChecked) {
                return;
            }
            postData(
                "changeLayout",
                {
                    pageId: pageId,
                    pageToChangeId: props.pageToChangeId,
                    templateBookPath: templateBookPath,
                    convertWholeBook: convertWholeBookChecked,
                    numberToAdd: 1, // meaningless here, but prevents throwing an exception in C#
                    allowDataLoss: convertAnywayChecked,
                    dataToolId,
                },
                // C# answers whether it changed the layout. It does not when the page the chooser
                // was opened for is no longer current, and then the tool would be set up for a page
                // that never got the layout.
                (response) => {
                    if (response.data === true) activateRequiredTool();
                },
            );
        } else {
            postData("addPage", {
                templateBookPath: templateBookPath,
                pageId: pageId,
                convertWholeBook: false, // meaningless here, but keeps C# happy
                numberToAdd: numberToAdd,
                allowDataLoss: convertAnywayChecked, // meaningless here, but keeps C# happy
                dataToolId,
            });
            activateRequiredTool();
        }
        closeDialog();
    };

    const getFolderForSelectedBook = (): string => {
        if (templateBooks.length === 0 || !selectedTemplateBookPath) {
            return ""; // paranoia; won't happen
        }
        return templateBooks.filter(
            (group) => group.templateBookPath === selectedTemplateBookPath,
        )[0].templateBookFolderUrl;
    };

    const getPreviewImageSource = (): string => {
        if (!selectedTemplateBookPath || !selectedTemplatePageDiv) {
            return "";
        }
        const templateBookFolder = getFolderForSelectedBook();
        return getTemplatePageImageSource(
            templateBookFolder,
            getPageLabel(selectedTemplatePageDiv),
            orientation,
        );
    };

    return (
        <BloomDialog
            open={open}
            onClose={() => {
                closeDialog();
            }}
            onCancel={() => {
                closeDialog();
            }}
            css={css`
                padding-left: 18px;
                padding-bottom: 20px;
                display: flex;
                background-color: unset; // BloomDialog default is somehow not what we want...
                .MuiDialog-paperWidthSm {
                    max-width: 925px;
                }
                .MuiDialog-paper {
                    margin: 0;
                    background-color: #f0f0f0;
                }
                #draggable-dialog-title {
                    padding-right: 12px;
                }
            `}
        >
            <DialogTitle title={dialogTitle} backgroundColor={"white"} />
            <DialogMiddle
                css={css`
                    border: none;
                    margin: 0;
                    min-height: 450px;
                    display: flex;
                    flex-direction: row;
                    box-sizing: border-box;
                    padding-top: 10px;
                `}
            >
                <div
                    className="groupDisplay"
                    css={css`
                        overflow-y: auto;
                        overflow-x: hidden;
                        height: auto;
                        flex: 2;
                        display: flex;
                        flex-direction: column;
                        max-width: 425px;
                    `}
                >
                    {templateBooks.length > 0 && getTemplateBooks()}
                </div>
                <div
                    css={css`
                        flex: 1;
                        height: auto;
                        // Setting min/max width here, allows the other pane to default to being wide
                        // enough for 3 columns with scroll bar.
                        min-width: 370px;
                        max-width: 420px;
                        display: flex;
                        flex-direction: row;
                        align-items: center;
                    `}
                >
                    {/* We will always select something. This only delays the preview display until we set a selection. */}
                    {selectedTemplatePageDiv && selectedTemplateBookPath && (
                        <SelectedTemplatePageControls
                            caption={getPageLabel(selectedTemplatePageDiv)}
                            pageDescription={getPageDescription(
                                selectedTemplatePageDiv,
                            )}
                            pageId={selectedTemplatePageDiv.id}
                            imageSource={getPreviewImageSource()}
                            featureName={
                                selectedTemplatePageDiv.getAttribute(
                                    "data-feature",
                                ) ?? undefined
                            }
                            pageIsMarkedBilingual={
                                selectedTemplatePageDiv.getAttribute(
                                    "data-ui-mark-bilingual",
                                ) === "true"
                            }
                            pageIsDigitalOnly={isDigitalOnly(
                                selectedTemplatePageDiv,
                            )}
                            templateBookPath={
                                selectedTemplateBookPath
                                    ? selectedTemplateBookPath
                                    : ""
                            }
                            isLandscape={orientation === "landscape"}
                            forChangeLayout={props.forChooseLayout}
                            willLoseData={
                                props.forChooseLayout
                                    ? willLoseData(selectedTemplatePageDiv)
                                    : false
                            }
                            learnMoreLink={learnMoreLink}
                            requiredTool={getToolId(selectedTemplatePageDiv)}
                            onSubmit={handleAddPageOrChooseLayoutButtonClick}
                            dataToolId={getToolId(selectedTemplatePageDiv)}
                        />
                    )}
                </div>
            </DialogMiddle>
        </BloomDialog>
    );
};

export function showPageChooserDialog(
    forChooseLayout: boolean,
    pageToChangeId?: string,
) {
    ShowEditViewDialog(
        <PageChooserDialog
            forChooseLayout={forChooseLayout}
            pageToChangeId={pageToChangeId}
        />,
    );
}

// Utility functions used by both PageChooserDialog and TemplateBookPages

// "Safely" from a type-checking point of view. The calling code is responsible to make sure
// that empty string is handled.
export function getAttributeStringSafely(
    element: Element | null,
    attributeName: string,
): string {
    if (!element || !element.hasAttribute(attributeName)) {
        return "";
    }
    const value = element.getAttribute(attributeName);
    return value ? value : "";
}

// We want to count all the translationGroups that do not occur inside of a bloom-canvas div.
// The reason for this is that bloom-canvases can have canvas element divs and imageDescription divs inside of them
// and these are completely independent of the template page. We need to count regular translationGroups and
// also ensure that translationGroups inside of bloom canvases get migrated correctly. If this algorithm changes,
// consider also changin 'GetEltsWithClassNotInBloomCanvasInternal()' in HtmlDom.cs.
// Like that method, this does not count a group inside another group: the cells of a table in a
// text box's text hold groups of their own, and they move with the text box's group.
export function countTranslationGroupsForChangeLayout(
    pageDiv: HTMLElement,
): number {
    const allTranslationGroups = pageDiv.querySelectorAll(
        ".bloom-translationGroup:not(.box-header-off)",
    );
    return Array.from(allTranslationGroups).filter(
        (translationGroup) =>
            translationGroup.closest(kBloomCanvasSelector) === null &&
            !translationGroup.parentElement?.closest(".bloom-translationGroup"),
    ).length;
}

export function countEltsOfClassNotInBloomCanvas(
    currentPageDiv: HTMLElement,
    className: string,
): number {
    return (
        (
            Array.from(
                currentPageDiv.getElementsByClassName(className),
            ) as HTMLElement[]
        )
            // filter out the ones inside a bloom-canvas
            .filter(
                (e) => e.parentElement?.closest(kBloomCanvasSelector) === null,
            ).length
    );
}
