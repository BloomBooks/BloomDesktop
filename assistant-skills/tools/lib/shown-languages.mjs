// Which languages of a text group Bloom shows. The same rules as in Bloom's BookData.CacheLangData and
// TranslationGroupManager.ShouldNormallyShowEditable.

/**
 * The languages turned on for a book, first to third. `tags` are the values of contentLanguage1 to 3 in its
 * data div, and `collection` those of the collection's languages, if known. Undefined when nothing says so.
 */
export function languagesOfBook(tags, collection) {
    const known = tags.filter((tag) => tag && (!collection || collection.includes(tag)));
    const first = known.includes(tags[0]) ? tags[0] : collection?.[0];
    return first && [...new Set([first, ...known])];
}

/**
 * The languages that a group with this data-default-languages shows, or undefined when we cannot tell.
 * `book` is what languagesOfBook gave.
 */
export function languagesOfGroup(setting, book, collection) {
    const names = (setting ?? "").split(/[ ,]+/).filter(Boolean);
    if (!names.length || /^auto$/i.test(names[0])) return book;
    if (setting.includes("[")) return undefined; // It depends on the branding.
    const [c1, c2, c3] = collection ? [0, 1, 2].map((i) => collection[i] ?? "") : [];
    const roles = {
        V: book[0],
        L1: book[0],
        L2: book[1] ?? "",
        L3: book[2] ?? "",
        CL1: c1,
        N1: c2,
        CL2: c2,
        N2: c3,
        CL3: c3,
    };
    const tags = names.map((n) => (n in roles ? roles[n] : n));
    return tags.includes(undefined) ? undefined : tags.filter(Boolean);
}
