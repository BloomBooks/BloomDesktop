import * as React from "react";
import { act } from "react";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "./reactRender";
import { useApiData, useWatchApiData } from "./bloomApi";
import WebSocketManager from "./WebSocketManager";

const ShowApiData: React.FunctionComponent<{ url: string }> = (props) => {
    const value = useApiData<string>(props.url, "nothing yet");
    return <div data-testid="value">{value}</div>;
};

// The websocket event that makes ShowWatchedApiData ask again.
const watchedContext = "book";
const watchedEventId = "indicatorInfo";

const ShowWatchedApiData: React.FunctionComponent<{ url: string }> = (
    props,
) => {
    const value = useWatchApiData<string>(
        props.url,
        "nothing yet",
        watchedContext,
        watchedEventId,
    );
    return <div data-testid="value">{value}</div>;
};

// Each request that a hook makes, with a way to answer it when the test chooses.
type PendingRequest = { url: string; answer: (data: string) => void };
let requests: PendingRequest[];
let container: HTMLDivElement;

async function render(
    Component: React.FunctionComponent<{ url: string }>,
    url: string,
) {
    await act(async () => {
        renderRoot(<Component url={url} />, container);
    });
}
function shown() {
    return container.querySelector('[data-testid="value"]')?.textContent;
}
function requestsFor(url: string) {
    return requests.filter((r) => r.url.endsWith(url));
}
async function answer(request: PendingRequest, data: string) {
    await act(async () => {
        request.answer(data);
    });
}
async function fireWatchedEvent() {
    await act(async () => {
        WebSocketManager.mockSend(watchedContext, {
            clientContext: watchedContext,
            id: watchedEventId,
        });
    });
}

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    requests = [];
    vi.spyOn(axios, "get").mockImplementation(
        (url: string) =>
            new Promise((resolve) => {
                requests.push({
                    url,
                    answer: (data) => resolve({ data }),
                });
            }) as ReturnType<typeof axios.get>,
    );
});

afterEach(() => {
    unmountRoot(container);
    container.remove();
    vi.restoreAllMocks();
});

describe.each([
    ["useApiData", ShowApiData],
    ["useWatchApiData", ShowWatchedApiData],
])("%s", (_name, Component) => {
    it("shows the answer for its current url when the answer for an earlier url comes last", async () => {
        await render(Component, "book/info?id=first");
        await render(Component, "book/info?id=second");

        await answer(requestsFor("book/info?id=second")[0], "second book");
        expect(shown()).toBe("second book");

        await answer(requestsFor("book/info?id=first")[0], "first book");
        expect(shown()).toBe("second book");
    });
});

describe("useWatchApiData", () => {
    it("asks again when its event comes, and shows the answer to the latest ask when an earlier one comes last", async () => {
        const url = "book/info?id=first";
        await render(ShowWatchedApiData, url);
        await answer(requestsFor(url)[0], "facts before the change");
        expect(shown()).toBe("facts before the change");

        await fireWatchedEvent();
        expect(requestsFor(url), "the event should ask again").toHaveLength(2);
        await fireWatchedEvent();
        expect(requestsFor(url), "the event should ask again").toHaveLength(3);
        const [, earlierAsk, latestAsk] = requestsFor(url);

        await answer(latestAsk, "facts after the second change");
        expect(shown()).toBe("facts after the second change");

        await answer(earlierAsk, "facts after the first change");
        expect(shown()).toBe("facts after the second change");
    });
});
