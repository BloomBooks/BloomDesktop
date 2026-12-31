import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    IOnlineService,
    IServiceKeyCheck,
} from "../../react_components/onlineServices/ServiceKeyForm";
import { renderRoot, unmountRoot } from "../../utils/reactRender";
import { useOnlineServicesGroup } from "./OnlineServicesGroup";

const { mockGet, mockPostJson, mockPostString } = vi.hoisted(() => ({
    mockGet: vi.fn(),
    mockPostJson: vi.fn(),
    mockPostString: vi.fn(),
}));

vi.mock("../../utils/bloomApi", () => ({
    get: mockGet,
    postJson: mockPostJson,
    postString: mockPostString,
}));

vi.mock("../../react_components/l10nHooks", () => ({
    useL10n: (
        english: string,
        l10nKey: string,
        _comment?: string,
        param0?: string,
    ) => {
        // As in the XLF, which has the English of what differs between the services.
        const ofService = {
            Purpose: "What it is for",
            CreditLeft: "{0} credits left",
            Step1: "Sign in to [the site].",
            Step2: "Make a [key] there.",
        }[l10nKey.split(".").pop()!];
        return (english || ofService!).replace("{0}", param0 ?? "{0}");
    },
}));

const makeService = (id: string, isConnected: boolean): IOnlineService => ({
    id,
    name: `The ${id}`,
    logo: "data:,",
    stepUrls: [`https://${id}.example/app`, `https://${id}.example/keys`],
    isConnected,
});

const good: IServiceKeyCheck = { problem: null, amountLeft: "12" };

