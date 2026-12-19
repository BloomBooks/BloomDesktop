import * as React from "react";
import { act } from "react";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../utils/reactRender";
import WebSocketManager from "../utils/WebSocketManager";
import { useLoginState } from "./useLoginState";

// What the hook last gave its component.
let latest: ReturnType<typeof useLoginState>;
const ShowLogin: React.FunctionComponent = () => {
    latest = useLoginState();
    return null;
};

// Each request for the login state, with a way to answer it when the test chooses.
type PendingRequest = { url: string; answer: (data: object) => void };
let requests: PendingRequest[];
let container: HTMLDivElement;

async function answer(request: PendingRequest, data: object) {
    await act(async () => {
        request.answer(data);
    });
}
// Bloom's broadcast when the login changes, which carries the new state.
async function changeLogin(state: { email: string; loginId: string }) {
    await act(async () => {
        WebSocketManager.mockSend("account", {
            clientContext: "account",
            id: "loginStateChanged",
            ...state,
        });
    });
}

beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    requests = [];
    vi.spyOn(axios, "get").mockImplementation(
        (url: string) =>
            new Promise((resolve) => {
                requests.push({ url, answer: (data) => resolve({ data }) });
            }) as ReturnType<typeof axios.get>,
    );
    await act(async () => {
        renderRoot(<ShowLogin />, container);
    });
});

afterEach(() => {
    unmountRoot(container);
    container.remove();
    vi.restoreAllMocks();
});

describe("useLoginState", () => {
    it("gives the login that Bloom reports", async () => {
        expect(requests, "should ask Bloom for the state").toHaveLength(1);
        expect(requests[0].url).toContain("account/status");
        expect(latest.loginId).toBeUndefined();

        await answer(requests[0], { email: "a@example.org", loginId: "id1" });

        expect(latest.email).toBe("a@example.org");
        expect(latest.loginId).toBe("id1");
    });

    it("gives no login when nobody is logged in", async () => {
        await answer(requests[0], { email: "", loginId: "" });

        expect(latest.email).toBeUndefined();
        expect(latest.loginId).toBeUndefined();
    });

    it("gives the new login when the same person logs in again", async () => {
        await answer(requests[0], { email: "a@example.org", loginId: "id1" });

        await changeLogin({ email: "a@example.org", loginId: "id2" });

        expect(latest.email).toBe("a@example.org");
        expect(latest.loginId).toBe("id2");
    });
});
