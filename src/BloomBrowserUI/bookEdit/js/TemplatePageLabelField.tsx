import { css } from "@emotion/react";
import * as React from "react";
import { kBloomPurple } from "../../utils/colorUtils";
import { setPageLabelText } from "./pageLabel";

// The label of a template page, where its author renames it, in the bar of controls above the page
// (AbovePageControls.tsx). The page's own label sits in the space above the page, which that bar
// covers, so nobody can click it there; what the author types here goes into the page's label,
// tidied and with its l10n id to match, at each keystroke, so a save at any moment saves a label
// that Bloom can keep. The field itself keeps what the author typed until they leave it, so that
// the caret and the field's own undo are not disturbed, and then shows the label as it was kept.
// The page's label can also change without the field: localization puts its translation in after
// the bar is drawn, and in All Pages the label itself may be clear of the bar and typed in. So the
// field follows every change to the label's text, except while the author is typing in the field,
// which is what changes the label then.
export const TemplatePageLabelField: React.FunctionComponent<{
    pageLabel: HTMLElement;
}> = (props) => {
    const [text, setText] = React.useState(() => props.pageLabel.innerText);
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
                setText(e.target.value);
                setPageLabelText(props.pageLabel, e.target.value);
            }}
            // Only typing changes the page's label, so a label that the author did not change keeps
            // its text and l10n id, even a translation with a character that a typed label may not
            // have.
            onBlur={() => setText(props.pageLabel.innerText)}
            onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                // In Change Layout mode, origami.ts undoes the layout on any Ctrl+Z or Ctrl+Y that
                // reaches the document; typed here, those keys belong to the field's own undo.
                if (e.ctrlKey && (e.keyCode === 90 || e.keyCode === 89))
                    e.stopPropagation();
            }}
            css={css`
                field-sizing: content;
                min-width: 4em;
                // A long label scrolls in the field rather than pushing the bar's other controls
                // off its right edge.
                max-width: 40vw;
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
