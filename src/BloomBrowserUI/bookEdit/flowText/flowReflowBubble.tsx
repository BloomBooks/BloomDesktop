// The panel a chained group shows while a refit of its chain waits to be run.
//
// Text never moves across pages on its own. A pass that finds the pages after this one need
// refitting only records that with Bloom (flowText/pendingWalks), and the user decides when the
// work happens: now, with the button here, or whenever they change pages, if the checkbox here
// says so.
//
// The panel is one of the family of panels that sit in the dark area to the right of the page
// (flowSideBubble.ts), which is what puts it there and draws it in the source bubbles' own
// palette. It takes the bottom place in its group's stack, so a group that is also offering to
// create pages shows that offer above this.
//
// This module must not import flowTrigger: the trigger calls into here, and the two importing
// each other is the cycle the comment on FlowPassRunner is about. The trigger hands over the one
// thing here that needs it, the wait for this page to finish its own moves, through
// setFlowSettleWaiter.

import { css } from "@emotion/react";
import { Button, Checkbox, FormControlLabel } from "@mui/material";
import * as React from "react";

import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";
import { renderRootSync, unmountRoot } from "../../utils/reactRender";
import { waitForBoundaryQueue } from "./flowBoundaryClient";
import { FlowDrawing } from "./flowDrawing";
import { isFlowTextAvailable } from "./flowTextAvailable";
import {
    kAutoPagesEnglish,
    kAutoPagesL10nId,
    kAutoPagesTestId,
    kChainedGroupSelector,
    kFlowChainAttr,
    kReflowBubbleClass,
    kReflowBubbleTestId,
    kReflowNowEnglish,
    kReflowNowL10nId,
    kReflowNowTestId,
    kReflowOnPageChangeEnglish,
    kReflowOnPageChangeL10nId,
    kReflowOnPageChangeTestId,
    kReflowPendingEnglish,
    kReflowPendingL10nId,
} from "./flowConstants";
import {
    getAutoPages,
    getPendingWalks,
    getReflowOnPageChange,
    postAutoPages,
    postReflowNow,
    postReflowOnPageChange,
} from "./flowReflowClient";
import {
    attachSideBubble,
    detachSideBubble,
    kSideBubbleClass,
    placeSideBubblesFor,
} from "./flowSideBubble";

const kPageSelector = ".bloom-page";
const kTranslationGroupSelector = ".bloom-translationGroup";
const kVisibleEditableSelector = ".bloom-editable.bloom-visibility-code-on";
const kBubbleSelector = `.${kReflowBubbleClass}`;
// Where this panel sits in its group's stack: at the bottom, so that it keeps the same place
// whether or not the group is also offering to create pages.
const kReflowBubbleRank = 0;

// The panel of each group that has one. It is not a child of its group -- it lives beside the
// page -- so the link between the two is held here.
const bubbleByGroup = new Map<HTMLElement, HTMLElement>();

// The wait for the page being edited to finish moving its own text, which the trigger owns.
// Undefined outside the editor, where there is no pass to wait for.
let settleWaiter: (() => Promise<void>) | undefined;

// One refresh runs at a time: the events that ask for one arrive in pairs (the browser knows it
// has just made a walk pending, and Bloom says so over the websocket), and two reads in flight
// would each write the bubbles from its own answer.
let refreshing = false;
let wantedAgain = false;
let refreshTail: Promise<void> = Promise.resolve();

/**
 * Hand over the wait for this page to finish its own moves. The trigger calls this as it takes
 * the page up and again with undefined as it lets it go.
 */
export function setFlowSettleWaiter(
    waiter: (() => Promise<void>) | undefined,
): void {
    settleWaiter = waiter;
}

/**
 * Put the panel beside every chained group on this page whose own chain has a refit waiting,
 * and take it away from every other group.
 *
 * Nothing is remembered between pages: which chains are waiting is Bloom's to say, and the
 * answer is read afresh each time.
 *
 * Settles when the panels are up to date, including a refresh asked for while this one ran.
 */
export function refreshReflowBubbles(
    root: ParentNode = document,
): Promise<void> {
    if (!isFlowTextAvailable()) {
        return Promise.resolve();
    }

    if (refreshing) {
        wantedAgain = true;
        return refreshTail;
    }

    refreshing = true;
    refreshTail = updateBubbles(root).then(() => {
        refreshing = false;
        if (wantedAgain) {
            wantedAgain = false;
            return refreshReflowBubbles(root);
        }

        return undefined;
    });
    return refreshTail;
}

/** Take every panel away, whether or not its chain still has a refit waiting. */
export function removeReflowBubbles(root: ParentNode): void {
    Array.from(bubbleByGroup.values()).forEach(removeBubble);
    bubbleByGroup.clear();
    // A panel whose group has gone is no longer in the map, and the panel is not inside the
    // page, so the search covers the whole document rather than what was handed in.
    const doc = root instanceof Document ? root : (root as Node).ownerDocument;
    Array.from(
        (doc ?? root).querySelectorAll<HTMLElement>(kBubbleSelector),
    ).forEach(removeBubble);
}

