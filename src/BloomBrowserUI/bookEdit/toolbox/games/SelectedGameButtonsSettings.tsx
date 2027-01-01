import * as React from "react";
import { useState } from "react";
import {
    kNextButtonAnimationAttribute,
    kWaysToGetAttention,
} from "bloom-player";
import { useMountEffect } from "../../../utils/useMountEffect";
import { ToolSettingsGroup } from "../ToolSettings";
import { WayToGetAttentionSetting } from "./WayToGetAttentionSetting";

// The Next of the row of game buttons that the author has selected on the page (GameButtonsObject.ts), if it has one.
function findSelectedNextButton(page: HTMLElement): HTMLElement | null {
    return page.ownerDocument.querySelector<HTMLElement>(
        ".game-buttons-object.game-buttons-selected .game-next-button",
    );
}

/**
 * What can be set for the selected buttons of a game page: how Next gets the reader's attention. Nothing while no Next is
 * selected.
 */
export const SelectedGameButtonsSettings: React.FunctionComponent<{
    page: HTMLElement;
}> = (props) => {
    const [, setChanges] = useState(0);
    // The frame of the page keeps what is selected there, and marks it with a class.
    useMountEffect(() => {
        const observer = new MutationObserver(() =>
            setChanges((old) => old + 1),
        );
        observer.observe(props.page.ownerDocument.body, {
            attributes: true,
            attributeFilter: ["class"],
            childList: true,
            subtree: true,
        });
        return () => observer.disconnect();
    });
    const next = findSelectedNextButton(props.page);
    if (!next) return null;
    return (
        <ToolSettingsGroup
            testId="selected-game-buttons"
            heading="Selected Button"
            headingL10nKey="EditTab.Toolbox.DragActivity.SelectedButton"
        >
            <WayToGetAttentionSetting
                testId="game-setting-buttonsAttention"
                label="Animate until touched"
                l10nKey="EditTab.Toolbox.DragActivity.GetAttention"
                value={props.page.getAttribute(kNextButtonAnimationAttribute)}
                // A hand would cover the button.
                isOffered={(way) => !!way.isMovement}
                onChange={(value) => {
                    if (value) {
                        props.page.setAttribute(
                            kNextButtonAnimationAttribute,
                            value,
                        );
                    } else {
                        props.page.removeAttribute(
                            kNextButtonAnimationAttribute,
                        );
                    }
                    setChanges((old) => old + 1);
                    // The author sees one round of it.
                    kWaysToGetAttention
                        .find((way) => way.value === value)
                        ?.preview(next);
                }}
            />
        </ToolSettingsGroup>
    );
};
