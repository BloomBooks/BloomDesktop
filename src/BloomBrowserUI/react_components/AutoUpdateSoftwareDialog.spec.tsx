// The "Software Updates" dialog that Bloom shows once after it is installed
// (WorkspaceView.ShowAutoUpdateDialogIfNeeded), which suggests how Bloom should treat a new
// version. Bloom's own part of manual Test Case ID 22, "Automatic Update Shortcut Default": the
// suggestion defaults to downloading and installing automatically, because the dialog picks the
// choice that the AutoUpdate user setting holds, and that setting is on until someone turns it
// off. The e2e test update-default-is-automatic.spec.ts checks that a Bloom with no saved setting
// has it on and downloads an update without asking. Bloom does not show this dialog under --e2e,
// so the dialog itself is tested here.
import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../utils/reactRender";

// vi.mock factories are hoisted above the module body, so anything they use must be hoisted too.
const { mockGet, mockPost, mockPostData, savedSetting } = vi.hoisted(() => ({
    mockGet: vi.fn(),
    mockPost: vi.fn(),
    mockPostData: vi.fn(),
    // What the mocked server answers for app/userSetting?settingName=AutoUpdate.
    savedSetting: { autoUpdate: true },
}));

vi.mock("../utils/bloomApi", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../utils/bloomApi")>();
    return {
        ...actual,
        get: mockGet,
        post: mockPost,
        postData: mockPostData,
    };
});

// The real BloomDialog renders through a MUI Dialog, which portals its content out of our
// container. These stand-ins keep the dialog's content where the test can find it.
vi.mock("./BloomDialog/BloomDialog", () => ({
    BloomDialog: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
    DialogTitle: (props: { title: string }) => <h1>{props.title}</h1>,
    DialogMiddle: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
    DialogBottomButtons: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
}));

import { AutoUpdateSoftwareDialog } from "./AutoUpdateSoftwareDialog";

describe("AutoUpdateSoftwareDialog [Test Case ID 22]", () => {
    let container: HTMLDivElement;

    const render = async () => {
        await act(async () => {
            renderRoot(<AutoUpdateSoftwareDialog />, container);
        });
    };

    // The value of the radio button that is chosen, or undefined when none is.
    const chosenChoice = () =>
        (
            container.querySelector(
                'input[type="radio"]:checked',
            ) as HTMLInputElement | null
        )?.value;

    const choose = (value: string) => {
        const radio = container.querySelector(
            `input[type="radio"][value="${value}"]`,
        ) as HTMLInputElement | null;
        if (!radio)
            throw new Error(
                `Test cannot proceed: the dialog has no "${value}" choice`,
            );
        act(() => {
            radio.click();
        });
    };

    const clickOk = () => {
        const ok = container.querySelector(
            '[data-testid="dialog-ok"]',
        ) as HTMLElement | null;
        if (!ok)
            throw new Error("Test cannot proceed: the dialog has no OK button");
        act(() => {
            ok.click();
        });
    };

    beforeEach(() => {
        container = document.createElement("div");
        document.body.appendChild(container);
        savedSetting.autoUpdate = true;
        mockGet.mockReset();
        mockGet.mockImplementation(
            (url: string, callback: (result: unknown) => void) => {
                if (url !== "app/userSetting?settingName=AutoUpdate")
                    throw new Error(`unexpected get of ${url}`);
                callback({ data: { settingValue: savedSetting.autoUpdate } });
            },
        );
        mockPost.mockReset();
        mockPostData.mockReset();
    });

    afterEach(() => {
        unmountRoot(container);
        container.remove();
    });

    it("suggests downloading automatically when automatic updates are on, as they are by default", async () => {
        await render();

        expect(mockGet).toHaveBeenCalledWith(
            "app/userSetting?settingName=AutoUpdate",
            expect.any(Function),
        );
        expect(chosenChoice()).toBe("automatic");
    });

    it("suggests only letting the person know when automatic updates were turned off", async () => {
        savedSetting.autoUpdate = false;

        await render();

        expect(chosenChoice()).toBe("inform");
    });

    it("saves the suggested choice, and that it was shown, when the person clicks OK", async () => {
        await render();

        clickOk();

        expect(mockPostData).toHaveBeenCalledWith("app/userSetting", {
            settingName: "AutoUpdateDialogShown",
            settingValue: 1,
        });
        expect(mockPostData).toHaveBeenCalledWith("app/userSetting", {
            settingName: "AutoUpdate",
            settingValue: true,
        });
        expect(mockPost).toHaveBeenCalledWith("common/closeReactDialog");
    });

    it("saves automatic updates as off when the person chooses to be told instead", async () => {
        await render();

        choose("inform");
        clickOk();

        expect(mockPostData).toHaveBeenCalledWith("app/userSetting", {
            settingName: "AutoUpdate",
            settingValue: false,
        });
    });
});
