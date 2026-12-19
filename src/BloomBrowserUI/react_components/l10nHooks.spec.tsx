import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { renderRoot, unmountRoot } from "../utils/reactRender";

// Each lookup's callback is kept, so a test can answer the lookups in any order, as Bloom's
// server may.
const pendingLookups: {
    params: string[] | undefined;
    callback: (text: string, success: boolean) => void;
}[] = [];

vi.mock("./l10n", () => ({
    getLocalization: (options: {
        l10nParams?: string[];
        callback: (text: string, success: boolean) => void;
    }) => {
        pendingLookups.push({
            params: options.l10nParams,
            callback: options.callback,
        });
    },
}));

import { useL10n2 } from "./l10nHooks";

const TierSentence: React.FunctionComponent<{ tier: string }> = (props) => {
    const text = useL10n2({
        english: 'Requires at least "{0}".',
        key: "Subscription.RequiredTierForFeatureSentence",
        params: [props.tier],
    });
    return <span>{text}</span>;
};

describe("useL10n2", () => {
    let container: HTMLDivElement;

    beforeEach(() => {
        pendingLookups.length = 0;
        container = document.createElement("div");
        document.body.appendChild(container);
    });

    afterEach(() => {
        unmountRoot(container);
        container.remove();
    });

    it("shows the English with its params filled in while the lookup is pending", () => {
        act(() => {
            renderRoot(<TierSentence tier="Pro" />, container);
        });
        expect(pendingLookups.length).toBe(1);
        expect(container.textContent).toBe('Requires at least "Pro".');
    });

    it("keeps the text for the latest params when the lookup for earlier params answers last", () => {
        // A parameter often arrives later through an API call, as a feature's tier does: the
        // first render has "" and a later one has the real value.
        act(() => {
            renderRoot(<TierSentence tier="" />, container);
        });
        act(() => {
            renderRoot(<TierSentence tier="Pro" />, container);
        });
        expect(pendingLookups.map((lookup) => lookup.params)).toEqual([
            [""],
            ["Pro"],
        ]);

        act(() => {
            pendingLookups[1].callback('Requires at least "Pro".', true);
        });
        expect(container.textContent).toBe('Requires at least "Pro".');

        act(() => {
            pendingLookups[0].callback('Requires at least "".', true);
        });
        expect(container.textContent).toBe('Requires at least "Pro".');
    });
});
