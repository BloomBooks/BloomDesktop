import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";
import { TalkingBookAdvancedSection } from "./talkingBookAdvancedSection";
import { RecordingMode } from "./recordingMode";

// The section asks Bloom whether the WholeTextBoxAudio feature is in the subscription. Here it
// always is, so that only the props decide what the controls show.
vi.mock("../../../react_components/featureStatus", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../react_components/featureStatus")
    >()),
    useGetFeatureStatus: () => ({
        featureName: "WholeTextBoxAudio",
        enabled: true,
        localizedTier: "Pro",
    }),
}));

const kKeyPrefix = "EditTab.Toolbox.TalkingBookTool.";
const kNeedCursorTip = kKeyPrefix + "NeedCursorInRecordableThingDisabledTip";

// In tests the localization manager is mocked, so a tooltip shows its l10n key.
describe("TalkingBookAdvancedSection disabled tooltips (BL-17221)", () => {
    let host: HTMLDivElement;

    beforeEach(() => {
        vi.useFakeTimers();
        host = document.createElement("div");
        document.body.appendChild(host);
    });

    afterEach(() => {
        act(() => unmountRoot(host));
        host.remove();
        vi.useRealTimers();
    });

    const render = (
        cursorIsInRecordableBox: boolean,
        recordingMode: RecordingMode,
    ) => {
        act(() =>
            renderRoot(
                <TalkingBookAdvancedSection
                    recordingMode={recordingMode}
                    haveACurrentTextboxModeRecording={false}
                    cursorIsInRecordableBox={cursorIsInRecordableBox}
                    handleImportRecordingClick={() => {}}
                    setRecordingMode={() => Promise.resolve()}
                    inShowPlaybackOrderMode={false}
                    setShowPlaybackOrder={() => {}}
                    insertSegmentMarker={() => {}}
                    showingImageDescriptions={false}
                    setShowingImageDescriptions={() => {}}
                />,
                host,
            ),
        );
        // The section starts collapsed; open it so that its controls are rendered.
        const triangle = host.querySelector("button");
        if (!triangle) {
            throw new Error("Found no button to open the Advanced section.");
        }
        act(() => {
            triangle.click();
        });
    };

    // Hovers the element and returns the text of the tooltip that opens.
    const tooltipOf = (element: Element): string => {
        act(() => {
            element.dispatchEvent(
                new MouseEvent("mouseover", { bubbles: true }),
            );
        });
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        const tooltip = document.body.querySelector('[role="tooltip"]');
        if (!tooltip) {
            throw new Error("Hovering the control opened no tooltip.");
        }
        return tooltip.textContent ?? "";
    };

    const find = <T extends Element>(selector: string): T => {
        const element = host.querySelector<T>(selector);
        if (!element) {
            throw new Error(`Found nothing that matches ${selector}.`);
        }
        return element;
    };

    const importRecordingButton = () =>
        find<HTMLButtonElement>("#import-recording-button");

    const sentenceRadio = () =>
        find<HTMLInputElement>(`input[value="${RecordingMode.Sentence}"]`);

    it("Import Recording says to put the cursor in a box when no box has something to record", () => {
        render(false, RecordingMode.TextBox);
        expect(importRecordingButton().disabled).toBe(true);
        expect(tooltipOf(importRecordingButton())).toBe(kNeedCursorTip);
    });

    it("Import Recording still blames the recording mode when the box is recordable but in sentence mode", () => {
        render(true, RecordingMode.Sentence);
        expect(importRecordingButton().disabled).toBe(true);
        expect(tooltipOf(importRecordingButton())).toBe(
            kKeyPrefix + "ImportRecordingDisabledTip",
        );
    });

    it("the Recording Mode radios are disabled and say to put the cursor in a box when the cursor is in an empty box", () => {
        render(false, RecordingMode.Sentence);
        expect(sentenceRadio().disabled).toBe(true);
        expect(tooltipOf(sentenceRadio())).toBe(kNeedCursorTip);
    });
});
