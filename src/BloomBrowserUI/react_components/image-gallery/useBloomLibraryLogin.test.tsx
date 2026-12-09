import * as React from "react";
import { act } from "react";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../utils/reactRender";
import WebSocketManager from "../../utils/WebSocketManager";
import { post } from "../../utils/bloomApi";
import { useBloomLibraryLogin } from "./useBloomLibraryLogin";

// post() does nothing under test, so it is replaced to see what the login button asks Bloom for.
vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../utils/bloomApi")>()),
    post: vi.fn(),
}));

// What the hook last gave the gallery.
let latest: ReturnType<typeof useBloomLibraryLogin>;
const ShowLogin: React.FunctionComponent = () => {
    latest = useBloomLibraryLogin();
    return null;
};

// Each request for the token, with a way to answer it when the test chooses.
type PendingRequest = { url: string; answer: (data: string) => void };
let requests: PendingRequest[];
let container: HTMLDivElement;

function tokenRequests() {
    return requests.filter((r) => r.url.endsWith("account/sessionToken"));
}
async function answer(request: PendingRequest, data: string) {
    await act(async () => {
        request.answer(data);
    });
}
async function changeLogin() {
    await act(async () => {
        WebSocketManager.mockSend("account", {
            clientContext: "account",
            id: "loginStateChanged",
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

describe("useBloomLibraryLogin", () => {
    it("gives the gallery the login token that Bloom reports", async () => {
        expect(tokenRequests(), "should ask Bloom for the token").toHaveLength(
            1,
        );
        expect(latest.bloomSessionToken).toBeUndefined();

        await answer(tokenRequests()[0], "r:sessionToken1");

        expect(latest.bloomSessionToken).toBe("r:sessionToken1");
    });

    it("gives the gallery no token when nobody is logged in", async () => {
        await answer(tokenRequests()[0], "");

        expect(latest.bloomSessionToken).toBeUndefined();
    });

    it("asks for the token again when the login changes, and gives the gallery the new one", async () => {
        await answer(tokenRequests()[0], "");
        expect(latest.bloomSessionToken).toBeUndefined();

        await changeLogin();

        expect(tokenRequests(), "a login change should ask again").toHaveLength(
            2,
        );
        await answer(tokenRequests()[1], "r:afterLogin");
        expect(latest.bloomSessionToken).toBe("r:afterLogin");
    });

    it("starts Bloom's login when the gallery asks for one", () => {
        expect(post).not.toHaveBeenCalled();

        latest.logIn();

        expect(post).toHaveBeenCalledWith("account/login");
    });
});