/** The panel beside this group, if it has one. */
export function getReflowBubbleFor(
    group: HTMLElement,
): HTMLElement | undefined {
    return bubbleByGroup.get(group);
}

async function updateBubbles(root: ParentNode): Promise<void> {
    const status = await getPendingWalks();
    if (!status) {
        // Bloom could not be asked. What the page shows is what it last said, which is better
        // than claiming nothing is waiting.
        return;
    }

    const waitingChains = new Set(status.pending ? status.chainIds : []);
    // The reply usually carries the settings; when it does not, each is a question of its own.
    const onPageChange =
        status.reflowOnPageChange ?? (await getReflowOnPageChange());
    const autoPages = status.autoPages ?? (await getAutoPages());

    const shown = new Set<HTMLElement>();
    getGroupsOnPages(root).forEach((group) => {
        const chainId = group.getAttribute(kFlowChainAttr);
        if (chainId && waitingChains.has(chainId)) {
            showBubble(group, onPageChange, autoPages);
            shown.add(group);
        }
    });

    // A panel whose group is not one of those has nothing left to be about: its chain's refit
    // has run, or the group has left its chain, or its page is no longer the one being edited.
    Array.from(bubbleByGroup.keys()).forEach((group) => {
        if (!shown.has(group)) {
            takeBubbleFrom(group);
        }
    });
}

/** The chained groups of every page under `root` that have a box the reader can see. */
function getGroupsOnPages(root: ParentNode): HTMLElement[] {
    const groups: HTMLElement[] = [];
    getPages(root).forEach((page) => {
        page.querySelectorAll<HTMLElement>(
            `${kChainedGroupSelector} > ${kVisibleEditableSelector}`,
        ).forEach((editable) => {
            const group = editable.closest<HTMLElement>(
                kTranslationGroupSelector,
            );
            if (group && !groups.includes(group)) {
                groups.push(group);
            }
        });
    });
    return groups;
}

function showBubble(
    group: HTMLElement,
    onPageChange: boolean,
    autoPages: boolean,
): void {
    const page = group.closest<HTMLElement>(kPageSelector);
    if (!page) {
        return;
    }

    const existing = bubbleByGroup.get(group);
    const bubble = existing ?? makeBubble(group.ownerDocument);
    if (!existing) {
        attachSideBubble(group, bubble, kReflowBubbleRank);
        bubbleByGroup.set(group, bubble);
    }

    // The panel is only ever up while a refit is waiting, so this always says so. The end-to-end
    // helpers pick the panel out by it.
    renderRootSync(
        <ReflowBubble
            reflowOnPageChange={onPageChange}
            autoPages={autoPages}
            onReflowNow={reflowNow}
            onReflowOnPageChangeChanged={postReflowOnPageChange}
            onAutoPagesChanged={postAutoPages}
        />,
        bubble,
    );

    // renderRootSync has committed, so the panel has the height its placement is worked out
    // from.
    placeSideBubblesFor(group);
}

function makeBubble(document: Document): HTMLElement {
    const bubble = document.createElement("div");
    bubble.className = `bloom-ui ${kSideBubbleClass} ${kReflowBubbleClass}`;
    bubble.setAttribute("contenteditable", "false");
    bubble.setAttribute("data-testid", kReflowBubbleTestId);
    return bubble;
}

function takeBubbleFrom(group: HTMLElement): void {
    const bubble = bubbleByGroup.get(group);
    if (!bubble) {
        return;
    }

    bubbleByGroup.delete(group);
    removeBubble(bubble);
}

function removeBubble(bubble: HTMLElement): void {
    unmountRoot(bubble);
    detachSideBubble(bubble);
}

/**
 * Run the waiting refits.
 *
 * This page's own moves go first. A refit that started while the browser still had text to hand
 * to the next page would refuse that move, and the page being edited would keep text that no
 * longer fits it; and the requests the page is about to make are part of what the refit has to
 * do. So the wait covers both the trigger's pass and the round trips it has asked for.
 */
async function reflowNow(): Promise<void> {
    if (settleWaiter) {
        await settleWaiter();
    }

    await waitForBoundaryQueue();
    await postReflowNow();
}

// The source bubbles' own palette (sourceBubbles.less), so that the controls in the panel are
// drawn in the colours of the bubble they sit in rather than MUI's blue.
const kBubbleBorder = "#96668f";
const kBubbleText = "black";

