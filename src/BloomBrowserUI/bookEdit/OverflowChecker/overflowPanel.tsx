// The panel a box wears while it holds more text than fits.
//
// It says the one thing Bloom has always said about such a box -- "This box has more text than
// will fit" -- and, where flow text could act on it, offers to make the pages the rest of the
// text needs. The two belong together: the warning tells the author what is wrong and the offer
// is the way out of it, and an author who has to hover for one and look elsewhere for the other
// has to work out for themselves that they are about the same thing.
//
// Until 6.5 the warning was a qtip on the box, shown while the pointer was over it. A tooltip
// cannot hold a button -- it goes as soon as the pointer leaves the box it belongs to, which is
// what the pointer must do to reach the button -- so the warning moved here, to a panel of the
// family that sits beside the box (flowText/flowSideBubble.ts). It is up whenever the box is
// overfull rather than on hover.
//
// The offer is drawn in three ways:
//
//  - the box is one flow text could make pages for, and the subscription allows it: a button;
//  - the same box without the subscription: the button as an affordance the author can see and
//    cannot use, with the subscription badge beside it, which is what Bloom does everywhere else;
//  - the flow-text feature itself turned off: no offer at all, only the warning. The feature is
//    not part of this author's Bloom, so there is nothing to tell them about.

import { css } from "@emotion/react";
import * as React from "react";

import { renderRootSync, unmountRoot } from "../../utils/reactRender";
import { RequiresSubscriptionAdjacentIconWrapper } from "../../react_components/requiresSubscription";
import { useGetFeatureStatus } from "../../react_components/featureStatus";
import { useL10n } from "../../react_components/l10nHooks";
import { getBloomApiPrefix } from "../../utils/bloomApi";
import { getFlowGroupsOfPage } from "../flowText/flowChain";
import { FlowDrawing } from "../flowText/flowDrawing";
import {
    canOfferCreatePages,
    createPagesFor,
    setCreatePagesOffersChangedListener,
} from "../flowText/flowCreatePagesButton";
import {
    kCreatePagesButtonClass,
    kCreatePagesButtonEnglish,
    kCreatePagesButtonL10nId,
    kCreatePagesButtonTestId,
} from "../flowText/flowConstants";
import {
    attachSideBubble,
    detachSideBubble,
    kSideBubbleClass,
    placeSideBubblesFor,
} from "../flowText/flowSideBubble";
import { pageScrollsInsteadOfOverflowing } from "../js/scrollingLayouts";

const kPageSelector = ".bloom-page";
const kTranslationGroupSelector = ".bloom-translationGroup";
const kVisibleEditableSelector = ".bloom-editable.bloom-visibility-code-on";

/** The panel itself, which editMode.less draws beside the box. */
export const kOverflowPanelClass = "bloom-overflowPanel";
export const kOverflowPanelTestId = "overflow-panel";
/** Which language's box the panel belongs to; a group can hold one box per language. */
const kPanelLanguageAttr = "data-overflow-panel-lang";
/**
 * Which box of the page the panel belongs to: the group's place in the page's flow order, which
 * is how the browser and C# name the same group. The panel is not inside the group, so this is
 * what says which box it is about.
 */
const kPanelBoxAttr = "data-overflow-panel-box";
// Where this panel sits in its group's stack: above the reflow panel, which takes the bottom.
const kOverflowPanelRank = 1;

// The feature whose subscription tier decides whether the offer can be taken. Must match the
// FlowText member of the C# FeatureName enum (FeatureRegistry.cs).
const kFlowTextFeatureName = "FlowText";

// The words of the warning, which are the ones Bloom's overflow tooltip has always used.
const kOverflowL10nId = "EditTab.Overflow";
const kOverflowEnglish = "This box has more text than will fit";

// What the panel says instead on a layout the reader scrolls: nothing is wrong there, because
// the reader sees the rest of the text by scrolling to it. Bloom said nothing at all about such
// a box until 6.5, which left an author who could see the text running out of the box with no
// word on whether that mattered.
const kScrollingIsFineL10nId = "EditTab.Overflow.ScrollingIsFine";
const kScrollingIsFineEnglish =
    "The reader will need to scroll to read all of this. This is fine.";

// What leads into the offer on such a layout, where the offer is a choice rather than the way
// out of a problem.
const kIfYouWantL10nId = "EditTab.FlowText.IfYouWantYouCan";
const kIfYouWantEnglish = "If you want, you can";

// The panel of each box that has one. It is not a child of its box -- it lives beside the page --
// so the link between the two is held here.
const panelByEditable = new Map<HTMLElement, HTMLElement>();

