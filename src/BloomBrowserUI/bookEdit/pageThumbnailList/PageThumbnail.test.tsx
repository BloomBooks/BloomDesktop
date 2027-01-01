import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    pageContent: { content: "<div></div>" } as {
        content: string;
        caption?: string;
    },
}));
vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../utils/bloomApi")>()),
    get: (
        _url: string,
        onSuccess: (response: { data: typeof mocks.pageContent }) => void,
    ) => onSuccess({ data: mocks.pageContent }),
}));

import { PageThumbnail } from "./PageThumbnail";

// The caption below a page in the page list.

let root: Root;
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
});

function show(caption: string) {
    document.body.innerHTML = `<div id="list"></div>`;
    root = createRoot(document.getElementById("list")!);
    let reload = () => {};
    act(() =>
        root.render(
            <PageThumbnail
                page={{ key: "page1", caption, content: "" }}
                left={true}
                pageLayout="A5Portrait"
                configureReloadCallback={(_id, callback) => (reload = callback)}
            />,
        ),
    );
    return { reload: () => act(() => reload()) };
}
const captionShown = () =>
    document.querySelector(".thumbnailCaption")!.textContent;

test("a new name of a Game Media page shows when its thumbnail is drawn again", () => {
    mocks.pageContent = { content: "<div></div>", caption: "Animals" };
    const { reload } = show("Animals");
    expect(captionShown()).toBe("Animals");

    mocks.pageContent = { content: "<div></div>", caption: "Fruits" };
    reload();
    expect(captionShown()).toBe("Fruits");
});

test("a page whose content comes without a caption keeps that of the list", () => {
    mocks.pageContent = { content: "<div></div>" };
    const { reload } = show("7");
    reload();
    expect(captionShown()).toBe("7");
});
