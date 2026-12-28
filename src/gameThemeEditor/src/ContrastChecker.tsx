/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import * as React from "react";
import {
    checkContrast,
    themeChecks,
    type ThemeCheck,
} from "../../../assistant-skills/tools/lib/theme-contrast.mjs";
import { parseColorToRgba } from "./contrastUtils";

// Fixed width (px) of the contrast verdict column, so the verdict lines up across every
// group box and the column header even though each group is its own table.
const VERDICT_WIDTH = 110;

// Split the flat check list into visual groups: a new group begins at each check flagged
// startsGroup (and at the very first check). Each group is drawn in its own bordered box.
const groups: ThemeCheck[][] = [];
for (const check of themeChecks) {
    if (check.startsGroup || groups.length === 0) groups.push([check]);
    else groups[groups.length - 1].push(check);
}

// The contrast verdict for a row: a green check when it passes AA, or a bold red
// "Low Contrast" callout when it doesn't.
const Verdict: React.FunctionComponent<{ pass: boolean }> = (props) =>
    props.pass ? (
        <span
            css={css`
                color: #1a9f55;
                font-weight: 700;
            `}
        >
            ✓
        </span>
    ) : (
        <span
            css={css`
                color: #cc2b2b;
                font-weight: 700;
                white-space: nowrap;
            `}
        >
            Low Contrast
        </span>
    );

// A small "stage" showing the comparison background (bg) with, on it, either sample text in the
// foreground color (text checks) or a shape resembling the object (graphic checks). This makes
// the comparison concrete: e.g. a button's fill, or a checkbox outline, against the page color.
const Sample: React.FunctionComponent<{
    check: ThemeCheck;
    fg: string;
    bg: string;
    // Resolved border color for button/box checks that carry a ThemeCheck.border; drawn around the fill.
    border?: string;
}> = (props) => {
    const stage = css`
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 76px;
        height: 32px;
        border-radius: 4px;
        border: 1px solid #e0e0e0;
        background-color: ${props.bg};
        overflow: hidden;
    `;
    let inner: React.ReactNode;
    if (props.check.kind !== "graphic") {
        inner = (
            <span
                css={css`
                    color: ${props.fg};
                    font-weight: 600;
                    font-size: 15px;
                `}
            >
                {props.check.sampleText ?? "Aa"}
            </span>
        );
    } else if (props.check.shape === "bar") {
        inner = (
            <span
                css={css`
                    width: 56px;
                    height: 12px;
                    border-radius: 2px;
                    background-color: ${props.fg};
                `}
            />
        );
    } else if (props.check.shape === "box") {
        inner = (
            <span
                css={css`
                    width: 16px;
                    height: 16px;
                    border-radius: 3px;
                    ${props.check.outlined
                        ? `border: 2px ${props.check.dashed ? "dashed" : "solid"} ${props.fg};`
                        : `background-color: ${props.fg};`}
                `}
            />
        );
    } else if (props.border) {
        // A real button: its fill plus its border, both as they sit on the page.
        inner = (
            <span
                css={css`
                    width: 50px;
                    height: 20px;
                    border-radius: 4px;
                    background-color: ${props.fg};
                    border: 2px solid ${props.border};
                `}
            />
        );
    } else {
        // button / draggable chip / drop target
        inner = (
            <span
                css={css`
                    width: 50px;
                    height: 20px;
                    border-radius: 4px;
                    ${props.check.outlined
                        ? `border: 2px ${props.check.dashed ? "dashed" : "solid"} ${props.fg};`
                        : `background-color: ${props.fg};`}
                `}
            />
        );
    }
    return <span css={stage}>{inner}</span>;
};

const Row: React.FunctionComponent<{
    check: ThemeCheck;
    resolvedValues: Record<string, string>;
    onSelectVars: (vars: string[]) => void;
}> = (props) => {
    const valueOf = (variable: string) =>
        props.resolvedValues[variable] ||
        (variable === props.check.bg ? "#ffffff" : "#000000");
    const fg = valueOf(props.check.fg);
    const bg = valueOf(props.check.bg);
    const borderColor = props.check.border && valueOf(props.check.border);
    const { passes, ratio, borderRatio } = checkContrast(
        props.check,
        (variable) => parseColorToRgba(valueOf(variable)),
    );
    const title =
        borderRatio !== undefined
            ? `Border contrast ${borderRatio.toFixed(2)}:1, fill contrast ${ratio.toFixed(2)}:1`
            : `Contrast ${ratio.toFixed(2)}:1`;
    // Clicking a row reveals, in the Colors outline, the colors it compares (fill, border, page).
    const selectVars = props.check.border
        ? [props.check.fg, props.check.border, props.check.bg]
        : [props.check.fg, props.check.bg];
    const cellCss = css`
        padding: 5px 8px;
        text-align: center;
        width: ${VERDICT_WIDTH}px;
    `;
    return (
        <tr
            title={title}
            onClick={() => props.onSelectVars(selectVars)}
            css={css`
                cursor: pointer;
                &:hover {
                    outline: 2px solid #f3aa18;
                    outline-offset: -2px;
                }
            `}
        >
            <td
                css={css`
                    padding: 5px 8px;
                    white-space: nowrap;
                `}
            >
                <span
                    css={css`
                        display: inline-flex;
                        align-items: center;
                        gap: 8px;
                    `}
                >
                    <Sample
                        check={props.check}
                        fg={fg}
                        bg={bg}
                        border={borderColor}
                    />
                    <span
                        css={css`
                            color: #333;
                            font-weight: 500;
                        `}
                    >
                        {props.check.label}
                    </span>
                </span>
            </td>
            <td css={cellCss}>
                <Verdict pass={passes} />
            </td>
        </tr>
    );
};

// The WCAG contrast table, driven by the live resolved colors. Clicking a row reveals the
// two colors it compares in the Colors outline.
export const ContrastChecker: React.FunctionComponent<{
    resolvedValues: Record<string, string>;
    onSelectVars: (vars: string[]) => void;
}> = (props) => {
    return (
        // Each related group in its own rounded box, with a gap between groups.
        <div
            css={css`
                display: flex;
                flex-direction: column;
                gap: 8px;
            `}
        >
            {groups.map((group) => (
                <div
                    key={group[0].label}
                    css={css`
                        border: 1px solid #e0e0e0;
                        border-radius: 6px;
                        overflow: hidden;
                    `}
                >
                    <table
                        css={css`
                            width: 100%;
                            border-collapse: collapse;
                            font-size: 13px;
                        `}
                    >
                        <tbody>
                            {group.map((c) => (
                                <Row
                                    key={c.label}
                                    check={c}
                                    resolvedValues={props.resolvedValues}
                                    onSelectVars={props.onSelectVars}
                                />
                            ))}
                        </tbody>
                    </table>
                </div>
            ))}
        </div>
    );
};
