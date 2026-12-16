import { act, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAsync } from "../../utils/bloomApi";
import { renderRoot, unmountRoot } from "../../utils/reactRender";
import { showImageGalleryDialog } from "./ImageGalleryDialog";

const { ImageGallery } = vi.hoisted(() => ({
    ImageGallery: vi.fn((_props: object) => null),
}));
vi.mock("bloom-image-gallery", () => ({ ImageGallery }));
vi.mock("../../bookEdit/workspaceRoot", () => ({
    ShowEditViewDialog: (dialog: ReactElement) => renderRoot(dialog, container),
}));
vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getAsync: vi.fn(),
}));
vi.mock("../useLoginState", () => ({ useLoginState: () => ({}) }));

let container: HTMLElement;

describe("ImageGalleryDialog", () => {
    beforeEach(() => {
        container = document.createElement("div");
        document.body.appendChild(container);
    });

    afterEach(() => {
        act(() => unmountRoot(container));
        container.remove();
    });

    it("opens the gallery with the user's UI language, last menu language and last source", async () => {
        const settings: Record<string, string> = {
            UserInterfaceLanguage: "zh-CN",
            ImageSearchLanguage: "en",
            ImageGallerySource: "pixabay",
        };
        vi.mocked(getAsync).mockImplementation(async (url) => {
            const settingName = url.split("settingName=")[1];
            return {
                data: settingName
                    ? { settingValue: settings[settingName] }
                    : { version: 1 },
            } as Awaited<ReturnType<typeof getAsync>>;
        });

        // Awaiting act lets the settings load.
        await act(async () =>
            showImageGalleryDialog(document.createElement("img")),
        );

        await vi.waitFor(() => expect(ImageGallery).toHaveBeenCalled());
        // The gallery reads some of these only when it opens, so its first render must have them.
        expect(ImageGallery.mock.calls[0][0]).toMatchObject({
            uiLang: "zh-CN",
            initialMenuLang: "en",
            initialProviderId: "pixabay",
        });
    });
});
