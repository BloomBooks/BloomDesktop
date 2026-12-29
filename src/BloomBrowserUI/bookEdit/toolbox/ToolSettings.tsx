import { ThemeProvider } from "@emotion/react";
import * as React from "react";
import { SelectProps } from "@mui/material/Select";
import { toolboxMenuPopupTheme } from "../../bloomMaterialUITheme";
import BloomSelect from "../../react_components/bloomSelect";
import { useL10n } from "../../react_components/l10nHooks";
import { Div, Span } from "../../react_components/l10nComponents";

// The settings of a tool, below what it offers to drag onto the page. toolSettings.less says how all of this looks and how far apart it stands, so a
// tool builds its settings from these and gives them no margins, fonts or widths:
//
// <ToolSettings>
//     <ToolSettingsGroup heading="Drawer" headingL10nKey="...">
//         <ToolSetting label="Background" l10nKey="..."> <ToolSelect ...> </ToolSetting>
//         <BloomCheckbox ... />
//     </ToolSettingsGroup>
// </ToolSettings>

export const ToolSettings: React.FunctionComponent<{
    children: React.ReactNode;
}> = (props) => <div className="tool-settings">{props.children}</div>;

// Settings that belong together. The heading is for a group whose settings do not say what they are about.
export const ToolSettingsGroup: React.FunctionComponent<{
    heading?: string;
    headingL10nKey?: string;
    // Before the heading.
    headingIcon?: React.ReactNode;
    testId?: string;
    children?: React.ReactNode;
}> = (props) => (
    <div className="tool-settings-group" data-testid={props.testId}>
        {props.headingL10nKey && (
            <div className="tool-settings-heading">
                {props.headingIcon}
                <Div l10nKey={props.headingL10nKey}>{props.heading}</Div>
            </div>
        )}
        {props.children}
    </div>
);

// The label of the setting around a control: the id of its element, and its words.
const LabelContext = React.createContext<{ id?: string; text?: string }>({});

// A control with its label above it. A ToolSelect or a ToolInput in it gets its name for screen readers from the label.
export const ToolSetting: React.FunctionComponent<{
    label?: string;
    l10nKey: string;
    // The id of the control, for a click on the label and for screen readers.
    controlId?: string;
    // Behind the label.
    labelIcon?: React.ReactNode;
    className?: string;
    testId?: string;
    children: React.ReactNode;
}> = (props) => {
    const labelId = React.useId();
    const text = useL10n(props.label ?? "", props.l10nKey);
    const label = (
        <label id={labelId} htmlFor={props.controlId}>
            <Span l10nKey={props.l10nKey}>{props.label}</Span>
        </label>
    );
    return (
        <LabelContext.Provider value={{ id: labelId, text }}>
            <div
                className={"tool-setting " + (props.className ?? "")}
                data-testid={props.testId}
            >
                {props.labelIcon ? (
                    <div className="tool-setting-label-row">
                        {label}
                        {props.labelIcon}
                    </div>
                ) : (
                    label
                )}
                {props.children}
            </div>
        </LabelContext.Provider>
    );
};

// A dropdown as the toolbox has them.
export const ToolSelect = <TValue,>(
    props: SelectProps<TValue>,
): React.ReactElement => (
    <ThemeProvider theme={toolboxMenuPopupTheme}>
        <BloomSelect
            variant="standard"
            size="small"
            labelId={React.useContext(LabelContext).id}
            {...props}
        />
    </ThemeProvider>
);

// A box to type a number or some words in.
export const ToolInput: React.FunctionComponent<
    React.InputHTMLAttributes<HTMLInputElement>
> = (props) => (
    <input aria-label={React.useContext(LabelContext).text} {...props} />
);
