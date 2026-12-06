import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../utils/reactRender";

// vi.mock factories are hoisted above the module body, so anything they use must be hoisted too.
const { mockGetWithPromise } = vi.hoisted(() => ({
    mockGetWithPromise: vi.fn(),
}));

vi.mock("../../utils/bloomApi", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("../../utils/bloomApi")>();
    return {
        ...actual,
        getWithPromise: mockGetWithPromise,
        get: vi.fn(),
        post: vi.fn(),
        postJson: vi.fn(),
    };
});

vi.mock("../../utils/WebSocketManager", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("../../utils/WebSocketManager")>();
    return {
        ...actual,
        useSubscribeToWebSocketForEvent: vi.fn(),
        useSubscribeToWebSocketForStringMessage: vi.fn(),
    };
});

import { useAppBuilderPublisherScreen } from "./useAppBuilderPublisherScreen";

const AppsScreenStandIn: React.FunctionComponent = () => {
    useAppBuilderPublisherScreen(true);
    return null;
};

function statusRequestCount(): number {
    return mockGetWithPromise.mock.calls.filter(
        (call) => call[0] === "publish/rab/status",
    ).length;
}

describe("useAppBuilderPublisherScreen when Bloom cannot read the Apps status (BL-17146)", () => {
    let container: HTMLDivElement;

    beforeEach(() => {
        vi.useFakeTimers();
        // Bloom answers publish/rab/status with an error each time, as it does when the
        // collection's "Bloom App Data/prepare.json" cannot be parsed. On the Alpha channel
        // Bloom shows a modal error dialog for every such failed request.
        mockGetWithPromise.mockImplementation((url: string) =>
            url === "publish/rab/status"
                ? Promise.reject(
                      new Error("Error in /bloom/api/publish/rab/status"),
                  )
                : Promise.resolve({ data: {} }),
        );
        container = document.createElement("div");
        document.body.appendChild(container);
    });

    afterEach(() => {
        act(() => unmountRoot(container));
        container.remove();
        mockGetWithPromise.mockReset();
        vi.useRealTimers();
    });

    it("stops asking for the status after a few failures, instead of every second for ever", async () => {
        await act(async () => {
            renderRoot(<AppsScreenStandIn />, container);
        });
        for (let second = 0; second < 30; second++) {
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1000);
            });
        }
        // Each failed request is one more error report for the user, so the screen must not
        // keep asking while nothing has changed.
        expect(statusRequestCount()).toBeLessThanOrEqual(4);
    });
});
