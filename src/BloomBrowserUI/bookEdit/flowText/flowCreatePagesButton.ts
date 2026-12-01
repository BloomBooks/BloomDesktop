// The offer the end of a flow makes when the text still does not fit and there is nowhere for the
// rest of it to go: Bloom makes the pages the rest needs and flows the text into them.
//
// Bloom never adds pages by itself, so up to here the author has had to add each page and take
// the offer on it (flowContinueButton). That is the right thing when the author is deciding what
// each page looks like, and a chore when they have pasted several pages of text into one box and
// want the rest of the book's pages to be more of the same. This offer is that second case.
//
// It belongs to the box where the run of text ends: a box holding more text than it shows, with
// no box after it in its chain on this page and none on a later page either. A box that is in no
// chain at all qualifies too, and taking the offer is what makes the chain.
//
// What the author sees is not here: the offer is a row of the panel a box wears while it holds
// more text than fits (OverflowChecker/overflowPanel.tsx), because the warning and the way out of
// it belong together. This module answers the two questions that panel cannot: whether this box
// is where a run of text ends, and what happens when the author takes the offer.
//
// Taking it calls C# (flowBoundaryClient.createPagesAndContinue), which makes the pages, divides
// the text among them, and hands back what this box keeps.
//
// This module must not import flowTrigger: the trigger calls into here, and the two importing
// each other is the cycle the comment on FlowPassRunner is about.

import { kBloomCanvasSelector } from "../toolbox/canvas/canvasElementConstants";
import { pageScrollsInsteadOfOverflowing } from "../js/scrollingLayouts";
import { createPagesAndContinue, jumpToPage } from "./flowBoundaryClient";
import { getFlowGroupsOfPage } from "./flowChain";
import { kFlowChainAttr, kOverflowMarkerSelector } from "./flowConstants";
import { getFlowPassRunner } from "./flowContinueButton";
import {
    getNextBoxOnLaterPage,
    isNextBoxAnswerKnown,
    resetNextBoxCache,
} from "./flowNextBox";
import { getRefusalReason } from "./flowSupport";

const kTranslationGroupSelector = ".bloom-translationGroup";
const kPageSelector = ".bloom-page";

// What to call when something has changed which box makes this offer: an answer from C# about
// the pages the browser cannot see, or the offer having just been taken. The panel that draws
// the offer (OverflowChecker/overflowPanel.tsx) hands this over as it loads, and it is a
// callback rather than an import because that panel imports this module.
let offersChangedListener: ((root: ParentNode) => void) | undefined;

/** Say what to call when which box makes this offer has changed. */
export function setCreatePagesOffersChangedListener(
    listener: ((root: ParentNode) => void) | undefined,
): void {
    offersChangedListener = listener;
}

/**
 * Is this the box where the run of text ends unfinished? Three things have to hold:
 *
 *  - the box holds more text than it shows, so there IS more text;
 *  - no box of its chain follows it on this page, which would be where the rest goes;
 *  - no box of its chain is on a later page either, which C# alone can say.
 *
 * A box in no chain qualifies on the first of those alone: taking the offer is what makes a
 * chain.
 */
export function canOfferCreatePages(
    editable: HTMLElement,
    page: HTMLElement,
): boolean {
    const group = editable.closest<HTMLElement>(kTranslationGroupSelector);
    if (!group || !page.id) {
        return false;
    }

    // The same test the pass uses. Flow cannot move text through this box, so making pages for
    // its text would make pages that stayed empty.
    if (getRefusalReason(editable)) {
        return false;
    }

    if (
        editable.closest(kBloomCanvasSelector) ||
        page.classList.contains("bloom-frontMatter") ||
        page.classList.contains("bloom-backMatter") ||
        !isInPageLayout(editable)
    ) {
        return false;
    }

    if (!holdsMoreThanItShows(editable, page)) {
        return false;
    }

    const chainId = group.getAttribute(kFlowChainAttr);
    if (!chainId) {
        return true;
    }

    if (hasLaterGroupOfSameChain(group, page, chainId)) {
        return false;
    }

    const language = editable.getAttribute("lang");
    if (!language) {
        return false;
    }

    // Asking starts the round trip. Until the answer is in we do not know that this box is the
    // end of the chain, and an offer that appeared and then vanished would be worse than one
    // that appears a moment late.
    const next = getNextBoxOnLaterPage(page, chainId, language, (root) =>
        offersChangedListener?.(root),
    );
    return next === undefined && isNextBoxAnswerKnown(page, chainId, language);
}

