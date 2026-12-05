import { css } from "@emotion/react";
import * as React from "react";
import { kBloomPurple } from "../../utils/colorUtils";
import { tidyPageLabel } from "./pageLabel";

// The label of a template page, where its author renames it, in the bar of controls above the page
// (AbovePageControls.tsx). The page's own label sits in the space above the page, which that bar
// covers, so nobody can click it there; what the author types here goes into the page's label,
// which is saved with the page. The page's label can still change without the field: localization
// puts its translation in after the bar is drawn, and in All Pages the label itself may be clear of
// the bar and typed in. So the field follows every change to the label's text, except while the
// author is typing in the field, which is what changes the label then (and reading the label back
// would lose a trailing space that innerText leaves out).
export const TemplatePageLabelField: React.FunctionComponent<{
    pageLabel: HTMLElement;
}> = (props) => {
    const [text, setText] = React.useState(props.pageLabel.innerText);
    const fieldRef = React.useRef<HTMLInputElement>(null);
    React.useEffect(() => {
        const observer = new MutationObserver(() => {
            if (document.activeElement !== fieldRef.current)
                setText(props.pageLabel.innerText);
        });
        observer.observe(props.pageLabel, {
            childList: true,
            characterData: true,
            subtree: true,
        });
        // The label may have changed between the first render and now.
        setText(props.pageLabel.innerText);
        return () => observer.disconnect();
    }, [props.pageLabel]);

    return (
        <input
            ref={fieldRef}
            type="text"
            className="template-page-label above-page-control-typography bloom-ui"
            value={text}
            onChange={(e) => {
                props.pageLabel.innerText = e.target.value;
                setText(e.target.value);
            }}
            // The field no longer has the focus, so it follows what the tidying leaves.
            onBlur={() => tidyPageLabel(props.pageLabel)}
            onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
            }}
            css={css`
                field-sizing: content;
                min-width: 4em;
                padding: 0 2px;
                border: none;
                outline: thin solid var(--unselectedEdit-color);
                outline-offset: -1px;
                background-color: transparent;
                color: ${kBloomPurple};
                &:focus {
                    outline: 1px solid var(--selectedEdit-color);
                }
            `}
        />
    );
};
