import * as React from "react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";
import { TeamCollectionStatus } from "../../../teamCollection/TeamCollectionStatus";

// Shows which string the button asks for, without looking up a translation.
vi.mock("../../TopBarButton", () => ({
    TopBarButton: (props: { labelL10nKey: string; labelEnglish: string }) => (
        <button data-l10n-key={props.labelL10nKey}>{props.labelEnglish}</button>
    ),
}));

import { TeamCollectionButton } from "./TeamCollectionButton";

describe("TeamCollectionButton", () => {
    let container: HTMLDivElement;

    const render = (status: TeamCollectionStatus) => {
        container = document.createElement("div");
        document.body.appendChild(container);
        act(() =>
            renderRoot(<TeamCollectionButton status={status} />, container),
        );
        return container.querySelector("button");
    };

    afterEach(() => {
        unmountRoot(container);
        container.remove();
    });

    it.each<[TeamCollectionStatus, string]>([
        ["Nominal", "TeamCollection.TeamCollection"],
        ["NewStuff", "TeamCollection.UpdatesAvailable"],
        ["Disconnected", "TeamCollection.Disconnected"],
        ["Error", "TeamCollection.ProblemsEncountered"],
        ["ClobberPending", "TeamCollection.ProblemsEncountered"],
    ])("has a translatable label when the status is %s", (status, l10nKey) => {
        expect(render(status)?.getAttribute("data-l10n-key")).toBe(l10nKey);
    });

    it("shows no button when the collection is not a Team Collection", () => {
        expect(render("None")).toBeNull();
    });
});
