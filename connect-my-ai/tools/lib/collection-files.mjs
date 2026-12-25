// What the files of a Bloom collection are, by their paths in it ("<book folder>/audio/x.mp3").

// Never saved and never touched by a restore. The history and Team Collection files describe what
// has happened to the book on this computer, so putting an old one back would make Bloom believe
// something false, such as that a book is still checked out. The rest are Bloom's own backups.
const kNeverSaved = [
    /(^|\/)history\.db(-journal|-wal|-shm)?$/i,
    /(^|\/)TeamCollection\.status$/i,
    /(^|\/)book\.status$/i,
    /(^|\/)TeamCollectionLink\.txt$/i,
    /(^|\/)lastCollectionFileSyncData\.txt$/i,
    /(^|\/)log\.txt$/i,
    /(^|\/)book\.userPrefs$/i,
    /\.(bak|tmp|lock)$/i,
    /(^|\/)(Thumbs\.db|desktop\.ini|\.DS_Store)$/i,
    /(^|\/)~\$[^/]*$/,
];

// Saved and restored, but a change to one of these alone does not mean that the person edited the
// book: Bloom writes them when it shows or opens a book.
const kWrittenByBloom = [
    /\/thumbnail(-\d+(x\d+)?)?\.(png|jpg)$/i,
    /\/coverImage200[^/]*\.jpg$/i,
    /\/(basePage[^/]*|previewMode|editMode|origami|branding|defaultLangStyles|langVisibility|appearance|[^/]*-XMatter)\.css$/i,
    /\/(license\.png|placeHolder\.png)$/i,
];

export const isNeverSaved = (rel) => kNeverSaved.some((r) => r.test(rel));
export const isWrittenByBloom = (rel) =>
    kWrittenByBloom.some((r) => r.test(rel));

/** The book folder that a path belongs to, or the file's own name for a file beside the books. */
export const unitOf = (rel) => rel.split("/")[0];
