import * as React from "react";
import { css } from "@emotion/react";
import { get } from "../utils/bloomApi";
import {
    editingDisabledCss,
    editingDisabledProps,
    prepareForPageLoad,
    setToolboxIsShowing,
    useCanToggleToolbox,
    useEditingDisabled,
    useToolboxIsShowing,
} from "../bookEdit/workspaceRoot";
import { createPageFrame, numberPageLoad } from "../bookEdit/js/pageFrame";
import { takePageViewSettingsFromBloom } from "../bookEdit/js/pageViewSettings";
import { AbovePageControls } from "../bookEdit/js/AbovePageControls";
import { BookPlayer, stopPlayingBook } from "../bookEdit/js/bookPlayer";
import { panelTransitionCss } from "../react_components/sideTabs/panelTransition";

interface IEditFrameSources {
    pageListSrc: string;
    pageSrc: string;
    toolboxSrc: string;
    toolboxIsShowing?: boolean;
    // The page view settings (the mode, and the zoom of each mode) that Bloom keeps for
    // pageViewSettings.ts, as the JSON string that module gave it.
    pageViewSettings: string;
}

const defaultEditFrameSources: IEditFrameSources = {
    pageListSrc: "about:blank",
    pageSrc: "about:blank",
    toolboxSrc: "/bloom/toolboxContent",
    pageViewSettings: "",
};

