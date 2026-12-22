// Give a Bloom image collections of the test's own, such as a small stand-in for Art of Reading,
// for the Image Chooser to list under "Collections on this Computer".
//
// Bloom reads image collections from %ProgramData%\SIL\ImageCollections
// (ImageGalleryApi.LocalCollectionsBaseFolder), a folder that the whole machine shares. A test
// must not write there. Windows names %ProgramData% from the SystemDrive environment variable, so
// a Bloom started with SystemDrive set to a folder of the test's looks for collections in
// <that folder>\ProgramData\SIL\ImageCollections instead. The same Bloom also gets a USERPROFILE of
// the test's (makeDownloadProfile), because what a person enters in the Image Chooser, such as
// their own Pixabay key, goes in their per-user data (ServiceKeyStore, in %LocalAppData%\SIL\Bloom).
//
// A collection is laid out the way the Art of Reading installer lays one out
// (https://github.com/sillsdev/image-collection-starter): index.txt, a tab-separated table with a
// header row naming the columns "filename", "subfolder", "artist", and one column of comma-separated
// keywords for each language, headed by its ISO 639 code; the pictures in images\<subfolder>; and
// InstallerLicense.rtf, from which Bloom takes the collection's copyright holder and license.

import * as fs from "node:fs";
import * as Path from "node:path";
import { makeDownloadProfile } from "./downloadedBooks";

/** One picture of an image collection, and the line of index.txt that describes it. */
export interface IImageCollectionPicture {
    /** The picture's file, which is copied into the collection. */
    sourceFile: string;
    /** Its file name in the collection, such as "dog.png". */
    fileName: string;
    /** The folder under images\ that holds it, such as "Animals". */
    subfolder: string;
    /** The illustrator, which index.txt's "artist" column gives. */
    artist: string;
    /** Its keywords in each language of the collection, by the language's ISO 639 code. */
    keywords: Record<string, string[]>;
}

/** An image collection to install for a test. */
export interface IImageCollection {
    /** The collection's folder name, which the Image Chooser shows as its name. */
    name: string;
    /** The ISO 639 codes of the languages that its keywords are in, such as ["en", "fr"]. */
    languages: string[];
    /**
     * Who grants the use of the pictures, as InstallerLicense.rtf names them, such as
     * "SIL International". Bloom gives it as each picture's copyright.
     */
    grantor: string;
    /** The Creative Commons license of the pictures, such as "by-nd/3.0". */
    ccLicense: string;
    pictures: IImageCollectionPicture[];
}

/** A user profile and a machine-wide data folder of a test's, for a Bloom to start with. */
export interface IImageCollectionsMachine {
    /** The environment to start Bloom with (IRelaunchChanges.environment). */
    environment: Record<string, string>;
    /** The folder in which that Bloom looks for image collections. */
    collectionsFolder: string;
}

/**
 * Make an empty user profile and an empty machine-wide data folder in `root`, which need not be
 * there yet, for a Bloom to start with, so that the image collections it lists are the test's own.
 */
export function makeImageCollectionsMachine(
    root: string,
): IImageCollectionsMachine {
    const profile = makeDownloadProfile(Path.join(root, "profile"));
    fs.mkdirSync(Path.join(root, "drive"), { recursive: true });
    // Long form, as makeDownloadProfile explains for USERPROFILE.
    const drive = fs.realpathSync.native(Path.join(root, "drive"));
    const collectionsFolder = Path.join(
        drive,
        "ProgramData",
        "SIL",
        "ImageCollections",
    );
    fs.mkdirSync(collectionsFolder, { recursive: true });
    return {
        environment: { ...profile.environment, SystemDrive: drive },
        collectionsFolder,
    };
}

/**
 * Install `collection` in `collectionsFolder` (IImageCollectionsMachine.collectionsFolder), and
 * return the path of each picture in it, in the order of `collection.pictures`.
 */
export function installImageCollection(
    collectionsFolder: string,
    collection: IImageCollection,
): string[] {
    const folder = Path.join(collectionsFolder, collection.name);
    const header = ["filename", "subfolder", "artist", ...collection.languages];
    const rows = collection.pictures.map((picture) =>
        [
            picture.fileName,
            picture.subfolder,
            picture.artist,
            ...collection.languages.map((lang) =>
                (picture.keywords[lang] ?? []).join(","),
            ),
        ].join("\t"),
    );
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
        Path.join(folder, "index.txt"),
        [header.join("\t"), ...rows].join("\r\n") + "\r\n",
        "utf8",
    );
    fs.writeFileSync(
        Path.join(folder, "InstallerLicense.rtf"),
        installerLicenseRtf(collection.grantor, collection.ccLicense),
        "utf8",
    );
    return collection.pictures.map((picture) => {
        const target = Path.join(
            folder,
            "images",
            picture.subfolder,
            picture.fileName,
        );
        fs.mkdirSync(Path.dirname(target), { recursive: true });
        fs.copyFileSync(picture.sourceFile, target);
        return target;
    });
}

/** The URL of the Creative Commons license `ccLicense`, such as "by-nd/3.0", as Bloom gives it. */
export function creativeCommonsUrl(ccLicense: string): string {
    return `https://creativecommons.org/licenses/${ccLicense}/`;
}

/**
 * An InstallerLicense.rtf like the one that an SIL image collection's installer leaves: a heading,
 * the grantor's name before "grants you use of these images", and a HYPERLINK field to the
 * license's legal code. Bloom takes the grantor to be the capitalized words just before "grants",
 * so the heading ends in a word that is not capitalized.
 */
function installerLicenseRtf(grantor: string, ccLicense: string): string {
    const legalCode = `${creativeCommonsUrl(ccLicense)}legalcode`;
    return [
        "{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Calibri;}}",
        "\\pard\\f0\\fs28 License for these images\\par",
        `\\pard\\f0\\fs22 ${grantor} grants you use of these images under the terms of the `,
        `{\\field{\\*\\fldinst{HYPERLINK ${legalCode} }}{\\fldrslt{\\ul Creative Commons license}}}`,
        ".\\par",
        "}",
    ].join("\r\n");
}
