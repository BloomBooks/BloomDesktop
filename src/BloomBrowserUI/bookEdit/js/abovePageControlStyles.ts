import { css } from "@emotion/react";
import { kUiFontStack } from "../../bloomMaterialUITheme";

// The text of the controls in the bar above the page (AbovePageControls.tsx). MUI buttons set their
// own font, so this has to win over theirs.
export const abovePageControlTypography = css`
    font-family: ${kUiFontStack};
    font-size: 9pt !important;
    line-height: 16px !important;
    font-weight: 400 !important;
`;
