// Which text boxes (bloom-editables) a pass that sets boxes up for editing has already gone over:
// SetupElements in bloomEditing.ts, which page load and every later refresh of part of the page run,
// and setUpBoxesBuiltAfterLoad in translationGroupLanguages.ts. A table operation sets up every box
// in the table that neither has (wireBloomContentOfNewCells in tableEditing.ts).
//
// The box's markup cannot say this. A box that the table library copies (Duplicate Row, Duplicate
// Column) or rebuilds from a table's saved markup (Undo) carries every attribute that setup gave
// the box it came from, contenteditable among them, but none of the handlers or editors, which
// belong to the old element (BL-17337). So the boxes are remembered as elements, which a copy is
// not.

const boxesSetUp = new WeakSet<Element>();

/** Remember that these boxes have been set up for editing. */
export function noteBoxesSetUp(boxes: ArrayLike<Element>): void {
    for (let i = 0; i < boxes.length; i++) boxesSetUp.add(boxes[i]);
}

/** True when this very element has been set up for editing (not merely one it was copied from). */
export function isBoxSetUp(box: Element): boolean {
    return boxesSetUp.has(box);
}
