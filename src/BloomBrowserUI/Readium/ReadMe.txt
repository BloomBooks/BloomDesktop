Bloom's ePUB preview panel shows the ePUB in the R2D2BC web book-reader, based on Readium 2.

Bloom uses its own fork of R2D2BC, the `bloom` branch of https://github.com/BloomBooks/R2D2BC.
That branch's release workflow builds the reader together with Bloom's viewer page
(index.html, indexRtl.html, bloom-readium.css and the buttons' glyph font) and publishes them as
a dist tag. src/BloomBrowserUI/package.json installs that tag as the package @d-i-t-a/reader, and
the build (vite.config.mts) and the dev server (scripts/dev.mjs) copy its dist folder to
output/browser/Readium, which Bloom serves as /bloom/Readium/.

To change the previewer, change the fork and release a new tag, then point @d-i-t-a/reader in
package.json at that tag. bloom/README.md in the fork says how, and how to try a change there:
https://github.com/BloomBooks/R2D2BC/blob/bloom/bloom/README.md

Test any change to reading aloud carefully: media overlays (reading aloud with highlighting)
needed many fixes to work with Bloom's ePUBs.
