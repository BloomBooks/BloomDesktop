import * as React from "react";
import { act } from "react";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "./reactRender";
import { useApiData, useWatchApiData } from "./bloomApi";

const ShowApiData: React.FunctionComponent<{ url: string }> = (props) => {
    const value = useApiData<string>(props.url, "nothing yet");
    return <div data-testid="value">{value}</div>;
};

const ShowWatchedApiData: React.FunctionComponent<{ url: string }> = (
    props,
) => {
    const value = useWatchApiData<string>(
        props.url,
        "nothing yet",
        "book",
        "indicatorInfo",
    );
    return <div data-testid="value">{value}</div>;
};

describe.each([
    ["useApiData", ShowApiData],
    ["useWatchApiData", ShowWatchedApiData],
])("%s", (_name, Component) => {
    let container: HTMLDivElement;
    // Each request that the hook makes, with a way to answer it when the test chooses.
    let requests: { url: string; answer: (data: string) => void }[];

    const render = async (url: string) => {
        await act(async () => {
            renderRoot(<Component url={url} />, container);
        });
    };
    const shown = () =>
        container.querySelector('[data-testid="value"]')?.textContent;
    const answer = async (url: string, data: string) => {
        const request = requests.find((r) => r.url.endsWith(url));
        if (!request) throw new Error(`no request was made for ${url}`);
        await act(async () => {
            request.answer(data);
        });
    };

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

    it("shows the answer for its current url when the answer for an earlier url comes last", async () => {
        await render("book/info?id=first");
        await render("book/info?id=second");

        await answer("book/info?id=second", "second book");
        expect(shown()).toBe("second book");

        await answer("book/info?id=first", "first book");
        expect(shown()).toBe("second book");
    });
});