/** One of the panel's settings: a checkbox drawn in the bubble's palette. */
const SettingCheckbox: React.FunctionComponent<{
    testId: string;
    label: string;
    checked: boolean;
    onChanged: (value: boolean) => void;
}> = (props) => (
    <FormControlLabel
        css={css`
            margin: 0;
            .MuiFormControlLabel-label {
                font-family: inherit;
                font-size: inherit;
                line-height: 1.3;
                color: ${kBubbleText};
                // The panel is sized to its content (editMode.less), and this is what
                // makes the label one line for it to be sized to.
                white-space: nowrap;
            }
        `}
        control={
            <Checkbox
                size="small"
                // On the input itself, not on the wrapper the checkbox draws, so that
                // what a test finds is the thing it can tick.
                inputProps={{ "data-testid": props.testId }}
                checked={props.checked}
                onChange={(event) => props.onChanged(event.target.checked)}
                css={css`
                    padding: 2px;
                    margin-right: 4px;
                    color: ${kBubbleBorder};
                    &.Mui-checked {
                        color: ${kBubbleBorder};
                    }
                `}
            />
        }
        label={props.label}
    />
);

/**
 * What the panel says: that a refit is waiting, a way to have every page change run it, whether a
 * refit may add and remove pages, and a button to run it now.
 */
export const ReflowBubble: React.FunctionComponent<{
    reflowOnPageChange: boolean;
    autoPages: boolean;
    onReflowOnPageChangeChanged: (value: boolean) => Promise<void>;
    onAutoPagesChanged: (value: boolean) => Promise<void>;
    onReflowNow: () => Promise<void>;
}> = (props) => {
    const [onPageChange, setOnPageChange] = React.useState(
        props.reflowOnPageChange,
    );
    const [autoPages, setAutoPages] = React.useState(props.autoPages);
    const [running, setRunning] = React.useState(false);
    const pendingLabel = useFlowLabel(
        kReflowPendingL10nId,
        kReflowPendingEnglish,
    );
    const onPageChangeLabel = useFlowLabel(
        kReflowOnPageChangeL10nId,
        kReflowOnPageChangeEnglish,
    );
    const autoPagesLabel = useFlowLabel(kAutoPagesL10nId, kAutoPagesEnglish);
    const reflowNowLabel = useFlowLabel(kReflowNowL10nId, kReflowNowEnglish);

    // The panel is rendered again each time Bloom is asked what is waiting, and both settings are
    // the book's rather than this panel's: another page's panel can have changed them.
    React.useEffect(
        () => setOnPageChange(props.reflowOnPageChange),
        [props.reflowOnPageChange],
    );
    React.useEffect(() => setAutoPages(props.autoPages), [props.autoPages]);

    return (
        <div
            css={css`
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 2px;
            `}
        >
            <div
                css={css`
                    display: flex;
                    flex-direction: column;
                    align-items: flex-start;
                    gap: 2px;
                    font-weight: bold;
                `}
            >
                <FlowDrawing height={14} />
                {pendingLabel}
            </div>
            <SettingCheckbox
                testId={kReflowOnPageChangeTestId}
                label={onPageChangeLabel}
                checked={onPageChange}
                onChanged={(value) => {
                    setOnPageChange(value);
                    void props.onReflowOnPageChangeChanged(value);
                }}
            />
            <SettingCheckbox
                testId={kAutoPagesTestId}
                label={autoPagesLabel}
                checked={autoPages}
                onChanged={(value) => {
                    setAutoPages(value);
                    void props.onAutoPagesChanged(value);
                }}
            />
            <Button
                size="small"
                variant="contained"
                data-testid={kReflowNowTestId}
                disabled={running}
                onClick={() => {
                    setRunning(true);
                    void props.onReflowNow().finally(() => setRunning(false));
                }}
                css={css`
                    margin-top: 3px;
                    font-family: inherit;
                    font-size: inherit;
                    text-transform: none;
                    padding: 1px 10px;
                    min-width: 0;
                    box-shadow: none;
                    background-color: ${kBubbleBorder};
                    color: white;
                    &:hover {
                        background-color: ${kBubbleBorder};
                        filter: brightness(0.9);
                        box-shadow: none;
                    }
                `}
            >
                {reflowNowLabel}
            </Button>
        </div>
    );
};

/**
 * The localized words, with the English standing in until the answer arrives. The localization
 * manager answers asynchronously and there is nothing else to hang the call on, so this is a
 * useEffect; a unit test has no manager, and the English is right there, so a failure to
 * localize must not stop the panel appearing.
 */
function useFlowLabel(l10nId: string, english: string): string {
    const [text, setText] = React.useState(english);
    React.useEffect(() => {
        let wanted = true;
        try {
            theOneLocalizationManager
                .asyncGetText(l10nId, english, "")
                .done((answer: string) => {
                    if (wanted && answer) {
                        setText(answer);
                    }
                });
        } catch {
            // Keep the English.
        }

        return () => {
            wanted = false;
        };
    }, [l10nId, english]);
    return text;
}

function getPages(root: ParentNode): HTMLElement[] {
    if (root instanceof HTMLElement && root.matches(kPageSelector)) {
        return [root];
    }

    return Array.from(root.querySelectorAll<HTMLElement>(kPageSelector));
}
