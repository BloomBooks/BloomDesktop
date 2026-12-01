// EXPERIMENT (not production): give a translator the source's heading structure for free.
//
// Bloom's translation story is "look at the source bubble, type your language's words on
// the page". Headings break that, because now the translator also has to know that line 1
// is a Heading 1 and line 2 is a Heading 2, and how to apply them.
//
// This makes the structure arrive on its own. When the text a translator is working from
// starts with headings, we give the empty vernacular box matching empty heading blocks and
// show the source's own words inside each one as a dimmed prompt. They see where the title
// and the subtitle go, at the size those will print, and type over them. Nothing about
// heading levels has to be learned or clicked.
//
// The prompts are CSS generated content driven by the data-source-text attribute, so no
// text is ever added to the book. An untranslated box can't publish the source language or
// the literal word "Heading".
//
// Why seed the whole heading run up front instead of creating each block as the translator
// presses Enter: lazy creation makes them responsible for producing the right *number* of
// leading blocks, and they have no way to know that number matters. Fold a title and
// subtitle into one line and your first body sentence silently becomes a subtitle. Seeded
// slots turn that into "fill it, or backspace it away".

const kHeadingTags = ["h1", "h2", "h3"];
const kBlockTags = ["p", "h1", "h2", "h3", "h4", "h5", "h6"];

export const kSourceTextAttr = "data-source-text";
const kBlankBlockClass = "bloom-blank-block";

interface IHeadingSlot {
    level: number;
    text: string;
}

export function applyHeadingTemplates(container: HTMLElement): void {
    Array.from(
        container.getElementsByClassName("bloom-translationGroup"),
    ).forEach((group) => applyToGroup(group as HTMLElement));
}

function applyToGroup(group: HTMLElement): void {
    const editables = Array.from(group.children).filter((child) =>
        child.classList.contains("bloom-editable"),
    ) as HTMLElement[];

    const source = chooseSource(editables);
    if (!source) return;

    const slots = leadingHeadingRun(source);
    if (slots.length === 0) return;

    editables
        .filter((e) => e.classList.contains("bloom-visibility-code-on"))
        .filter((e) => e !== source && isBlank(e))
        .forEach((target) => seedTarget(target, slots));
}

// The editable whose structure we copy: one the translator is being shown rather than
// typing into. That is what the source bubble does too (it drops everything marked
// bloom-visibility-code-on and the lang='z' prototype). When several are available we
// prefer the collection's national languages, which is the order the bubble tends to use.
function chooseSource(editables: HTMLElement[]): HTMLElement | undefined {
    const candidates = editables.filter(
        (e) =>
            !e.classList.contains("bloom-visibility-code-on") &&
            e.getAttribute("lang") !== "z" &&
            !isBlank(e),
    );
    return (
        candidates.find((e) =>
            e.classList.contains("bloom-contentNational1"),
        ) ??
        candidates.find((e) =>
            e.classList.contains("bloom-contentNational2"),
        ) ??
        candidates[0]
    );
}

// The run of headings at the top of the source, stopping at the first block that isn't a
// heading. Only the leading run gets this treatment: it sits at index 0, so it can't be
// pushed out of alignment by anything the translator does further down.
function leadingHeadingRun(source: HTMLElement): IHeadingSlot[] {
    const slots: IHeadingSlot[] = [];
    for (const child of Array.from(source.children)) {
        const tag = child.tagName.toLowerCase();
        if (!kHeadingTags.includes(tag)) break;
        const text = (child.textContent ?? "").trim();
        if (!text) break;
        slots.push({ level: parseInt(tag.substring(1), 10), text });
    }
    return slots;
}

function seedTarget(target: HTMLElement, slots: IHeadingSlot[]): void {
    // Don't disturb boxes holding anything but ordinary blocks: some templates embed images
    // or bloom-preventRemoval elements inside the editable.
    const onlyBlocks = Array.from(target.children).every((child) =>
        kBlockTags.includes(child.tagName.toLowerCase()),
    );
    if (!onlyBlocks) return;

    target.innerHTML = "";
    slots.forEach((slot) => {
        const heading = document.createElement(`h${slot.level}`);
        // The same named style the H1/H2/H3 toolbar buttons apply, so a seeded heading looks
        // exactly like one the user made by hand, including any Format-dialog changes.
        heading.setAttribute("class", `Heading${slot.level}-style`);
        heading.setAttribute(kSourceTextAttr, slot.text);
        target.appendChild(heading);
    });
    // Somewhere to put the body text.
    target.appendChild(document.createElement("p"));

    updateBlankBlocks(target);
    blankBlockObserver.observe(target, {
        childList: true,
        subtree: true,
        characterData: true,
    });

    // CKEditor rewrites the content of the editable when it initializes, which can land
    // after we do. PlaceholderProvider has to cope with the same race.
    const ckEditor = (target as any).bloomCkEditor;
    if (ckEditor && !ckEditor.instanceReady) {
        ckEditor.on("instanceReady", () => {
            if (isBlank(target)) seedTarget(target, slots);
        });
    }
}

// We want :blank, which browsers still don't have, so blankness is tracked with a class.
// This is per *block* rather than per editable (which is all PlaceholderProvider needs):
// filling in the title has to clear that prompt while leaving the subtitle's prompt alone.
const blankBlockObserver = new MutationObserver((mutations) => {
    const editables = new Set<HTMLElement>();
    mutations.forEach((mutation) => {
        let node: Node | null = mutation.target;
        while (node && node.nodeType !== Node.ELEMENT_NODE)
            node = node.parentNode;
        const editable = (node as HTMLElement | null)?.closest(
            ".bloom-editable",
        );
        if (editable) editables.add(editable as HTMLElement);
    });
    editables.forEach((editable) => updateBlankBlocks(editable));
});

function updateBlankBlocks(editable: HTMLElement): void {
    Array.from(editable.querySelectorAll(`[${kSourceTextAttr}]`)).forEach(
        (block) => {
            block.classList.toggle(kBlankBlockClass, isBlank(block));
        },
    );
}

function isBlank(element: Element): boolean {
    return (element.textContent ?? "").trim().length === 0;
}

// Called from Cleanup() as a page loads, to drop the previous session's scaffolding before
// we work out the template afresh. A heading the translator actually filled in is left
// alone; it is now their text.
export function removeHeadingTemplates(container: HTMLElement): void {
    Array.from(container.querySelectorAll(`[${kSourceTextAttr}]`)).forEach(
        (block) => {
            if (isBlank(block)) block.remove();
            else {
                block.removeAttribute(kSourceTextAttr);
                block.classList.remove(kBlankBlockClass);
            }
        },
    );
}
