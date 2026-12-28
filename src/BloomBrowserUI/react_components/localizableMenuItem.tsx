import { css, SerializedStyles } from "@emotion/react";

import * as React from "react";
import { Fragment, ReactNode, useEffect, useState } from "react";
import { useL10n } from "./l10nHooks";
import {
    Checkbox,
    ListItemIcon,
    ListItemText,
    MenuItem,
    Typography,
    TypographyProps,
    TypographyPropsVariantOverrides,
} from "@mui/material";
import { OverridableStringUnion } from "@mui/types";
import NestedMenuItemRaw from "mui-nested-menu-item";
// Under @types/react 18, mui-nested-menu-item@1.2.6 incorrectly marks the inherited DOM
// props placeholder/onPointerEnterCapture/onPointerLeaveCapture as *required*. They are
// genuinely optional, so we relax them here rather than passing meaningless values.
// TODO: remove this cast once mui-nested-menu-item ships a build with corrected types
// (verified needed against mui-nested-menu-item@1.2.6); then use NestedMenuItemRaw directly.
type NestedMenuItemRawProps = React.ComponentProps<typeof NestedMenuItemRaw>;
const NestedMenuItem = NestedMenuItemRaw as React.ComponentType<
    Omit<
        NestedMenuItemRawProps,
        "placeholder" | "onPointerEnterCapture" | "onPointerLeaveCapture"
    > & {
        placeholder?: string;
        onPointerEnterCapture?: React.PointerEventHandler;
        onPointerLeaveCapture?: React.PointerEventHandler;
    }
>;
import CheckIcon from "@mui/icons-material/Check";
import CheckBoxOutlineBlankIcon from "@mui/icons-material/CheckBoxOutlineBlank";
import CheckBoxIcon from "@mui/icons-material/CheckBox";
import { get, getBoolean, postBoolean } from "../utils/bloomApi";
import { kBloomDisabledOpacity } from "../utils/colorUtils";
import { kUiFontStack } from "../bloomMaterialUITheme";
import { Variant } from "@mui/material/styles/createTypography";
import {
    type FeatureStatus,
    featureStatusUrl,
    openBloomSubscriptionSettings,
    useGetFeatureStatus,
    useGetFeatureAvailabilityMessage,
} from "./featureStatus";

// A feature whose status has not arrived yet counts as enabled, so its item looks enabled.
function isFeatureEnabled(status: FeatureStatus | undefined) {
    return status?.enabled ?? true;
}

interface IBaseLocalizableMenuItemProps {
    english: string;
    l10nId: string | null; // pass null if already localized, to just use the "english"
    l10nParam0?: string;
    disabled?: boolean;
    tooltipIfDisabled?: string;
    variant?: OverridableStringUnion<
        Variant | "inherit",
        TypographyPropsVariantOverrides
    >;
    // To make a subLabel, you may pass an entire node. If that is missing, you may pass a string that is
    // already localized as necessary (generatedSubLabel), and if that is also missing, you may pass
    // an l10nId, and the corresponding string will be shown.
    // Note that (unlike many places in our code) you are not supposed to pass the English string merely
    // as a comment, with the expectation that the localized one will override it. generatedSubLabel will
    // beat subLabelL10nId, if it is not undefined.
    subLabel?: ReactNode;
    generatedSubLabel?: string;
    subLabelL10nId?: string;
    tooltip?: string;
    featureName?: string;
    shortcutDisplay?: string;
}

export interface INestedMenuItemProps extends IBaseLocalizableMenuItemProps {
    icon?: ReactNode;
    truncateMainLabel?: boolean;
    children?: ReactNode;
    // Whether the menu this row is in is open. Defaults to true. A menu that stays mounted while
    // shut (keepMounted) must pass its open state, or a submenu that was open when the menu shut
    // stays drawn until the pointer moves.
    parentMenuOpen?: boolean;
}