export const EditTabPane: React.FunctionComponent<{ active: boolean }> = (
    props,
) => {
    const [sources, setSources] = React.useState<IEditFrameSources>(
        defaultEditFrameSources,
    );
    const toolboxIsShowing = useToolboxIsShowing();
    const editingDisabled = useEditingDisabled();
    const toolboxToggleEnabled = useCanToggleToolbox();

    // Request edit-frame URLs from C# when edit mode becomes active so app.tsx controls iframe rendering.
    React.useEffect(() => {
        if (!props.active) {
            stopPlayingBook();
            return;
        }

        get("editView/frameSources", (result) => {
            const data =
                typeof result.data === "string"
                    ? (JSON.parse(result.data) as IEditFrameSources)
                    : (result.data as IEditFrameSources);
            // Before the page frame is created, since the page reads it as it loads.
            takePageViewSettingsFromBloom(data.pageViewSettings);
            setSources(data);
            setToolboxIsShowing(data.toolboxIsShowing ?? true);
        });
    }, [props.active]);

    // The page frame is created here, not rendered by React, because with all pages showing
    // switchContentPage replaces it with a new frame on every page change (keeping the old one on
    // screen until the new one is ready), and React must not own an element that other code
    // removes. This effect keeps that frame showing sources.pageSrc, which changes when the Edit
    // tab is (re)activated.
    const pageFrameHost = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        prepareForPageLoad(sources.pageSrc);
        let pageFrame = document.getElementById("page") as
            | HTMLIFrameElement
            | undefined;
        if (pageFrame) {
            pageFrame.src = sources.pageSrc;
        } else {
            pageFrame = createPageFrame(sources.pageSrc);
            pageFrameHost.current!.appendChild(pageFrame);
        }
        numberPageLoad(pageFrame);
    }, [sources.pageSrc]);

    return (
        <div
            css={css`
                height: 100%;
                min-height: 0;
                overflow: hidden;

                #left,
                #right {
                    width: 100%;
                    box-sizing: border-box;
                    height: 100%;
                }
                // Continuing to use the pure-drawer approach for now to showing and hiding the toolbox.
                // I suggested that Copilot replace it with some MUI/React approach, but it did this anyway.
                // At this point, I'm not finding it very objectionable, and it may help keep the
                // expected behavior.
                #pusherContainer {
                    height: 100%;
                    box-sizing: border-box;
                    overflow: hidden;
                }

                .pure-pusher-container,
                .pure-pusher {
                    height: 100%;
                    min-height: 0;
                    overflow: hidden;
                }

                #left {
                    font-size: 0;
                    line-height: 0;
                }

                .pure-container {
                    display: block;
                    height: 100%;
                    position: relative;
                    z-index: 1;
                    overflow: hidden;
                }

                .pure-toggle-label {
                    position: absolute;
                    top: 3px;
                }

                .pure-toggle-label.toolbox-disabled {
                    opacity: 0.45;
                    cursor: default;
                }

                .pure-toggle-label.toolbox-disabled .pure-toggle-icon {
                    filter: grayscale(1);
                }

                .pure-drawer {
                    position: absolute;
                    top: 0;
                    bottom: 0;
                    height: auto;
                }

                .pure-overlay {
                    position: absolute;
                    top: 0;
                    bottom: 0;
                }

                [data-effect="pure-effect-slide"] div#pusherContainer,
                [data-effect="pure-effect-slide"] .pure-drawer {
                    ${panelTransitionCss(toolboxIsShowing)}
                }

                .pure-toggle[data-toggle="right"]:checked
                    ~ .pure-pusher-container
                    div#pusherContainer {
                    padding-right: 200px;
                }

                iframe {
                    border: 0 none;
                }
            `}
        >
            <div className="pure-container" data-effect="pure-effect-slide">
                <input
                    className="pure-toggle"
                    type="checkbox"
                    id="pure-toggle-right"
                    data-toggle="right"
                    checked={toolboxIsShowing}
                    disabled={!toolboxToggleEnabled}
                    onChange={(event) => {
                        if (!toolboxToggleEnabled) {
                            return;
                        }
                        setToolboxIsShowing(event.currentTarget.checked);
                    }}
                />
                {/* The X that closes the toolbox. The Tools tab (SideTabs.tsx) opens it. */}
                {toolboxIsShowing && (
                    <label
                        className={`pure-toggle-label${
                            toolboxToggleEnabled ? "" : " toolbox-disabled"
                        }`}
                        htmlFor="pure-toggle-right"
                        data-toggle-label="right"
                        aria-disabled={!toolboxToggleEnabled}
                    >
                        <span className="pure-toggle-icon" />
                    </label>
                )}
                <nav className="pure-drawer" data-position="right">
                    <div
                        id="right"
                        // The whole toolbox is for editing, so it is disabled (but left in view, so
                        // the page doesn't move) while a game page is being played.
                        {...editingDisabledProps(editingDisabled)}
                        css={editingDisabledCss(editingDisabled)}
                    >
                        <iframe
                            id="toolbox"
                            title="toolbox"
                            width="100%"
                            height="100%"
                            src={sources.toolboxSrc}
                        >
                            Your browser does not support iframes.
                        </iframe>
                    </div>
                </nav>
                <div className="pure-pusher-container">
                    <div className="pure-pusher">
                        <div id="pusherContainer">
                            <div id="left">
                                <div
                                    css={css`
                                        width: 200px;
                                        height: 100%;
                                        display: inline-block;
                                        vertical-align: top;
                                        box-sizing: border-box;
                                    `}
                                >
                                    <iframe
                                        id="pageList"
                                        title="pageList"
                                        width="100%"
                                        height="100%"
                                        src={sources.pageListSrc}
                                    />
                                </div>
                                <div
                                    css={css`
                                        width: calc(100% - 205px);
                                        padding-left: 5px;
                                        height: 100%;
                                        display: inline-flex;
                                        flex-direction: column;
                                        vertical-align: top;
                                        box-sizing: border-box;
                                    `}
                                >
                                    {/* The bar lines its controls up with the page by distances
                                    the page measures from its frame's sides (pageEdgesForBar.ts),
                                    so the bar and the frame must stay exactly as wide as each
                                    other, one above the other. */}
                                    <AbovePageControls />
                                    <div
                                        css={css`
                                            position: relative;
                                            width: 100%;
                                            flex: 1 1 auto;
                                            min-height: 0;
                                        `}
                                    >
                                        <div
                                            ref={pageFrameHost}
                                            css={css`
                                                position: relative;
                                                width: 100%;
                                                height: 100%;
                                            `}
                                        />
                                        <BookPlayer />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    <label
                        className="pure-overlay"
                        htmlFor="pure-toggle-right"
                        data-overlay="right"
                    />
                </div>
            </div>
        </div>
    );
};
