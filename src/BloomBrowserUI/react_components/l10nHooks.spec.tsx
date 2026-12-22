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

    it("shows the English with its params filled in while the lookup has not answered", () => {
        act(() => {
            renderRoot(<TierSentence tier="Pro" />, container);
        });
        expect(pendingLookups).toHaveLength(1);
        expect(container.textContent).toBe('Requires at least "Pro".');
    });

    it("fills %0 params into the English as well as {0} ones", () => {
        const JoinHeading: React.FunctionComponent = () => (
            <span>
                {useL10n2({
                    english: 'Join the Bloom Team Collection "%0"',
                    key: "TeamCollection.JoinHeading",
                    params: ["Our Books"],
                })}
            </span>
        );
        act(() => {
            renderRoot(<JoinHeading />, container);
        });
        expect(pendingLookups).toHaveLength(1);
        expect(container.textContent).toBe(
            'Join the Bloom Team Collection "Our Books"',
        );
    });

    it("fills the params into the English when there is no key to look up", () => {
        const Unlocalized: React.FunctionComponent = () => (
            <span>
                {useL10n2({
                    english: "Hello {0}",
                    key: null,
                    params: ["Ann"],
                })}
            </span>
        );
        vi.useFakeTimers();
        try {
            act(() => {
                renderRoot(<Unlocalized />, container);
            });
            expect(container.textContent).toBe("Hello Ann");
            // With no key, the hook sets the English again on a timer; it must stay filled in.
            act(() => {
                vi.runAllTimers();
            });
            expect(pendingLookups).toHaveLength(0);
            expect(container.textContent).toBe("Hello Ann");
        } finally {
            vi.useRealTimers();
        }
    });
});
