import { css } from "@emotion/react";
import * as React from "react";
import { BloomSubscriptionIndicatorIconAndText } from "./requiresSubscription";

/**
 * A row of a settings page (a Config-R control), with the badge of the subscription feature it
 * needs beneath it on the right. Use it as a child of a ConfigrGroup: being a component, it drops
 * the props Config-R gives a group's children rather than passing them on to the DOM.
 */
export const RowWithSubscriptionBadge: React.FunctionComponent<{
    // The feature name features/status knows it by, e.g. "Bookshelf".
    subscriptionFeature: string;
    // True when the control is a checkbox. Config-R's rows inset their controls by 16px, but a
    // checkbox's drawn box ends 12px further in (MUI's 9px padding around it and the 3px inside
    // its icon). The badge ends at the same right edge as the control.
    alignWithCheckbox?: boolean;
    children: React.ReactNode;
}> = (props) => (
    // One element around both keeps Config-R from drawing a divider between them.
    <div>
        {props.children}
        <div
            css={css`
                display: flex;
                padding-bottom: 5px;
                padding-right: ${props.alignWithCheckbox ? 28 : 16}px;
                font-size: 12px;
                font-weight: bold;
            `}
        >
            <BloomSubscriptionIndicatorIconAndText
                feature={props.subscriptionFeature}
                css={css`
                    margin-left: auto;
                `}
            />
        </div>
    </div>
);