export interface ILocalizableMenuItemProps
    extends IBaseLocalizableMenuItemProps {
    onClick: React.MouseEventHandler;
    icon?: ReactNode;
    addEllipsis?: boolean;
    hasLeadingIconSpace?: boolean; // defaults true. Should be true if any item in the menu has an icon.
    leaveSpaceForShortcut?: boolean; // Pass true if any item in this menu has a shortcutDisplay, so all items stay aligned.
    subscriptionTooltipOverride?: string;
    className?: string;
    isDivider?: boolean;
    // The optional css`` for the label text element, usually an h6 inside the li.
    // Typical settings could be font-size and line-height to control the size of
    // the menu text, and white-space to allow wrapping of the item's text.
    //
    // css for the entire MenuItem can be passed in what would be props.css, but only
    // if props.className is NOT being used.  Typical settings for that would be padding
    // and min-height to control the spacing of the menu item, and display:block to
    // override MUI's inline-flex and allow the item to size vertically to its content.
    labelCss?: SerializedStyles;
    value?: string | number | readonly string[];
}

export interface ILocalizableSelectableMenuItemProps
    extends IBaseLocalizableMenuItemProps {
    selected: boolean;
    onClick?: React.MouseEventHandler;
    addEllipsis?: boolean;
    subscriptionTooltipOverride?: string;
    className?: string;
    labelCss?: SerializedStyles;
    value?: string | number | readonly string[];
}

interface ILocalizableCheckboxMenuItemProps
    extends IBaseLocalizableMenuItemProps {
    onClick: React.MouseEventHandler;
    apiEndpoint: string;
}

export const divider: ILocalizableMenuItemProps = {
    l10nId: "-",
    english: "",
    onClick: () => {},
    isDivider: true,
};

const kIconCheckboxAffordance = 28;
const kEnterpriseStickerAffordance = 28;
const kShortcutAffordance = 44;
const menuItemColor = "black";

export const LocalizableMenuItem: React.FunctionComponent<
    ILocalizableMenuItemProps
