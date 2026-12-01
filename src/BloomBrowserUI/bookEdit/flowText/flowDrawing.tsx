// The drawing of text flowing on from one page into the next, in whatever colour the words
// around it are.
//
// It marks the things flow text offers: the "Create pages and flow text" button and the notice
// beside a box the reader will scroll (OverflowChecker/overflowPanel.tsx), the "Reflow pending"
// panel (flowReflowBubble.tsx), and the titles of the two progress dialogs Bloom shows while it
// is moving text (BrowserProgressDialog, which gives the file's own URL to ProgressDialog).
//
// Here it is drawn as a mask rather than an <img>, so that it takes the colour of the text it
// sits with: white on the purple button, the bubble's own ink beside the notice.

import { css } from "@emotion/react";
import * as React from "react";

import { getBloomApiPrefix } from "../../utils/bloomApi";

/** The file, which editMode.less and C# name for themselves. */
export const kFlowDrawingFile = "images/show-flow.svg";
export const kFlowDrawingTestId = "flow-drawing";

// What the file draws, which is what keeps a given height in proportion.
const kDrawingWidth = 204;
const kDrawingHeight = 52;

export const FlowDrawing: React.FunctionComponent<{ height: number }> = (
    props,
) => {
    const url = `${getBloomApiPrefix(false)}${kFlowDrawingFile}`;
    return (
        <span
            aria-hidden="true"
            data-testid={kFlowDrawingTestId}
            css={css`
                display: inline-block;
                height: ${props.height}px;
                width: ${Math.round(
                    (props.height * kDrawingWidth) / kDrawingHeight,
                )}px;
                background-color: currentColor;
                -webkit-mask-image: url("${url}");
                mask-image: url("${url}");
                -webkit-mask-size: contain;
                mask-size: contain;
                -webkit-mask-repeat: no-repeat;
                mask-repeat: no-repeat;
                -webkit-mask-position: center;
                mask-position: center;
            `}
        />
    );
};
