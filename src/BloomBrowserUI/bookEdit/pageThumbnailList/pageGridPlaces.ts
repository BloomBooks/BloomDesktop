// Where the page list puts each page in its two columns, which show the pages as the spreads of the
// book: two pages that face each other are beside each other. The list starts with an invisible page
// beside the front cover (see pageThumbnailList.tsx), so page 0 here is that one.
//
// A book that reads from left to right has its front cover on the right and page 1 of each spread on
// the left. In one that reads from right to left it is the other way round, as in the book itself (see
// UpdateSideClass in HtmlDom.cs) and in the view of all its pages (bookGridLayout.ts).

export interface IGridPlace {
    x: number;
    y: number;
}

// The column (x) and row (y) of the page at this index.
export function getGridPlace(
    index: number,
    isRightToLeft: boolean,
): IGridPlace {
    const placeInSpread = index % 2;
    return {
        x: isRightToLeft ? 1 - placeInSpread : placeInSpread,
        y: Math.floor(index / 2),
    };
}

// The index of the page at this place: the inverse of getGridPlace.
export function getIndexAtGridPlace(
    place: IGridPlace,
    isRightToLeft: boolean,
): number {
    return place.y * 2 + (isRightToLeft ? 1 - place.x : place.x);
}