> = (props) => {
    const variant = props.variant ?? "h6";
    const typographyProps:
        | TypographyProps<"span", { component?: "span" | undefined }>
        | undefined = {
        variant: variant,
    };
    const label = useL10n(
        props.english,
        props.l10nId,
        undefined,
        props.l10nParam0,
    );
    const featureStatus = useGetFeatureStatus(props.featureName);
    const enabled = isFeatureEnabled(featureStatus);
    // Make the default true.
    const hasLeadingIconSpace = props.hasLeadingIconSpace ?? true;

    const iconElement = props.icon ? (
        <ListItemIcon
            css={css`
                width: ${kIconCheckboxAffordance}px !important; // overrides MUI default that leaves way too much space
                min-width: unset !important;
                color: ${menuItemColor} !important;
                svg {
                    color: inherit !important;
                }

                // We can't use the disabled prop because it prevents the click from opening settings.
                // So we just make it look disabled (using the same setting as Mui-disabled).
                // And we only do it on the icon and text --not on the menu item-- so the enterprise icon doesn't look disabled.
                opacity: ${enabled ? undefined : kBloomDisabledOpacity};
            `}
        >
            {props.icon}
        </ListItemIcon>
    ) : !hasLeadingIconSpace ? (
        <div />
    ) : (
        <div
            css={css`
                flex: 0 0 ${kIconCheckboxAffordance}px;
                width: ${kIconCheckboxAffordance}px !important;
                min-width: ${kIconCheckboxAffordance}px;
            `}
        />
    );

    const ellipsis = props.addEllipsis ? "..." : "";

    const requiredTierMessage = useGetFeatureAvailabilityMessage(featureStatus);

    const subscriptionElement = featureStatus?.subscriptionTier ? (
        <img
            css={css`
                width: ${kEnterpriseStickerAffordance}px !important;
                margin-left: 12px;
            `}
            src="/bloom/images/bloom-enterprise-badge.svg" // Enhance currently we only have one icon for all tiers
            title={
                enabled
                    ? undefined
                    : props.subscriptionTooltipOverride || requiredTierMessage
            }
        />
    ) : (
        <div
            css={css`
                width: ${kEnterpriseStickerAffordance}px !important;
            `}
        />
    );

    const shortcutElement = props.shortcutDisplay ? (
        <Typography
            variant="caption"
            css={css`
                color: rgb(94, 94, 94);
                font-family: ${kUiFontStack};
                font-size: 14px;
                font-weight: 500;
                min-width: ${kShortcutAffordance}px;
                text-align: right;
                margin-left: 10px;
                opacity: ${enabled ? undefined : kBloomDisabledOpacity};
            `}
        >
            {props.shortcutDisplay}
        </Typography>
    ) : props.leaveSpaceForShortcut ? (
        <div
            css={css`
                min-width: ${kShortcutAffordance}px;
                margin-left: 10px;
            `}
        />
    ) : null;

    const localizedSubLabel = useL10n("", props.subLabelL10nId ?? null);
    const subLabel =
        props.subLabel ?? props.generatedSubLabel ?? localizedSubLabel;
    // Until the feature status arrives the item looks enabled, so a click can come first. That
    // click asks for the status and acts on the answer, so that it never runs a command the
    // subscription lacks. The menu stays open meanwhile, and a second click is ignored. When the
    // answer comes after the item stopped showing (its menu closed, or the page that it acts on
    // went away), the click is dropped, since its command would act on whatever is there now.
    const statusPending = !!props.featureName && featureStatus === undefined;
    const clickWaitingForStatus = React.useRef(false);
    const runOrOpenSubscription = (
        status: FeatureStatus | undefined,
        event: React.MouseEvent<Element>,
    ) => {
        if (isFeatureEnabled(status)) {
            props.onClick?.(event);
        } else {
            openBloomSubscriptionSettings();
        }
    };
    const menuClickHandler: React.MouseEventHandler = (event) => {
        // The item's own status can arrive while a click still waits for its request; a click
        // then must not run the command a second time.
        if (clickWaitingForStatus.current) return;
        if (!statusPending) {
            runOrOpenSubscription(featureStatus, event);
            return;
        }
        clickWaitingForStatus.current = true;
        const item = event.currentTarget;
        get(
            featureStatusUrl(props.featureName),
            (result) => {
                clickWaitingForStatus.current = false;
                const stillShowing =
                    item.isConnected &&
                    getComputedStyle(item).visibility !== "hidden";
                if (stillShowing) runOrOpenSubscription(result.data, event);
            },
            (error) => {
                // The click does nothing, and a later click asks again.
                clickWaitingForStatus.current = false;
                console.error(
                    `Could not get the status of feature ${props.featureName}`,
                    error,
                );
            },
        );
    };

    // The "div" wrapper is necessary to get the tooltip to work on a disabled MenuItem.
    return (
        <div title={props.disabled ? props.tooltipIfDisabled : props.tooltip}>
            <MenuItem
                key={props.l10nId}
                onClick={menuClickHandler}
                disabled={props.disabled}
                className={props.className}
                value={props.value}
                // The localization id doubles as the item's test id. Without it, the only handle on
                // a menu item is its localized label, so a test would be asserting on English.
                data-testid={props.l10nId}
                // A tier-gated item stays clickable (see menuClickHandler), so nothing else in the
                // DOM tells a test that the command itself is not on offer.
                data-subscription-gated={enabled ? undefined : "true"}
                // A test that reads the menu the moment it opens needs to know that the feature
                // status is not in yet.
                data-feature-status-pending={statusPending ? "true" : undefined}
            >
                <React.Fragment>
                    {iconElement}
                    <ListItemText
                        css={css`
                            .MuiTypography-${variant} {
                                font-weight: 400 !important; // H6 defaults to 500; too thick
                                font-family: ${kUiFontStack};
                                color: ${menuItemColor} !important;
                                ${props.labelCss ? props.labelCss : css``}

                                // We can't use the disabled prop because it prevents the click from opening settings and
                                // prevents the tooltip. So we just make it look disabled (using the same setting as Mui-disabled).
                                // And we only do it on the icon and text so the enterprise icon doesn't look disabled.
                                opacity: ${enabled
                                    ? undefined
                                    : kBloomDisabledOpacity};
                            }
                        `}
                        primaryTypographyProps={typographyProps}
                        primary={label + ellipsis}
                        secondary={subLabel !== "" ? subLabel : null} // null is needed to not leave an empty row
                    ></ListItemText>
                    {shortcutElement}
                    {subscriptionElement}
                </React.Fragment>
            </MenuItem>
        </div>
    );
};

