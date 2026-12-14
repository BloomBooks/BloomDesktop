import { get } from "../../../../utils/bloomApi";
import ToolboxToolReactAdaptor from "../../toolboxToolReactAdaptor";
import {
    isBookAReader,
    reconcilePageWithBookReaderKinds,
} from "../bookReaderKinds";
import { beginInitializeLeveledReaderTool } from "../readerTools";
import { getTheOneReaderToolsModel } from "../readerToolsModel";
import { removeReaderMarkup } from "../removeReaderMarkup";
import { LeveledReaderToolControls } from "./LeveledReaderToolControls";
import { IToolboxSettings } from "../../toolbox";
import { getSavedToolboxSettingsRequestedAt } from "../../toolboxState";

// This class renders the LeveledReaderToolControls React component
// in the toolbox, and implements all the functionality/logic needed
// for detaching the tool, reattaching the tool, updating the markup,
// and restoring the tool's state
export class LeveledReaderTool extends ToolboxToolReactAdaptor {
    // renders the leveled reader React tool, for the toolbox to display in this
    // tool's accordion
    public renderPanel(): JSX.Element {
        return (
            <div>
                <LeveledReaderToolControls />
            </div>
        );
    }

    // returns the id for this tool, which is used in the
    // bootstrapping process
    public id(): string {
        return "leveledReader";
    }

    /** The icon for this tool's header in the toolbox. */
    public iconPath(): string {
        return "/bloom/images/steps-white.png";
    }

    // this function restores the level that was last saved,
    // as well as the data for that stage, so that the tool
    // doesn't restart at level 1 all the time
    public beginRestoreSettings(settings: IToolboxSettings): Promise<void> {
        return getTheOneReaderToolsModel().whileRestoringPhase(() =>
            this.restoreSettings(settings),
        );
    }

    private async restoreSettings(settings: IToolboxSettings): Promise<void> {
        // The settings are the ones getSavedToolboxSettings() holds now, so this is when they
        // were requested. Read it before the await below, while that is still true.
        const requestedAt = getSavedToolboxSettingsRequestedAt();
        // This restore supersedes any level still waiting for the settings; see
        // forgetLevelAwaitingSynphony().
        getTheOneReaderToolsModel().forgetLevelAwaitingSynphony();
        await beginInitializeLeveledReaderTool();
        if (getTheOneReaderToolsModel().hasLevelChangeNewerThan(requestedAt)) {
            // The user chose a level that these settings may not have, so the tool keeps
            // showing it rather than going back to an older one. See
            // hasLevelChangeNewerThan().
            return;
        }
        // Despite the type, settings can be undefined/null at runtime when the tool is
        // activated for a book that has no saved leveled-reader settings. Guard before
        // indexing so we fall through to the default-level path instead of throwing an
        // unhandled promise rejection that aborts tool activation
        // (Sentry BLOOM-DESKTOP-FFH).
        const leveledReaderState = settings?.["leveledReaderState"];
        if (leveledReaderState) {
            // The true passed here prevents re-saving the state we just read.
            // One non-obvious implication is that simply opening a level-4 book
            // will not switch the default level for new books to 4. That only
            // happens when you CHANGE the level in the toolbox.
            getTheOneReaderToolsModel().setLevelNumber(
                parseInt(leveledReaderState, 10),
                true,
            );
            return;
        }
        await new Promise<void>((resolve) => {
            get(
                "readers/io/defaultLevel",
                (result) => {
                    // Presumably a brand new book. We'd better save the settings we come up with in it.
                    getTheOneReaderToolsModel().setLevelNumber(
                        parseInt(result.data, 10),
                    );
                    resolve();
                },
                () => resolve(),
            );
        });
    }

    public configureElements(_boxes: JQuery) {
        // Leveled reader makes use of the setup in this.setupReaderKeyAndFocusHandlers(boxes).
        // This would be the place to call it, but it is called by decodableReaderTool.tsx' configureElements().
        // And configureElements gets called for every tool, whether or not that tool is expanded,
        // so it always get initialized by decodableReaderTool.tsx, and we don't want to call it twice.
    }

    // this function sets up the markup type and all the data for a page when
    // that page has been expanded, or when the tool has been expanded.
    public newPageReady(): void {
        const model = getTheOneReaderToolsModel();
        model.clearWholeBookCache();
        reconcilePageWithBookReaderKinds(model.levelNumber, model.stageNumber);
        model.setMarkupType(isBookAReader(true) ? 2 : 0);
        model.updateControlContents();
        // usually updateMarkup will do this, unless we are coming from showTool
        model.doMarkup();
    }

    // See removeReaderMarkup.
    public removeToolMarkup(pageOrClone: HTMLElement): void {
        removeReaderMarkup(pageOrClone);
    }

    // this function removes all markup from a page when either that page has been
    // closed or the tool has been closed.
    public detachFromPage(): void {
        super.detachFromPage();
        // Stop further typing from being marked up again.
        getTheOneReaderToolsModel().setMarkupType(0);
    }

    // this function is called whenever the user types something on the page, since
    // the thing that the user typed may need to receieve markup or have markup taken
    // away from it
    public updateMarkup() {
        // Don't let this lower-level code create ckeditor bookmarks in this case.
        // We've already created them in toolbox.ts which calls this.
        const createCkEditorBookMarks = false;
        getTheOneReaderToolsModel().doMarkup(createCkEditorBookMarks);
    }

    public showTool() {
        // change markup based on visible options
        getTheOneReaderToolsModel().setCkEditorLoaded(); // we don't call showTool until it is.
    }
}