/**
 * Take the offer: have Bloom make the pages the rest of this box's text needs, flow the text into
 * them, and put in place what this box keeps. The Edit tab then moves to the last page made, so
 * that the author sees where the text ended up.
 *
 * C# owns the pages it makes and saves them itself. This box is on the page being edited, which
 * the browser owns, so its content comes back here to be applied rather than written under the
 * user.
 */
export async function createPagesFor(editable: HTMLElement): Promise<void> {
    const group = editable.closest<HTMLElement>(kTranslationGroupSelector);
    const page = editable.closest<HTMLElement>(kPageSelector);
    const language = editable.getAttribute("lang");
    if (!group || !page?.id || !language) {
        return;
    }

    const indexInPage = getFlowGroupsOfPage(page).indexOf(group);
    if (indexInPage < 0) {
        return;
    }

    const result = await createPagesAndContinue({
        pageId: page.id,
        indexInPage,
        lang: language,
        chainId: group.getAttribute(kFlowChainAttr) ?? "",
        html: editable.innerHTML,
    });
    if (!result || !group.isConnected) {
        return;
    }

    const runner = getFlowPassRunner();
    const apply = () => {
        editable.innerHTML = result.sourceHtml;
        group.setAttribute(kFlowChainAttr, result.chainId);
        // The box now holds only what fits it, so the warning it and its page carry is out of
        // date. The jump below saves this page at once, and the page's warning is what its
        // thumbnail draws its red triangle from, so both are brought up to date here rather than
        // on the overflow checker's own deferred timer.
        editable.classList.remove("overflow", "thisOverflowingParent");
        runner?.markOverflow(editable);
        runner?.updatePageOverflow(page);
    };
    if (runner) {
        runner.applyWithoutPass(apply);
    } else {
        apply();
    }

    // The chain now runs on into pages that were not there when C# was last asked about it.
    resetNextBoxCache();
    // Nothing is asked to settle here. C# has just divided the whole run among these pages with
    // the same off-screen fit a pass would use, so a pass would only divide it again, and one
    // that ran while these pages were still being saved would divide a run it read too early.
    offersChangedListener?.(page);

    // Go to where the text now ends, so that the author sees what Bloom made rather than a page
    // that looks unchanged. This is last: C# saves the page being edited on its way there, which
    // is what puts the box's new content above into the book, and every page Bloom made is saved
    // already.
    jumpToPage(result.lastPageId);
}

/**
 * Does this box hold more text than it shows?
 *
 * On a page that lays text out in pages, the browser marks the character where the text stops
 * fitting (flowOverflowMarker), and that mark is the answer. A screen-sized layout scrolls
 * instead (scrollingLayouts): the reader sees all of the text by scrolling, so no character is
 * where it runs out and there is no mark. There the answer is the class the overflow checker
 * puts on a box whose content is taller than the box.
 */
function holdsMoreThanItShows(
    editable: HTMLElement,
    page: HTMLElement,
): boolean {
    if (pageScrollsInsteadOfOverflowing(page)) {
        return editable.classList.contains("overflow");
    }

    return editable.querySelector(kOverflowMarkerSelector) !== null;
}

/**
 * Is there a group of the same chain after this one on this page? Such a group is where this
 * one's text goes, so this box is not the end of the run.
 */
function hasLaterGroupOfSameChain(
    group: HTMLElement,
    page: HTMLElement,
    chainId: string,
): boolean {
    return Array.from(
        page.querySelectorAll<HTMLElement>(
            `${kTranslationGroupSelector}[${kFlowChainAttr}="${chainId}"]`,
        ),
    ).some((other) => other !== group && comesAfter(other, group));
}

/**
 * Is this box part of the page's own layout? Every laid-out page keeps its content in a
 * marginBox, so a box outside one is not one of the page's own text boxes.
 */
function isInPageLayout(editable: HTMLElement): boolean {
    return editable.closest(".marginBox") !== null;
}

function comesAfter(first: Node, second: Node): boolean {
    return (
        (first.compareDocumentPosition(second) &
            Node.DOCUMENT_POSITION_PRECEDING) !==
        0
    );
}
