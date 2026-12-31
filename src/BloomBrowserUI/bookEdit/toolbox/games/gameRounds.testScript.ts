// A game script for gameRounds.browser.spec.ts, whose rounds each name an element of the page.
export const declareWhatGameNeeds = () => ({
    expectTaskValues: { bed: "elementId" },
    canPlayWithCheckButton: true,
    canPlayWithoutCheckButton: false,
});