// Whether a box is where a run of text ends is partly C#'s to say, and its answer arrives after
// the panel has been drawn. This is how it gets back here.
setCreatePagesOffersChangedListener(updateOverflowPanels);

/**
 * Put the panel beside every box of these pages that holds more text than fits, and take it away
 * from every box that does not. Call this whenever a box has been measured: which boxes are
 * overfull is what the panel is about.
 *
 * `root` is a page, or anything holding pages.
 */
export function updateOverflowPanels(root: ParentNode = document): void {
    getPages(root).forEach((page) => {
        Array.from(
            page.querySelectorAll<HTMLElement>(kVisibleEditableSelector),
        ).forEach((editable) => {
            if (wantsPanel(editable)) {
                showPanel(editable, page);
            } else {
                removePanelFor(editable);
            }
        });
    });
}

/** Take every panel away, whether or not its box still holds more text than fits. */
export function removeOverflowPanels(root: ParentNode = document): void {
    Array.from(panelByEditable.values()).forEach(removePanel);
    panelByEditable.clear();
    // A panel whose box has gone is no longer in the map, and the panel is not inside the page,
    // so the search covers the whole document rather than what was handed in.
    const doc = root instanceof Document ? root : (root as Node).ownerDocument;
    Array.from(
        (doc ?? root).querySelectorAll<HTMLElement>(`.${kOverflowPanelClass}`),
    ).forEach(removePanel);
}

/** Does this box have a panel at the moment? */
export function hasOverflowPanel(editable: HTMLElement): boolean {
    return panelByEditable.has(editable);
}

/** The words on this box's offer to make pages, or undefined when it makes none. */
export function getCreatePagesButtonLabel(
    editable: HTMLElement,
): string | undefined {
    const panel = panelByEditable.get(editable);
    return (
        panel?.querySelector<HTMLElement>(`.${kCreatePagesButtonClass}`)
            ?.textContent ?? undefined
    );
}

/** Is this box offering to have Bloom make the pages the rest of its text needs? */
export function hasCreatePagesButton(editable: HTMLElement): boolean {
    return getCreatePagesButtonLabel(editable) !== undefined;
}

/** Does this box get a panel? It does when it holds more text than it shows. */
function wantsPanel(editable: HTMLElement): boolean {
    return editable.classList.contains("overflow");
}

function showPanel(editable: HTMLElement, page: HTMLElement): void {
    const anchor =
        editable.closest<HTMLElement>(kTranslationGroupSelector) ?? editable;
    const existing = panelByEditable.get(editable);
    const panel = existing ?? makePanel(editable, page, anchor);
    if (!existing) {
        attachSideBubble(anchor, panel, kOverflowPanelRank);
        panelByEditable.set(editable, panel);
    }

    renderRootSync(
        <OverflowPanel
            readerCanScroll={pageScrollsInsteadOfOverflowing(page)}
            canOfferCreatePages={canOfferCreatePages(editable, page)}
            onCreatePages={() => void createPagesFor(editable)}
            onOfferChanged={() => placeSideBubblesFor(anchor)}
        />,
        panel,
    );

    // renderRootSync has committed, so the panel has the height its placement is worked out from.
    placeSideBubblesFor(anchor);
}

function makePanel(
    editable: HTMLElement,
    page: HTMLElement,
    anchor: HTMLElement,
): HTMLElement {
    const panel = editable.ownerDocument.createElement("div");
    panel.className = `bloom-ui ${kSideBubbleClass} ${kOverflowPanelClass}`;
    panel.setAttribute("contenteditable", "false");
    panel.setAttribute("data-testid", kOverflowPanelTestId);
    panel.setAttribute(kPanelLanguageAttr, editable.getAttribute("lang") ?? "");
    panel.setAttribute(kPanelBoxAttr, `${getFlowGroupIndex(page, anchor)}`);
    return panel;
}

/**
 * Where this group comes among the page's groups that flow text can use, or -1 when the box is
 * in none of them. C# counts the same ones, so this is how a test, or Bloom, names the box a
 * panel is about.
 */
function getFlowGroupIndex(page: HTMLElement, anchor: HTMLElement): number {
    return getFlowGroupsOfPage(page).indexOf(anchor);
}

function removePanelFor(editable: HTMLElement): void {
    const panel = panelByEditable.get(editable);
    if (!panel) {
        return;
    }

    panelByEditable.delete(editable);
    removePanel(panel);
}

function removePanel(panel: HTMLElement): void {
    unmountRoot(panel);
    detachSideBubble(panel);
}

