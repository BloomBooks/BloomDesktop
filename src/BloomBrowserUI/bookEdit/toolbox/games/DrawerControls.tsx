import * as React from "react";
import { useEffect, useReducer } from "react";
import { MenuItem } from "@mui/material";
import {
    canBeDragged,
    DrawerOptions,
    getDrawerOptions,
    isPicture,
    isShownAsCard,
    isUprightDrawer,
    kDrawerClass,
    kMostDrawerRows,
    kGetAttentionAttribute,
    kWaysToGetAttention,
    previewGettingAttention,
} from "bloom-player";
import { BloomCheckbox } from "../../../react_components/BloomCheckBox";
import { useL10n } from "../../../react_components/l10nHooks";
import { ToolSelect, ToolSetting, ToolSettingsGroup } from "../ToolSettings";
import { kBackgroundImageClass } from "../canvas/canvasElementConstants";
import { getCanvasElementManager } from "../canvas/canvasElementPageBridge";

const kIds = "EditTab.Toolbox.DragActivity.";

// The settings of the selected element: all those of a drawer; for a picture, whether it is shown as a card; and for whatever the reader can tap or drag, how it gets their
// attention.
export const DrawerControls: React.FunctionComponent<{
    element: HTMLElement;
}> = (props) => {
    const [, showAgain] = useReducer((count: number) => count + 1, 0);
    // The attributes of the element on the page hold the settings, and other things than these controls change them: Undo, and
    // resizing, which can turn a drawer that lies flat into one that stands up.
    useEffect(() => {
        const observer = new MutationObserver(showAgain);
        observer.observe(props.element, { attributes: true });
        return () => observer.disconnect();
    }, [props.element]);

    const kind = getKind(props.element);
    if (kind) {
        return (
            <ToolSettingsGroup
                testId="card-settings"
                heading={`Selected ${kind}`}
                headingL10nKey={`${kIds}Selected${kind}`}
            >
                {kind === "Picture" && (
                    <BloomCheckbox
                        label="Show as a card"
                        l10nKey={kIds + "ShowAsCard"}
                        checked={isShownAsCard(props.element)}
                        onCheckChanged={(isCard) =>
                            getCanvasElementManager()!.showPictureAsCard(
                                props.element,
                                !!isCard,
                            )
                        }
                    />
                )}
                <GetAttentionSetting element={props.element} />
            </ToolSettingsGroup>
        );
    }
    if (!props.element.classList.contains(kDrawerClass)) return null;

    const options = getDrawerOptions(props.element);
    const change = (changed: Partial<DrawerOptions>) =>
        getCanvasElementManager()!.setDrawerOptions(props.element, changed);
    const isUpright = isUprightDrawer(props.element);
    return (
        <>
            {/* What it looks like. */}
            <ToolSettingsGroup
                testId="drawer-settings"
                heading="Drawer"
                headingL10nKey={kIds + "Drawer.Heading"}
            >
                <Setting
                    setting="background"
                    label="Background"
                    l10nId="Drawer.Background"
                    value={options.background}
                    choices={[
                        {
                            value: "tray",
                            label: "Theme color",
                            l10nId: "Drawer.Background.Tray",
                        },
                        {
                            value: "none",
                            label: "None",
                            l10nId: "Drawer.Background.None",
                        },
                    ]}
                    onChange={(background) => change({ background })}
                />
                <BloomCheckbox
                    label="Show pictures as cards"
                    l10nKey={kIds + "Drawer.Cards"}
                    checked={options.showsCards}
                    onCheckChanged={(showsCards) =>
                        change({ showsCards: !!showsCards })
                    }
                />
                <Setting
                    setting="rows"
                    label={isUpright ? "Columns" : "Rows"}
                    l10nId={isUpright ? "Drawer.Columns" : "Drawer.Rows"}
                    value={`${options.rows}`}
                    choices={Array.from(
                        { length: kMostDrawerRows },
                        (_, i) => ({
                            value: `${i + 1}`,
                            label: `${i + 1}`,
                        }),
                    )}
                    onChange={(rows) => change({ rows: Number(rows) })}
                />
            </ToolSettingsGroup>
            {/* What the reader does with an item. */}
            <ToolSettingsGroup>
                <Setting
                    setting="use"
                    label="Items can be"
                    l10nId="Drawer.Use"
                    value={options.use}
                    choices={[
                        {
                            value: "either",
                            label: "Tapped or dragged",
                            l10nId: "Drawer.Use.Either",
                        },
                        {
                            value: "tap",
                            label: "Tapped",
                            l10nId: "Drawer.Use.Tap",
                        },
                        {
                            value: "drag",
                            label: "Dragged",
                            l10nId: "Drawer.Use.Drag",
                        },
                    ]}
                    onChange={(use) => change({ use })}
                />
                <Setting
                    setting="used"
                    label="Used items"
                    l10nId="Drawer.Used"
                    value={options.used}
                    choices={[
                        {
                            value: "leave",
                            label: "Leave the drawer",
                            l10nId: "Drawer.Used.Leave",
                        },
                        {
                            value: "stay",
                            label: "Stay, faded",
                            l10nId: "Drawer.Used.Stay",
                        },
                    ]}
                    onChange={(used) => change({ used })}
                />
            </ToolSettingsGroup>
            {/* How it scrolls. */}
            <ToolSettingsGroup>
                <BloomCheckbox
                    label="Swipe to scroll"
                    l10nKey={kIds + "Drawer.Swipe"}
                    checked={options.swipe}
                    onCheckChanged={(swipe) => change({ swipe: !!swipe })}
                />
                <Setting
                    setting="controls"
                    label="Scroll controls"
                    l10nId="Drawer.Controls"
                    value={options.controls}
                    choices={[
                        {
                            value: "none",
                            label: "None",
                            l10nId: "Drawer.Controls.None",
                            // It would leave a reader with a phone no way to scroll.
                            disabled:
                                !options.swipe && options.ends === "leave",
                        },
                        {
                            value: "scrollbar",
                            label: "Scrollbar",
                            l10nId: "Drawer.Controls.Scrollbar",
                        },
                        {
                            value: "buttons",
                            label: "Buttons",
                            l10nId: "Drawer.Controls.Buttons",
                        },
                    ]}
                    onChange={(controls) => change({ controls })}
                />
                <Setting
                    setting="ends"
                    label="Items at the ends"
                    l10nId="Drawer.Ends"
                    value={options.ends}
                    choices={[
                        {
                            value: "leave",
                            label: "Leave the screen",
                            l10nId: "Drawer.Ends.Leave",
                        },
                        {
                            value: "stack",
                            label: "Stack like cards",
                            l10nId: "Drawer.Ends.Stack",
                        },
                    ]}
                    onChange={(ends) => change({ ends })}
                />
            </ToolSettingsGroup>
        </>
    );
};

