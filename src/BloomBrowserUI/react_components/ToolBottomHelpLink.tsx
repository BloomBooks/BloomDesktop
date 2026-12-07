import { css } from "@emotion/react";
import * as React from "react";
import HelpLink from "./helpLink";

// The "Help" link at the bottom of a tool's panel. It stays usable while the tool is not, so that
// a person can read about a tool before subscribing, or find out why it is greyed out:
// position: relative lets its z-index lift it above RequiresSubscriptionOverlayWrapper's
// overlay, and pointer-events: auto lets it take clicks inside toolbox.less's "*.disabled".
export class ToolBottomHelpLink extends React.Component<{ helpId: string }> {
    public render() {
        return (
            <HelpLink
                className="toolBottomHelpLink" // motion.less refers to it
                css={css`
                    position: relative;
                    z-index: 100;
                    pointer-events: auto;
                `}
                l10nKey="Common.Help"
                helpId={this.props.helpId}
            >
                Help
            </HelpLink>
        );
    }
}
