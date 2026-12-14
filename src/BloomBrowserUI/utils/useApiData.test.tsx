import * as React from "react";
import { act } from "react";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "./reactRender";
import {
    useApiData,
    useApiStringState,
    useWatchApiData,
    useWatchApiObject,
} from "./bloomApi";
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
async function sendWebSocketMessage(
    clientContext: string,
    id: string,
    payload: Record<string, unknown> = {},
) {
    await act(async () => {
        WebSocketManager.mockSend(clientContext, {
            clientContext,
            id,
            ...payload,
        });
    });
}
async function fireWatchedEvent() {
    await sendWebSocketMessage(watchedContext, watchedEventId);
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

// The login state, which useLoginState watches this way: an answer to account/status, kept up to
// date by "loginStateChanged" on the "account" websocket.
const loginContext = "account";
const loginEventId = "loginStateChanged";
const statusUrl = "account/status";

const ShowWatchedApiObject: React.FunctionComponent<{ url: string }> = (
    props,
) => {
    const value = useWatchApiObject<{ email: string }>(
        props.url,
        { email: "nobody yet" },
        loginContext,
        loginEventId,
    );
    return <div data-testid="value">{value.email}</div>;
};

async function answerWithEmail(request: PendingRequest, email: string) {
    await answer(request, JSON.stringify({ email }));
}

describe("useWatchApiObject", () => {
    it("shows the answer to its request when no websocket message has come", async () => {
        await render(ShowWatchedApiObject, statusUrl);
        await answerWithEmail(
            requestsFor(statusUrl)[0],
            "signed-in@example.com",
        );
        expect(shown()).toBe("signed-in@example.com");
    });

    it("keeps a websocket message's value when the answer to an earlier request comes after it", async () => {
        await render(ShowWatchedApiObject, statusUrl);
        await sendWebSocketMessage(loginContext, loginEventId, {
            email: "signed-in@example.com",
        });
        expect(shown()).toBe("signed-in@example.com");

        await answerWithEmail(requestsFor(statusUrl)[0], "");
        expect(shown()).toBe("signed-in@example.com");
    });

    it("shows the answer to the latest request when an earlier answer comes last", async () => {
        await render(ShowWatchedApiObject, statusUrl);
        // A reconnected websocket makes the hook ask again.
        await sendWebSocketMessage(
            loginContext,
            `websocket/open/${loginContext}`,
        );
        expect(requestsFor(statusUrl)).toHaveLength(2);
        const [earlierAsk, latestAsk] = requestsFor(statusUrl);

        await answerWithEmail(latestAsk, "after@example.com");
        await answerWithEmail(earlierAsk, "before@example.com");
        expect(shown()).toBe("after@example.com");
    });

    it("shows the answer for its current url when the answer for an earlier url comes last", async () => {
        await render(ShowWatchedApiObject, "account/status?id=first");
        await render(ShowWatchedApiObject, "account/status?id=second");

        await answerWithEmail(
            requestsFor("account/status?id=second")[0],
            "second@example.com",
        );
        await answerWithEmail(
            requestsFor("account/status?id=first")[0],
            "first@example.com",
        );
        expect(shown()).toBe("second@example.com");
    });
});

// A string setting that the user can change, such as the BloomPUB screen's publishing method.
const settingUrl = "publish/bloompub/method";

const ChooseApiString: React.FunctionComponent<{ url: string }> = (props) => {
    const [value, setValue] = useApiStringState(props.url, "file");
    return (
        <div>
            <div data-testid="value">{value}</div>
            <button data-testid="choose" onClick={() => setValue("wifi")} />
        </div>
    );
};

describe("useApiStringState", () => {
    it("shows the answer to its request when nothing was chosen first", async () => {
        await render(ChooseApiString, settingUrl);
        await answer(requestsFor(settingUrl)[0], "usb");
        expect(shown()).toBe("usb");
    });

    it("keeps a value chosen before the answer to its request comes", async () => {
        await render(ChooseApiString, settingUrl);
        const [ask] = requestsFor(settingUrl);
        await act(async () => {
            container
                .querySelector<HTMLButtonElement>('[data-testid="choose"]')!
                .click();
        });
        expect(shown()).toBe("wifi");

        // Bloom read the setting before it saved the choice, so the answer names the old value.
        await answer(ask, "file");
        expect(shown()).toBe("wifi");
    });
});
