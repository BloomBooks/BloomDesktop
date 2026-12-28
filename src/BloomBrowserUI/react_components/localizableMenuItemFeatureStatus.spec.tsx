import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../utils/reactRender";
import type { FeatureStatus } from "./featureStatus";
import { LocalizableMenuItem } from "./localizableMenuItem";

// What the item's own query (useGetFeatureStatus) has learned so far, and the answer that a fresh
// request (getFeatureStatusAsync) will get. Each test sets these.
let hookStatus: FeatureStatus | undefined;
let resolveRequest: ((status: FeatureStatus | undefined) => void) | undefined;
const requestedFeatures: (string | undefined)[] = [];
const openSubscriptionSettings = vi.fn();

vi.mock("./featureStatus", () => ({
    useGetFeatureStatus: (featureName: string | undefined) =>
        featureName ? hookStatus : undefined,
    useGetFeatureAvailabilityMessage: () => "",
    getFeatureStatusAsync: (featureName: string | undefined) => {
        requestedFeatures.push(featureName);
        return new Promise<FeatureStatus | undefined>((resolve) => {
            resolveRequest = resolve;
        });
    },
    openBloomSubscriptionSettings: () => openSubscriptionSettings(),
}));

function makeStatus(enabled: boolean): FeatureStatus {
    return {
        localizedFeature: "Spreadsheet",
        localizedTier: "Pro",
        subscriptionTier: "Pro",
        enabled,
        visible: true,
    };
}

let container: HTMLDivElement | undefined;

beforeEach(() => {
    hookStatus = undefined;
    resolveRequest = undefined;
    requestedFeatures.length = 0;
    openSubscriptionSettings.mockClear();
});

afterEach(() => {
    if (container) {
        act(() => {
            unmountRoot(container!);
        });
        container.remove();
        container = undefined;
    }
});

// Renders one item and clicks it. Returns the spy that stands for the item's command.
function renderAndClick(featureName: string | undefined) {
    const command = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    renderItem(featureName, command);
    clickItem();
    return command;
}

// Renders the item into the current container again, as React does when its status arrives.
function renderItem(
    featureName: string | undefined,
    command: React.MouseEventHandler,
) {
    act(() => {
        renderRoot(
            <LocalizableMenuItem
                english="Export to Spreadsheet"
                l10nId={null}
                featureName={featureName}
                onClick={command}
            />,
            container!,
        );
    });
}

function clickItem() {
    const item = container?.querySelector<HTMLElement>('li[role="menuitem"]');
    if (!item) {
        fail("The menu item did not render, so nothing can be clicked.");
    }
    act(() => {
        item.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

async function answerRequest(status: FeatureStatus | undefined) {
    if (!resolveRequest) {
        fail(
            "The click did not ask Bloom for the feature status, so it cannot have waited for it.",
        );
    }
    await act(async () => {
        resolveRequest!(status);
    });
}

describe("LocalizableMenuItem clicked before its feature status arrives", () => {
    it("opens the Subscription page, and does not run the command, when the subscription lacks the feature", async () => {
        const command = renderAndClick("Spreadsheet");
        expect(command).not.toHaveBeenCalled();

        await answerRequest(makeStatus(false));

        expect(requestedFeatures).toEqual(["Spreadsheet"]);
        expect(command).not.toHaveBeenCalled();
        expect(openSubscriptionSettings).toHaveBeenCalledTimes(1);
    });

    it("runs the command once the status says the subscription has the feature", async () => {
        const command = renderAndClick("Spreadsheet");
        expect(command).not.toHaveBeenCalled();

        await answerRequest(makeStatus(true));

        expect(command).toHaveBeenCalledTimes(1);
        expect(openSubscriptionSettings).not.toHaveBeenCalled();
    });

    it("runs the command once when the item is clicked again before the status arrives", async () => {
        const command = renderAndClick("Spreadsheet");
        clickItem();

        await answerRequest(makeStatus(true));

        expect(requestedFeatures).toEqual(["Spreadsheet"]);
        expect(command).toHaveBeenCalledTimes(1);
    });

    it("runs the command once when the item's own status arrives between two clicks", async () => {
        const command = renderAndClick("Spreadsheet");
        hookStatus = makeStatus(true);
        renderItem("Spreadsheet", command);
        clickItem();

        await answerRequest(makeStatus(true));

        expect(command).toHaveBeenCalledTimes(1);
    });

    it("does nothing when the item has gone by the time the status arrives", async () => {
        const command = renderAndClick("Spreadsheet");
        act(() => {
            unmountRoot(container!);
        });

        await answerRequest(makeStatus(true));

        expect(command).not.toHaveBeenCalled();
        expect(openSubscriptionSettings).not.toHaveBeenCalled();
    });

    it("does nothing when the item's menu was closed by the time the status arrives", async () => {
        const command = renderAndClick("Spreadsheet");
        // A closed MUI Menu that stays mounted hides itself with visibility: hidden.
        container!.style.visibility = "hidden";

        await answerRequest(makeStatus(true));

        expect(command).not.toHaveBeenCalled();
        expect(openSubscriptionSettings).not.toHaveBeenCalled();
    });
});

describe("LocalizableMenuItem clicked once its feature status is known", () => {
    it("runs the command at once when the feature is enabled", () => {
        hookStatus = makeStatus(true);
        const command = renderAndClick("Spreadsheet");

        expect(command).toHaveBeenCalledTimes(1);
        expect(requestedFeatures).toEqual([]);
    });

    it("opens the Subscription page at once when the feature is not enabled", () => {
        hookStatus = makeStatus(false);
        const command = renderAndClick("Spreadsheet");

        expect(command).not.toHaveBeenCalled();
        expect(openSubscriptionSettings).toHaveBeenCalledTimes(1);
        expect(requestedFeatures).toEqual([]);
    });

    it("runs the command at once when the item needs no feature", () => {
        const command = renderAndClick(undefined);

        expect(command).toHaveBeenCalledTimes(1);
        expect(requestedFeatures).toEqual([]);
    });
});
