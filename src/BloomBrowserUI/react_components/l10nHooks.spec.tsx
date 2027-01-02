import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { renderRoot, unmountRoot } from "../utils/reactRender";

// Each lookup's callback is kept, so a test can answer the lookups in any order, as Bloom's
// server may.
const pendingLookups: {
    params: string[] | undefined;
    callback: (text: string, success: boolean) => void;
}[] = [];

vi.mock("./l10n", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./l10n")>()),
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

const L10nSpan: React.FunctionComponent<{
    options: Parameters<typeof useL10n2>[0];
}> = (props) => <span>{useL10n2(props.options)}</span>;

const TierSentence: React.FunctionComponent<{ tier: string }> = (props) => (
    <L10nSpan
        options={{
            english: 'Requires at least "{0}".',
            key: "Subscription.RequiredTierForFeatureSentence",
            params: [props.tier],
        }}
    />
);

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
        vi.useRealTimers();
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

    it.each([
        ['Requires at least "{0}".', 'Requires at least "Pro".'],
        [
            'Join the Bloom Team Collection "%0"',
            'Join the Bloom Team Collection "Pro"',
        ],
    ])(
        "shows %j with its params filled in while the lookup has not answered",
        (english, expected) => {
            act(() => {
                renderRoot(
                    <L10nSpan
                        options={{ english, key: "Some.Key", params: ["Pro"] }}
                    />,
                    container,
                );
            });
            expect(pendingLookups).toHaveLength(1);
            expect(container.textContent).toBe(expected);
        },
    );

    it("fills the params into the English when there is no key to look up", () => {
        vi.useFakeTimers();
        act(() => {
            renderRoot(
                <L10nSpan
                    options={{
                        english: "Hello {0}",
                        key: null,
                        params: ["Ann"],
                    }}
                />,
                container,
            );
        });
        expect(container.textContent).toBe("Hello Ann");
        // With no key, the hook sets the English again on a timer; it must stay filled in.
        act(() => {
            vi.runAllTimers();
        });
        expect(pendingLookups).toHaveLength(0);
        expect(container.textContent).toBe("Hello Ann");
    });

    it("keeps a leading ampersand in text that is not looked up, such as a collection's name", () => {
        vi.useFakeTimers();
        act(() => {
            renderRoot(
                <L10nSpan
                    options={{ english: "&Co Books", key: "already-localized" }}
                />,
                container,
            );
        });
        expect(container.textContent).toBe("&Co Books");
        act(() => {
            vi.runAllTimers();
        });
        expect(container.textContent).toBe("&Co Books");
    });
});
