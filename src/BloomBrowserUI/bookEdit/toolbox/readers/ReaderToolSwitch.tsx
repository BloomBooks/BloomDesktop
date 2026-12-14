import { css } from "@emotion/react";
import * as React from "react";
import { applyToolboxStateToUpdatedPage } from "../toolbox";
import { BloomSwitch } from "../../../react_components/BloomSwitch";
import { setBookIsReader, useIsBookAReader } from "./bookReaderKinds";
import { getTheOneReaderToolsModel } from "./readerToolsModel";

export const ReaderToolSwitch: React.FunctionComponent<{
    isForLeveled: boolean;
}> = (props) => {
    const checked = useIsBookAReader(props.isForLeveled);
    return (
        <BloomSwitch
            size="small"
            // A stable hook for the e2e suite; the switch's label is localized and also
            // changes wording when it is on.
            data-testid={
                props.isForLeveled
                    ? "leveled-reader-switch"
                    : "decodable-reader-switch"
            }
            css={css`
                margin-left: 2px; // by experimentation. We have to override the default -11px.
                // Uppercase the label to match the uppercase button labels in
                // the reader tool panels (Set Up, Copy Book Stats, etc.).
                // (BL-16585)
                text-transform: uppercase;
            `}
            l10nKey={
                props.isForLeveled
                    ? "EditTab.Toolbox.LeveledReaderTool.BookIsNotLeveled"
                    : "EditTab.Toolbox.DecodableReaderTool.BookIsNotDecodable"
            }
            l10nKeyWhenChecked={
                props.isForLeveled
                    ? "EditTab.Toolbox.LeveledReaderTool.BookIsLeveled"
                    : "EditTab.Toolbox.DecodableReaderTool.BookIsDecodable"
            }
            // Keep this controlled so rerenders can sync state without forcing an unmount/remount.
            checked={checked}
            onChange={(_, checked) => {
                // This re-renders the panels, updates the page being edited, and tells the
                // server to update the body of the actual book.
                const model = getTheOneReaderToolsModel();
                setBookIsReader(
                    props.isForLeveled,
                    checked,
                    model.levelNumber,
                    model.stageNumber,
                );

                // If we toggle the reader tool, we need to update the markup.
                applyToolboxStateToUpdatedPage();
            }}
        />
    );
};
