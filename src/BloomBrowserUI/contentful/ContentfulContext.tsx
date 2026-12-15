import * as Contentful from "contentful";
const kContentfulSpace = "72i7e2mqidxz";

const contentfulClientPublished = Contentful.createClient({
    accessToken: "XPudkny5JX74w0dxrwqS_WY3GUBA5xO_AzFR7fwO2aE",
    space: kContentfulSpace,
    // Every caller can carry on without an answer, so tell the user within a couple of seconds
    // that Contentful can't be reached, rather than after the default five retries (about 19
    // seconds, with nothing showing that Bloom is still trying).
    retryLimit: 1,
});

// BloomLibrary also has a previewKey, which allows seeing unpublished content.
// If we need it, we can arrange in appropriate cases to return that here.
export function getContentfulClient(): Contentful.ContentfulClientApi {
    return contentfulClientPublished;
}