function getPages(root: ParentNode): HTMLElement[] {
    if (root instanceof HTMLElement && root.matches(kPageSelector)) {
        return [root];
    }

    return Array.from(root.querySelectorAll<HTMLElement>(kPageSelector));
}

// The source bubbles' own palette (sourceBubbles.less), so that the controls in the panel are
// drawn in the colours of the bubble they sit in rather than MUI's blue.
const kBubbleBorder = "#96668f";

/**
 * What the panel says: that the box holds more text than fits, and, where flow text could make
 * the pages the rest of the text needs, the offer to do that.
 *
 * The offer arrives a moment after the warning does, because whether this Bloom has the feature
 * at all is a question for the backend. onOfferChanged says so, because a panel that has grown a
 * row is no longer the height it was placed at.
 */
export const OverflowPanel: React.FunctionComponent<{
    /** Does this page's layout scroll rather than run out of room? */
    readerCanScroll: boolean;
    /** Is this the box where a run of text ends with more of it still to place? */
    canOfferCreatePages: boolean;
    onCreatePages: () => void;
    onOfferChanged: () => void;
}> = (props) => {
    const warning = useL10n(kOverflowEnglish, kOverflowL10nId);
    const scrollingIsFine = useL10n(
        kScrollingIsFineEnglish,
        kScrollingIsFineL10nId,
    );
    const ifYouWant = useL10n(kIfYouWantEnglish, kIfYouWantL10nId);
    const offerLabel = useL10n(
        kCreatePagesButtonEnglish,
        kCreatePagesButtonL10nId,
    );
    const featureStatus = useGetFeatureStatus(kFlowTextFeatureName);
    // The feature is part of this Bloom at all only when the experimental feature is on, which
    // is what visible says; enabled adds the subscription to that.
    const showOffer = props.canOfferCreatePages && featureStatus?.visible;
    const canTakeOffer = showOffer && featureStatus?.enabled;

    React.useEffect(() => props.onOfferChanged(), [showOffer, canTakeOffer]);

    const button = (
        <CreatePagesButton
            label={offerLabel}
            takeable={!!canTakeOffer}
            onClick={props.onCreatePages}
        />
    );

    return (
        <div
            css={css`
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 4px;
            `}
        >
            <div
                css={css`
                    display: flex;
                    align-items: center;
                    gap: 6px;
                `}
            >
                {/* The Attention icon is for the box that has run out of room. A box the
                    reader scrolls has not: nothing is wrong there, so it wears the drawing of
                    text flowing on instead, which is what the panel is about to offer. */}
                {props.readerCanScroll ? (
                    <FlowDrawing height={20} />
                ) : (
                    <img
                        css={css`
                            height: 20px;
                            width: 20px;
                        `}
                        src={`${getBloomApiPrefix(false)}images/Attention.svg`}
                        alt=""
                    />
                )}
                <span>{props.readerCanScroll ? scrollingIsFine : warning}</span>
            </div>
            {showOffer && props.readerCanScroll && <span>{ifYouWant}</span>}
            {showOffer && canTakeOffer && button}
            {showOffer && !canTakeOffer && (
                <RequiresSubscriptionAdjacentIconWrapper
                    featureName={kFlowTextFeatureName}
                >
                    {button}
                </RequiresSubscriptionAdjacentIconWrapper>
            )}
        </div>
    );
};

/**
 * The offer itself. A plain element rather than a MUI Button, because the end-to-end helpers
 * find it by its test id and read its words.
 *
 * `takeable` is what says whether the author can act on it, and not `disabled`, because
 * RequiresSubscriptionAdjacentIconWrapper clones whatever it wraps with a disabled of its own --
 * false, deliberately, because it dims and inerts the whole wrapper instead. The prop is declared
 * so that the wrapper has something to set, and ignored.
 */
const CreatePagesButton: React.FunctionComponent<{
    label: string;
    takeable: boolean;
    disabled?: boolean;
    onClick: () => void;
}> = (props) => (
    <div
        className={kCreatePagesButtonClass}
        role="button"
        data-testid={kCreatePagesButtonTestId}
        aria-disabled={!props.takeable}
        onClick={() => {
            if (props.takeable) {
                props.onClick();
            }
        }}
        css={css`
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 2px;
            padding: 3px 10px;
            border-radius: 4px;
            background-color: ${kBubbleBorder};
            color: white;
            font-family: inherit;
            font-size: inherit;
            font-weight: 500;
            line-height: 1.4;
            text-align: center;
            cursor: pointer;

            &:hover {
                filter: brightness(0.9);
            }
        `}
    >
        <FlowDrawing height={14} />
        {props.label}
    </div>
);