describe("Online services", () => {
    let container: HTMLDivElement;
    const noteKeyChange = vi.fn();

    beforeEach(() => {
        container = document.createElement("div");
        document.body.appendChild(container);
        // jsdom has no layout, so it lacks this.
        Element.prototype.scrollIntoView = vi.fn();
        noteKeyChange.mockReset();
        mockGet.mockReset();
        mockPostJson.mockReset();
        mockPostString.mockReset();
        mockPostString.mockResolvedValue({});
    });
    afterEach(() => {
        act(() => unmountRoot(container));
        container.remove();
    });

    // Shows the group with these services. `stored` is what a service says about the key that Bloom has, and
    // `serviceToConnect` the id of the one that the person came to connect.
    const show = (
        services: IOnlineService[],
        stored: IServiceKeyCheck = good,
        serviceToConnect?: string,
    ) => {
        mockGet.mockImplementation(
            (url: string, callback: (r: { data: unknown }) => void) =>
                callback({
                    data: url === "serviceKeys/services" ? services : stored,
                }),
        );
        const Page: React.FunctionComponent = () => {
            // Config-R's own group works only inside its pane.
            const group = useOnlineServicesGroup({
                serviceToConnect,
                noteKeyChange,
            });
            return <>{group.props.children}</>;
        };
        act(() => renderRoot(<Page />, container));
    };
    const row = (id: string) =>
        container.querySelector<HTMLElement>(
            `[data-testid="online-service-${id}"]`,
        )!;
    const button = (id: string, label: string) =>
        Array.from(row(id).querySelectorAll("button")).find(
            (b) => b.textContent === label,
        );
    const click = (id: string, label: string) =>
        act(async () => button(id, label)!.click());
    const box = (id: string) => row(id).querySelector("input");
    const type = (id: string, text: string) =>
        act(() => {
            // React only notices a change that goes through the browser's own setter.
            Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                "value",
            )!.set!.call(box(id), text);
            box(id)!.dispatchEvent(new Event("input", { bubbles: true }));
        });

    it("asks only the connected services what is left, and offers to connect the others", () => {
        show([makeService("one", true), makeService("two", false)]);

        expect(mockGet.mock.calls.map((call) => call[0])).toEqual([
            "serviceKeys/services",
            "serviceKeys/check?service=one",
        ]);
        expect(row("one").textContent).toContain("Connected");
        expect(row("one").textContent).toContain("12 credits left");
        expect(button("one", "Connect…")).toBeUndefined();
        expect(row("two").textContent).not.toContain("Connected");
        expect(button("two", "Remove")).toBeUndefined();
        expect(button("two", "Connect…")).toBeDefined();
    });

    it("shows what the service said about a new key, also when the answer about the old one comes later", async () => {
        let answerAboutOldKey: (r: { data: unknown }) => void = () => {};
        mockGet.mockImplementation((url, callback) => {
            if (url === "serviceKeys/services")
                callback({ data: [makeService("one", true)] });
            else answerAboutOldKey = callback;
        });
        const Page: React.FunctionComponent = () => (
            <>
                {
                    useOnlineServicesGroup({
                        serviceToConnect: "one",
                        noteKeyChange,
                    }).props.children
                }
            </>
        );
        act(() => renderRoot(<Page />, container));
        type("one", "new-key");
        mockPostJson.mockResolvedValue({ data: good });
        await click("one", "Connect");
        act(() =>
            answerAboutOldKey({
                data: { problem: "wrongKey", amountLeft: null },
            }),
        );
        expect(row("one").textContent).toContain("12 credits left");
        expect(row("one").textContent).not.toContain("does not accept");
    });

    it("connects with a good key, and then no longer has it on the page", async () => {
        show([makeService("one", false), makeService("two", false)]);
        await click("one", "Connect…");
        expect(box("two")).toBeNull();
        expect(box("one")!.type).toBe("password");
        expect(button("one", "Connect")!.disabled).toBe(true);

        type("one", "my-key");
        mockPostJson.mockResolvedValue({ data: good });
        await click("one", "Connect");

        expect(mockPostJson.mock.calls).toEqual([
            ["serviceKeys/connect", { service: "one", key: "my-key" }],
        ]);
        expect(box("one")).toBeNull();
        expect(row("one").textContent).toContain("Connected");
        expect(row("one").textContent).toContain("12 credits left");
        expect(row("two").textContent).not.toContain("Connected");
        expect(noteKeyChange.mock.calls).toEqual([["one", good]]);
    });

    it.each([false, true])(
        "opens the form of the service that the person came to connect, when it has a key already: %s",
        async (isConnected) => {
            show(
                [makeService("one", false), makeService("two", isConnected)],
                good,
                "two",
            );
            expect(box("one")).toBeNull();
            expect(document.activeElement).toBe(box("two"));
            expect(box("two")!.scrollIntoView).toHaveBeenCalled();

            type("two", "bad-key");
            mockPostJson.mockResolvedValue({
                data: { problem: "wrongKey", amountLeft: null },
            });
            await click("two", "Connect");
            // The old key is still there.
            expect(!!button("two", "Remove")).toBe(isConnected);
            expect(noteKeyChange).not.toHaveBeenCalled();

            type("two", "good-key");
            mockPostJson.mockResolvedValue({
                data: { problem: null, amountLeft: "34" },
            });
            await click("two", "Connect");
            expect(box("two")).toBeNull();
            expect(row("two").textContent).toContain("34 credits left");
        },
    );

    it.each([
        ["wrongKey", "The one does not accept this key"],
        ["unreachable", "Bloom could not reach The one"],
    ])("keeps the box when the answer is %s", async (problem, message) => {
        show([makeService("one", false)]);
        await click("one", "Connect…");
        type("one", "my-key");
        mockPostJson.mockResolvedValue({ data: { problem, amountLeft: null } });
        await click("one", "Connect");

        expect(row("one").textContent).toContain(message);
        expect(box("one")!.value).toBe("my-key");
        expect(row("one").textContent).not.toContain("Connected");

        type("one", "my-key2");
        expect(row("one").textContent).not.toContain(message);
    });

    it("lets the person press Enter, without anything around the box taking it", async () => {
        show([makeService("one", false)]);
        await click("one", "Connect…");
        mockPostJson.mockResolvedValue({ data: good });
        const pressEnter = async () => {
            const event = new KeyboardEvent("keydown", {
                key: "Enter",
                bubbles: true,
                cancelable: true,
            });
            await act(async () => {
                box("one")!.dispatchEvent(event);
            });
            expect(event.defaultPrevented).toBe(true);
        };
        await pressEnter();
        expect(mockPostJson).not.toHaveBeenCalled();
        type("one", "my-key");
        await pressEnter();
        expect(mockPostJson).toHaveBeenCalledOnce();
    });

    it("forgets what was typed when the person cancels", async () => {
        show([makeService("one", false)]);
        await click("one", "Connect…");
        type("one", "my-key");
        await click("one", "Cancel");
        expect(box("one")).toBeNull();
        await click("one", "Connect…");
        expect(box("one")!.value).toBe("");
        expect(mockPostJson).not.toHaveBeenCalled();
    });

    it("removes a key, and stays connected if Bloom could not", async () => {
        show([makeService("one", true)]);
        // What postString gives after Bloom has told the person about a failure.
        mockPostString.mockResolvedValue(undefined);
        await click("one", "Remove");
        expect(row("one").textContent).toContain("Connected");
        expect(noteKeyChange).not.toHaveBeenCalled();

        mockPostString.mockResolvedValue({});
        await click("one", "Remove");
        expect(mockPostString).toHaveBeenLastCalledWith(
            "serviceKeys/disconnect",
            "one",
        );
        expect(button("one", "Connect…")).toBeDefined();
        expect(noteKeyChange.mock.calls).toEqual([["one", undefined]]);
    });

    it("says so when the service refuses the key that Bloom has", () => {
        show([makeService("one", true)], {
            problem: "wrongKey",
            amountLeft: null,
        });
        expect(row("one").textContent).toContain(
            "The one does not accept your key anymore",
        );
        expect(row("one").textContent).not.toContain("Connected");
        expect(button("one", "Remove")).toBeDefined();
    });

    it("opens the pages of the steps in the person's browser", async () => {
        show([makeService("one", false)]);
        await click("one", "Connect…");
        const links = Array.from(row("one").querySelectorAll("a"));
        expect(links.map((a) => a.textContent)).toEqual(["the site", "key"]);
        act(() => links[1].click());
        expect(mockPostString.mock.calls).toEqual([
            ["link", "https://one.example/keys"],
        ]);
        // So that the person can paste the key when they come back.
        expect(document.activeElement).toBe(box("one"));
    });
});
