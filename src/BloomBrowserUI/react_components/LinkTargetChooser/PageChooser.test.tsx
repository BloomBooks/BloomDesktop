import { act } from "react";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    get: (url: string, whenDone: (response: unknown) => void) => {
        if (url.startsWith("pageList/pages"))
            whenDone({
                data: {
                    pages: [
                        { key: "cover", caption: "Cover", isXMatter: true },
                        { key: "story", caption: "1" },
                        {
                            key: "media",
                            caption: "Game Media",
                            isHiddenInPlayer: true,
                        },
                        { key: "credits", caption: "Credits", isXMatter: true },
                    ],
                },
            });
    },
}));

vi.mock("./usePageStyles", () => ({ usePageStyles: () => "" }));

import { renderRoot, unmountRoot } from "../../utils/reactRender";
import { PageChooser } from "./PageChooser";

let container: HTMLElement;
afterEach(() => {
    unmountRoot(container);
    container.remove();
});

test("no link can lead to a page that readers never see, such as Game Media", () => {
    container = document.body.appendChild(document.createElement("div"));
    const onPagesLoaded = vi.fn();
    act(() =>
        renderRoot(
            <PageChooser
                bookId="b"
                onSelectPage={() => {}}
                onPagesLoaded={onPagesLoaded}
            />,
            container,
        ),
    );
    const pages = onPagesLoaded.mock.lastCall![0] as {
        disabled?: boolean;
    }[];
    expect(pages.map((page) => !!page.disabled)).toEqual([
        false,
        false,
        true,
        true,
    ]);
});