// What the element is, for the heading of its settings. Undefined for one that has none: a drawer, a plain rectangle, and what belongs to the page itself.
function getKind(
    element: HTMLElement,
): "Picture" | "Sound" | "Text" | "Video" | undefined {
    if (
        [
            kDrawerClass,
            kBackgroundImageClass,
            "bloom-passive-element",
            "drag-item-correct",
            "drag-item-wrong",
        ].some((name) => element.classList.contains(name))
    ) {
        return undefined;
    }
    // Bloom's own icon for a sound. A picture that plays a sound is a picture.
    if (element.querySelector('[data-icon-type="audio"]')) return "Sound";
    if (isPicture(element)) return "Picture";
    if (element.querySelector(".bloom-videoContainer")) return "Video";
    return element.querySelector(".bloom-translationGroup")
        ? "Text"
        : undefined;
}

// The English of each way to get attention (bloom-player's getAttention.ts). The id of its string is made from its value.
const kWayLabels: Record<string, string> = {
    "gentle-pulse": "Gentle pulse",
    "strong-pulse": "Strong pulse",
    wiggle: "Wiggle",
    "tapping-hand": "Tapping hand",
    "dragging-hand": "Dragging hand",
};

// How the element invites the reader to tap or drag it. The author sees one round of what they choose.
const GetAttentionSetting: React.FunctionComponent<{
    element: HTMLElement;
}> = (props) => {
    const value = props.element.getAttribute(kGetAttentionAttribute) || "none";
    const ways = kWaysToGetAttention.filter(
        (way) =>
            !way.isAboutDragging ||
            way.value === value ||
            canBeDragged(props.element),
    );
    const choices: Choice<string>[] = [
        { value: "none", label: "None", l10nId: "GetAttention.None" },
        ...ways.map((way) => ({
            value: way.value,
            label: kWayLabels[way.value],
            l10nId: `GetAttention.${way.value}`,
        })),
    ];
    // One of a newer Bloom stays until the author chooses something else.
    if (!choices.some((choice) => choice.value === value)) {
        choices.push({ value, label: value });
    }
    return (
        <Setting
            setting="getAttention"
            label="Get attention"
            l10nId="GetAttention"
            value={value}
            choices={choices}
            onChange={(chosen) => {
                if (chosen === "none") {
                    props.element.removeAttribute(kGetAttentionAttribute);
                } else {
                    props.element.setAttribute(kGetAttentionAttribute, chosen);
                }
                previewGettingAttention(props.element);
            }}
        />
    );
};

type Choice<T extends string> = {
    value: T;
    label: string;
    // Without it, the label needs no translation.
    l10nId?: string;
    disabled?: boolean;
};

// One setting with a list of choices.
function Setting<T extends string>(props: {
    setting: string;
    label: string;
    l10nId: string;
    value: T;
    choices: Choice<T>[];
    onChange: (value: T) => void;
}): JSX.Element {
    return (
        <ToolSetting
            testId={`drawer-setting-${props.setting}`}
            label={props.label}
            l10nKey={kIds + props.l10nId}
        >
            <ToolSelect
                value={props.value}
                onChange={(event) => props.onChange(event.target.value as T)}
            >
                {props.choices.map((choice) => (
                    <MenuItem
                        key={choice.value}
                        value={choice.value}
                        disabled={choice.disabled}
                    >
                        <ChoiceLabel choice={choice} />
                    </MenuItem>
                ))}
            </ToolSelect>
        </ToolSetting>
    );
}

const ChoiceLabel: React.FunctionComponent<{ choice: Choice<string> }> = (
    props,
) => {
    const label = useL10n(
        props.choice.label,
        props.choice.l10nId ? kIds + props.choice.l10nId : null,
    );
    return <div>{label}</div>;
};
