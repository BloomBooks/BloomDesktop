import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as bloomApi from "../../utils/bloomApi";
import { doImageCommand } from "./bloomImages";
import * as workspaceFrames from "./workspaceFrames";

// The languages that the image gallery is opened with when the user asks to change a picture
// (BL-17502).
describe("languages given to the image gallery", () => {
    const showImageGalleryDialog = vi.fn();

    beforeEach(() => {
        showImageGalleryDialog.mockClear();
        vi.spyOn(workspaceFrames, "getWorkspaceBundleExports").mockReturnValue({
            showImageGalleryDialog,
        } as unknown as ReturnType<
            typeof workspaceFrames.getWorkspaceBundleExports
        >);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // Asks to change a picture with these user settings, and returns the languages that the
    // gallery is opened with.
    async function languagesWithSettings(settings: {
        ImageSearchLanguage: string;
        UserInterfaceLanguage: string;
    }) {
        vi.spyOn(bloomApi, "getAsync").mockImplementation(async (url) => {
            const name = url.split("settingName=")[1];
            return {
                data: { settingValue: settings[name] },
            } as Awaited<ReturnType<typeof bloomApi.getAsync>>;
        });
        const img = document.createElement("img");
        doImageCommand(img, "change");
        await vi.waitFor(() =>
            expect(showImageGalleryDialog).toHaveBeenCalledTimes(1),
        );
        const [shownImg, searchLang, uiLang] =
            showImageGalleryDialog.mock.calls[0];
        expect(shownImg).toBe(img);
        return { searchLang, uiLang };
    }

    it("keeps the UI language apart from the language chosen in the gallery's menu", async () => {
        expect(
            await languagesWithSettings({
                ImageSearchLanguage: "en",
                UserInterfaceLanguage: "fr",
            }),
        ).toEqual({ searchLang: "en", uiLang: "fr" });
    });

    it("uses the UI language, without its region, for both when none was chosen", async () => {
        expect(
            await languagesWithSettings({
                ImageSearchLanguage: "",
                UserInterfaceLanguage: "zh-CN",
            }),
        ).toEqual({ searchLang: "zh", uiLang: "zh" });
    });
});
