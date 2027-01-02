// Helpers for the browser tests that load the real CKEditor that Bloom ships (lib/ckeditor), which
// needs a real browser to build its editors.

const ckeditorScriptUrl = new URL(
    "../../lib/ckeditor/ckeditor.js",
    import.meta.url,
).href;

/**
 * Loads lib/ckeditor/ckeditor.js as Bloom's edit page does, with a script tag, and sets it up as
 * Bloom does. CKEditor then loads its config.js, plugins, language and skin from the folder it was
 * loaded from.
 */
export async function loadCkEditor(): Promise<void> {
    // CKEditor reads this global to find the folder its other files are in.
    (window as unknown as { CKEDITOR_BASEPATH: string }).CKEDITOR_BASEPATH =
        ckeditorScriptUrl.substring(0, ckeditorScriptUrl.lastIndexOf("/") + 1);
    await new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = ckeditorScriptUrl;
        script.onload = () => resolve();
        script.onerror = () =>
            reject(new Error(`Could not load ${ckeditorScriptUrl}`));
        document.head.appendChild(script);
    });
    // Bloom makes each editor itself, in attachToCkEditor.
    CKEDITOR.disableAutoInline = true;
    // Keeps attachToCkEditor from asking Bloom (which is not running) for the palette.
    CKEDITOR.config.colorButton_colors = "000000,FF0000";
}

/** The CKEditor instance that attachToCkEditor made for the editable, if it made one. */
export function findEditorFor(
    editable: HTMLElement,
): CKEDITOR.editor | undefined {
    return Object.values(CKEDITOR.instances).find(
        (instance) => instance.element.$ === editable,
    );
}

/** Returns the CKEditor instance that attachToCkEditor made for the editable. */
export function getEditorFor(editable: HTMLElement): CKEDITOR.editor {
    const editor = findEditorFor(editable);
    if (!editor) throw new Error("attachToCkEditor made no editor");
    return editor;
}

/** Resolves once the editor has finished loading the box (CKEditor's instanceReady). */
export function waitForInstanceReady(editor: CKEDITOR.editor): Promise<void> {
    if ((editor as { instanceReady?: boolean }).instanceReady)
        return Promise.resolve();
    return new Promise((resolve) =>
        editor.on("instanceReady", () => resolve()),
    );
}
