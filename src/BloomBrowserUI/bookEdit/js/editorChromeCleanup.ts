import { getMd5 } from "../toolbox/talkingBook/md5Util";

// Strip, from a CLONE of the .bloom-page element, the chrome that only exists because the page is
// being edited -- so that what we hand C# is the page, not the editor.
//
// This is the one place the editor's chrome is removed before saving; C#
// (HtmlDom.ProcessPageAfterEditing) relies on it. Doing it here also keeps chrome out of what the
// page snapshot compares and sends (see pageSnapshot.ts), where it would make untouched pages look
// edited and cause a save on the way out.
//
// CKEditor's toolbars and qTip's bubbles are appended to the body, outside the page, so they never
// reach the clone. What is inside it: bloom-ui elements, resize handles, cke_ classes, the image
// tooltip on each bloom-canvas, and qTip's
// bookkeeping attributes, which churn between runs (the number in "qtip-0" depends on the order
// bubbles happen to be created). Books saved in the past may still contain those attributes.
//
// Nothing here may touch the live page; the caller passes a detached deep copy of it.
export function removeEditorChromeFromClone(clonedPage: HTMLElement) {
    for (const element of Array.from(
        clonedPage.querySelectorAll(".bloom-ui, .ui-resizable-handle"),
    )) {
        element.remove();
    }

    // Only qtip-* values, so that an aria-describedby someone put there on purpose survives.
    for (const element of Array.from(
        clonedPage.querySelectorAll(
            "[aria-describedby], [data-hasqtip], [ariasecondary-describedby]",
        ),
    )) {
        if (element.getAttribute("aria-describedby")?.startsWith("qtip-"))
            element.removeAttribute("aria-describedby");
        if (
            element
                .getAttribute("ariasecondary-describedby")
                ?.startsWith("qtip-")
        )
            element.removeAttribute("ariasecondary-describedby");
        element.removeAttribute("data-hasqtip");
    }

    stabilizeComicalSvgIds(clonedPage);

    // The image-information tooltip: the Edit tab sets a bloom-canvas's title while its picture is
    // active and empties it otherwise (UpdateImageTooltipVisibility in bloomImages.ts), so a save
    // would record whatever state the tooltip was in (BL-17398). Its text stays in data-title.
    for (const bloomCanvas of Array.from(
        clonedPage.querySelectorAll(".bloom-canvas[title]"),
    )) {
        bloomCanvas.removeAttribute("title");
    }

    // The classes CKEditor adds to each editable it attaches to (cke_editable, cke_focus, ...).
    for (const element of Array.from(
        clonedPage.querySelectorAll("[class*='cke_']"),
    )) {
        const kept = Array.from(element.classList).filter(
            (c) => !c.startsWith("cke_"),
        );
        if (kept.length === 0) element.removeAttribute("class");
        else element.setAttribute("class", kept.join(" "));
    }
}

// The ids paper.js leaves on the SVG Comical draws for speech bubbles. The SVG itself IS saved
// (the reader has no Comical to redraw bubbles), but these ids get a fresh GUID on every redraw,
// so any page with a bubble would look edited on every visit.
//
// Most of them (one per shape) are referenced by nothing, so they are dropped. But a gradient
// background is a <linearGradient> in <defs> that the bubble's shape fills with
// fill="url(#...)", and a clip path is referenced the same way; dropping those ids leaves the
// reference dangling and the browser fills the bubble black. So each referenced id is renamed,
// and its references with it, to one that is the same on every save:
//   comical-<page id>-<hash of the element's content>[-<n>]
// - The page id keeps ids unique across pages. Preview and publishing put every page in one
//   document, where a reference resolves to the first element with that id, and Chromium paints
//   nothing from a gradient that sits under display:none, as a hidden page would be.
// - The content hash means two elements share an id only when their content is the same. A page
//   made from another one gets its own page id in these ids at once (RenameComicalSvgIdsForPage in
//   BookStarter.cs); the hash covers any other way a page's saved drawing might end up beside a
//   different one with the same page id.
// - The ordinal keeps ids unique within the page (as EPUB's XHTML requires) when two elements have
//   the same content, as the gradients of a thought bubble and its tail dots do.
function stabilizeComicalSvgIds(clonedPage: HTMLElement) {
    const timesUsedOnPage = new Map<string, number>();
    for (const svg of Array.from(
        clonedPage.querySelectorAll("svg.comical-generated"),
    )) {
        const elementsInSvg = Array.from(svg.querySelectorAll("*"));
        const attrs = [svg, ...elementsInSvg].flatMap((e) =>
            Array.from(e.attributes),
        );
        const referencedIds = new Set<string>();
        for (const attr of attrs)
            mapIdReferences(attr, (id) => {
                referencedIds.add(id);
                return id;
            });

        const referencedElements = new Map<string, Element>();
        for (const element of elementsInSvg) {
            const id = element.getAttribute("id");
            if (id === null) continue;
            if (referencedIds.has(id)) referencedElements.set(id, element);
            element.removeAttribute("id");
        }
        if (referencedElements.size === 0) continue;

        // Only now that no element in the SVG has an id can an element's content be hashed
        // without the GUIDs in it.
        const pageId = svg.closest(".bloom-page")!.id;
        for (const element of referencedElements.values()) {
            // ComicalSvgIdPattern in BookStarter.cs parses this format; change both together.
            const baseId = `comical-${pageId}-${getMd5(element.outerHTML)}`;
            const n = (timesUsedOnPage.get(baseId) ?? 0) + 1;
            timesUsedOnPage.set(baseId, n);
            element.setAttribute("id", n === 1 ? baseId : `${baseId}-${n}`);
        }

        for (const attr of attrs)
            attr.value = mapIdReferences(
                attr,
                (id) => referencedElements.get(id)?.id ?? id,
            );
    }
}

// The attribute's value with each id it refers to replaced by mapId(id). An attribute refers to
// an id as url(#id) (fill, stroke, clip-path, style...) or, in an href or xlink:href, as a whole
// value "#id".
function mapIdReferences(attr: Attr, mapId: (id: string) => string): string {
    if (attr.name.endsWith("href") && attr.value.startsWith("#"))
        return `#${mapId(attr.value.slice(1))}`;
    return attr.value.replace(
        /url\(#([^)]+)\)/g,
        (_whole, id: string) => `url(#${mapId(id)})`,
    );
}
