import * as React from "react";
import { ToolboxRoot } from "../../bookEdit/toolbox/ToolboxRoot";
import { registerAllToolboxTools } from "../../bookEdit/toolbox/registerAllToolboxTools";
import {
    offerTool,
    setExpandedTool,
    withdrawTool,
} from "../../bookEdit/toolbox/toolboxState";
import { kMotionToolId, kSettingsToolId } from "../../bookEdit/toolbox/toolIds";
import { useMountEffect } from "../../utils/useMountEffect";
// The toolbox document links toolbox.css in its <head> (toolbox.pug), and its rules decide how
// the tools' panels look and which of their parts take clicks (such as "*.disabled").
import "../../bookEdit/toolbox/toolbox.less";

// A stand-alone host for ToolboxRoot, so that Playwright can drive the real toolbox UI
// (see component-tests/toolbox-root-react.uitest.ts).
//
// ToolboxRoot does not decide which tools to offer; in the real toolbox that is
// toolbox.ts's job (it asks the server which tools the book has enabled, records each in
// the toolbox state store, and finally expands the tool the book was last using). This
// harness stands in for exactly that, driving the real store, so everything
// under test -- the tools, their order, their headers, which one is expanded, and each tool's
// own panel -- is production code driven the production way.

// The part of the toolbox state store that the Playwright tests need to drive.
interface IToolboxStoreForTests {
    offerTool(toolId: string): void;
    withdrawTool(toolId: string): void;
    setExpandedTool(toolId: string): void;
}

declare global {
    interface Window {
        // Test-only hook. toolbox.ts drives the store by importing toolboxState.ts, but
        // our Playwright tests run inside the page, where they can't import a module, so
        // this harness hands them the mutators they need.
        toolboxStoreForTests?: IToolboxStoreForTests;
    }
}

// ToolboxRoot only renders a tool that is in the master tool list, and tools put
// themselves there by being registered. In the running app that happens when
// toolboxBootstrap.ts calls registerAllToolboxTools. We deliberately do NOT import
// toolboxBootstrap here: besides registering tools it also renders its own toolbox root on
// $(document).ready and assigns window.toolboxBundle, which would both duplicate the root this
// harness renders and overwrite the toolboxBundle stub some tests install. So we call the shared
// registration function, which is side-effect-free to import and safe to call twice.
registerAllToolboxTools();

// The tools the toolbox starts with, i.e. what toolbox.ts would add after asking the
// server which tools this book has enabled. Canvas is deliberately left out so that a test
// can add it later, the way ticking its checkbox in the "More..." tool does.
// Impairment Visualizer earns its place by being the one tool id whose label and l10n key
// take no "Tool" suffix, and Settings ("More...") is the tool that always sorts last.
// (toolIds.ts has no constant for the impairment visualizer, since no production code
// needs to name it.)
const initiallyOfferedToolIds = [
    "impairmentVisualizer",
    kMotionToolId,
    kSettingsToolId,
];

// The tool this "book" was last using, which toolbox.ts expands once the tools
// exist. Deliberately not the first tool, so that a test can tell that it was restored
// rather than just defaulted to.
const restoredExpandedToolId = kMotionToolId;

export const ToolboxRootTestHarness: React.FunctionComponent = () => {
    // Publishing the test hook and populating the toolbox are side effects that have
    // nothing to do with rendering, and they only need to happen once, so a mount effect is
    // the right home for them.
    useMountEffect(() => {
        window.toolboxStoreForTests = {
            offerTool,
            withdrawTool,
            setExpandedTool,
        };

        // Stand in for ToolBox.initialize(). Like the real thing, just tell the store;
        // the store exists from the moment its module loads, so there is nothing to wait
        // for.
        initiallyOfferedToolIds.forEach((toolId) => offerTool(toolId));
        setExpandedTool(restoredExpandedToolId);

        return () => {
            window.toolboxStoreForTests = undefined;
        };
    });

    return <ToolboxRoot />;
};