// A menu item that shows a check icon when selected.
// It is stateless from this component's perspective, and the parent component is responsible
// for managing the selected state and passing it in via props.
// It wraps LocalizableMenuItem and thus inherits its behavior.
//
// LocalizableCheckboxMenuItem (below) is different.
// It manages its own state and shows a checkbox instead of a check icon.
// It doesn't inherit from LocalizableMenuItem.
// (And as of this writing, is actually unused.)
export const LocalizableSelectableMenuItem: React.FunctionComponent<
    ILocalizableSelectableMenuItemProps
> = (props) => {
    return (
        <LocalizableMenuItem
            {...props}
            onClick={props.onClick ?? (() => {})}
            hasLeadingIconSpace={true}
            isDivider={false}
            icon={
                props.selected ? (
                    <CheckIcon
                        css={css`
                            color: ${menuItemColor};
                            font-size: 1.3rem;
                        `}
                    />
                ) : undefined
            }
        />
    );
};

// See comment on LocalizableSelectableMenuItem above, contrasting the components.
export const LocalizableCheckboxMenuItem: React.FunctionComponent<
    ILocalizableCheckboxMenuItemProps
> = (props) => {
    const variant = props.variant ?? "h6";
    const typographyProps:
        | TypographyProps<"span", { component?: "span" | undefined }>
        | undefined = {
        variant: variant,
    };
    const label = useL10n(
        props.english,
        props.l10nId,
        undefined,
        props.l10nParam0,
    );
    const [checked, setChecked] = useState(false);
    useEffect(() => {
        getBoolean(props.apiEndpoint, (value) => {
            setChecked(value);
        });
    }, [props.apiEndpoint]);

    const updateChecked = (newCheckedState: boolean) => {
        postBoolean(props.apiEndpoint, newCheckedState);
        setChecked(newCheckedState);
    };

    // The "div" wrapper is necessary to get the tooltip to work on a disabled item.
    return (
        <div title={props.disabled ? props.tooltipIfDisabled : undefined}>
            <MenuItem
                key={props.l10nId}
                onClick={(event) => {
                    const newCheckedState = !checked;
                    updateChecked(newCheckedState);
                    props.onClick(event);
                }}
                disabled={props.disabled}
            >
                <Checkbox
                    icon={
                        <CheckBoxOutlineBlankIcon htmlColor={menuItemColor} />
                    }
                    checkedIcon={<CheckBoxIcon htmlColor={menuItemColor} />}
                    checked={checked}
                    onClick={(event) => {
                        event.stopPropagation();
                        updateChecked(!checked);
                        props.onClick(event);
                    }}
                    css={css`
                        width: ${kIconCheckboxAffordance}px !important;
                        padding: 0 !important;
                        font-size: 1.1rem !important;
                        margin-left: -2px !important; // adjust checkbox over a bit
                        margin-right: 2px !important;
                    `}
                />
                <ListItemText
                    css={css`
                        .MuiTypography-${variant} {
                            font-weight: 400 !important; // H6 defaults to 500; too thick
                            font-family: ${kUiFontStack};
                            color: ${menuItemColor} !important;
                        }
                    `}
                    primaryTypographyProps={typographyProps}
                >
                    {label}
                </ListItemText>
            </MenuItem>
        </div>
    );
};

export const LocalizableNestedMenuItem: React.FunctionComponent<
    INestedMenuItemProps
