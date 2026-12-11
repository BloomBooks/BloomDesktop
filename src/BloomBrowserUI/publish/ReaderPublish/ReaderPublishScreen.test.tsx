import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

// What the server answers about the current book. Each test sets these before rendering.
let canRotate = true;
let defaultLandscape = false;

vi.mock("../../utils/bloomApi", () => ({
    useApiBoolean: (url: string) => {
        switch (url) {
            case "publish/bloompub/canRotate":
                return [canRotate, () => {}];
            case "publish/bloompub/defaultLandscape":
                return [defaultLandscape, () => {}];
            default:
                throw new Error(`The test does not expect a request to ${url}`);
        }
    },
    postData: () => {},
    post: () => {},
    postThatMightNavigate: () => {},
}));

vi.mock("../../utils/WebSocketManager", () => ({
    useSubscribeToWebSocketForStringMessage: () => {},
    useSubscribeToWebSocketForEvent: () => {},
}));

vi.mock("../../react_components/l10nHooks", () => ({
    useL10n: (english: string) => english,
}));

// The rest of the screen talks to the server for its own reasons, which these tests are not
// about; each part renders its children, or nothing. These are function declarations because
// vitest hoists the vi.mock calls above them, and only a declaration is defined by then.
function Children(props: { children?: React.ReactNode }) {
    return <>{props.children}</>;
}
function Nothing() {
    return null;
}
vi.mock("../commonPublish/PublishScreenBaseComponents", () => ({
    PreviewPanel: Children,
    HelpGroup: Children,
    SettingsPanel: Children,
    CommandsGroup: Children,
    PublishPanel: Children,
}));
vi.mock("../commonPublish/PublishScreenTemplate", () => ({
    default: Children,
}));
vi.mock("./MethodChooser", () => ({ MethodChooser: Nothing }));
vi.mock("../commonPublish/PublishFeaturesGroup", () => ({
    PublishFeaturesGroup: Nothing,
}));
vi.mock("../commonPublish/PublishLanguagesGroup", () => ({
    PublishLanguagesGroup: Nothing,
}));
vi.mock("../commonPublish/PublishProgressDialog", () => ({
    PublishProgressDialog: Nothing,
}));
vi.mock("./BulkBloomPub/BulkBloomPubDialog", () => ({
    BulkBloomPubDialog: Nothing,
    showBulkBloomPubDialog: () => {},
}));
vi.mock("../../react_components/Progress/ProgressDialog", () => ({
    EmbeddedProgressDialog: Nothing,
}));
vi.mock("../../react_components/requiresSubscription", () => ({
    RequiresSubscriptionAdjacentIconWrapper: Children,
    RequiresSubscriptionDialog: Nothing,
}));
vi.mock("../../react_components/helpLink", () => ({ default: Nothing }));
vi.mock("../../react_components/link", () => ({
    Link: Nothing,
    LinkWithDisabledStyles: Nothing,
}));

import { ReaderPublishScreen } from "./ReaderPublishScreen";

const previewButton = '[data-testid="Common.Preview"]';
const landscapeButton = ".orientation-button.landscape";
const portraitButton = ".orientation-button.portrait";

let container: HTMLDivElement;
let root: Root;

function render() {
    act(() => {
        root.render(<ReaderPublishScreen />);
    });
}

function click(selector: string) {
    const element = container.querySelector(selector);
    if (!element) throw new Error(`Nothing on the screen matches ${selector}`);
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
}

function isLandscape(): boolean {
    const frame = container.querySelector(".deviceFrame.fullSize");
    if (!frame) throw new Error("The preview's device frame did not render.");
    return frame.classList.contains("landscape");
}

beforeEach(() => {
    canRotate = true;
    defaultLandscape = false;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("ReaderPublishScreen preview orientation", () => {
    it("keeps the orientation that the user chose when the screen renders again", () => {
        render();
        expect(isLandscape()).toBe(false);

        click(landscapeButton);
        expect(isLandscape()).toBe(true);

        render();
        expect(isLandscape()).toBe(true);
    });

    it("keeps the orientation that the user chose before clicking Preview", () => {
        render();
        click(landscapeButton);
        expect(isLandscape()).toBe(true);

        click(previewButton);
        expect(isLandscape()).toBe(true);
    });

    it("keeps an upright choice on a landscape book after clicking Preview", () => {
        defaultLandscape = true;
        render();
        expect(isLandscape()).toBe(true);

        click(portraitButton);
        click(previewButton);
        expect(isLandscape()).toBe(false);
    });

    it("shows the book's own orientation once the book can no longer rotate", () => {
        render();
        click(landscapeButton);
        expect(isLandscape()).toBe(true);

        // The user turned off the Motion Book feature, then clicked Preview.
        canRotate = false;
        click(previewButton);
        expect(container.querySelector(".orientation-button")).toBeNull();
        expect(isLandscape()).toBe(false);
    });
});