> = (props) => {
    const label = useL10n(
        props.english,
        props.l10nId,
        undefined,
        props.l10nParam0,
    );
    const subLabel = useL10n("", props.subLabelL10nId ?? null);
    // NestedMenuItem remembers that its submenu is open until the pointer leaves the row. Choosing
    // a submenu command shuts the menu with the pointer still inside the row (React counts the
    // submenu as part of it), so in a keepMounted menu the submenu would open again, already
    // highlighted, the next time the menu opens. Giving the row a fresh key whenever the menu shuts
    // remounts it, so it forgets.
    const parentMenuOpen = props.parentMenuOpen ?? true;
    const [wasParentMenuOpen, setWasParentMenuOpen] = useState(parentMenuOpen);
    const [timesParentMenuShut, setTimesParentMenuShut] = useState(0);
    if (parentMenuOpen !== wasParentMenuOpen) {
        setWasParentMenuOpen(parentMenuOpen);
        if (!parentMenuOpen) {
            setTimesParentMenuShut(timesParentMenuShut + 1);
        }
    }
    if (!props.children) {
        return <React.Fragment />;
    }
    const cssRulesForLabel = props.truncateMainLabel
        ? css`
              overflow: hidden;
              white-space: nowrap;
              text-overflow: ellipsis;
              // This is how our other menu items are currently coming out. Make these the same.
              // As noted below, haven't been able to get MUI Typography to apply to these elements.
              font-size: 0.857rem !important;
          `
        : css``;
    return (
        // Can't find any doc on parentMenuOpen. Examples set it to the same value
        // as the open prop of the parent menu. True works for a menu that unmounts
        // when it shuts; a keepMounted menu passes its open state (see the prop).
        // (If omitted, however, the child menu does not appear when the
        // parent is hovered over.)
        <Fragment>
            <NestedMenuItem
                // Unfortunately, I can't figure out how to pass the same TypographyProps to this 3rd-party
                // NestedMenuItem (it doesn't seem to use MUI Typography internally). And I can't get
                // emotion to work on the MUI Menu item. So we have 2 ways to accomplish the same thing.
                // Not ideal, but it works.
                css={css`
                    margin-left: ${kIconCheckboxAffordance}px !important;
                    font-weight: 400 !important;
                    font-family: ${kUiFontStack};
                    font-size: 1rem !important; // Don't think this takes effect, MUI has a rule that applies to child.
                    color: ${menuItemColor} !important;
                    svg {
                        color: ${menuItemColor} !important;
                    }
                    // probably need this back if we return to dense layout
                    //padding: 4px 6px 0 6px !important; // adjust for denser layout
                    justify-content: space-between !important; // move sub-menu arrow to right
                `}
                key={`${props.l10nId}-${timesParentMenuShut}`}
                // As on LocalizableMenuItem, the localization id doubles as the test id, so a
                // test can hover the row to open its submenu without matching on English.
                data-testid={props.l10nId}
                disabled={props.disabled}
                label={
                    props.icon ? (
                        // This is a nuisance. We should just be able to pass on props.icon.
                        // But the 3rd-party NestedMenuItem doesn't seem to support that.
                        // So we make it part of our label and push it off to the left.
                        // Seems to work OK as long as there is space for it, which typically
                        // happens as long as there are other menu items in the list with icons.
                        // I have no idea why this interferes with the default positioning
                        // of the label, but the tweak there seems to be needed, too.
                        <Fragment>
                            <div
                                css={css`
                                    position: absolute;
                                    top: 0;
                                    left: -15px;
                                    top: 5px;
                                `}
                            >
                                {props.icon}
                            </div>
                            <div css={cssRulesForLabel}>{label}</div>
                        </Fragment>
                    ) : (
                        <Fragment>
                            <div css={cssRulesForLabel}>{label}</div>
                        </Fragment>
                    )
                }
                parentMenuOpen={parentMenuOpen}
                //icon={props.icon}
            >
                {props.children}
            </NestedMenuItem>
            {props.subLabelL10nId && (
                <div
                    css={css`
                        font-size: 0.75rem;
                        color: rgba(0, 0, 0, 0.6);
                        margin-left: 46px;
                        margin-right: 20px;
                        margin-top: -7px;
                        white-space: wrap;
                    `}
                >
                    {subLabel}
                </div>
            )}
        </Fragment>
    );
};
