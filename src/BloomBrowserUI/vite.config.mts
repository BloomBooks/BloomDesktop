// Vite Configuration for Bloom Browser UI
// Vite is a modern build tool that replaces webpack for development and production builds.
// Key concepts:
// - Plugins: Extend Vite's capabilities (similar to webpack loaders/plugins)
// - Dev Server: Hot module reload during development
// - Build: Optimized production bundles using Rollup
// - Entry Points: Starting files for each bundle (like webpack's entry config)

import { defineConfig } from "vite";
import type { Plugin } from "vite";
import * as path from "path";
import { glob } from "glob";
import react from "@vitejs/plugin-react";
import { viteStaticCopy } from "vite-plugin-static-copy";
import * as fs from "fs";
import MarkdownIt from "markdown-it";
import markdownItContainer from "markdown-it-container";
import markdownItAttrs from "markdown-it-attrs";
import { playwright } from "@vitest/browser-playwright";
import { compilePugFiles } from "./scripts/compilePug.mjs";
import { compileLessFiles } from "./scripts/compileLess.mjs";
import { createCssInjector } from "./scripts/cssInjector.mjs";
import {
    getLibrary,
    parseWithValue,
    readWithValuesOfWorktree,
    resolveCheckoutDir,
} from "./scripts/devLibraries.mjs";

// Custom plugin to compile Pug files to HTML
// There are a couple of npm packages for pug, but as of October 2025, they are experimental
// and/or aimed at dynamically serving pug, like vite dev does with js. For now, we're good
// with a simple static compilation during build. Claude sonnet 4.5 came up with this.
// Note that it also builds pug files from ../content. This is because we haven't yet
// changed content to use vite.
function compilePugPlugin(): Plugin {
    return {
        name: "compile-pug",
        apply: "build",
        async closeBundle() {
            await compilePugFiles();
        },
    };
}

// Custom plugin to compile LESS files to CSS
// Similar to pug plugin - compiles standalone LESS files to CSS with sourcemaps
// Handles both BloomBrowserUI and content LESS files
// Claude sonnet 4.5 came up with this.
function compileLessPlugin(): Plugin {
    return {
        name: "compile-less",
        apply: "build",
        async closeBundle() {
            await compileLessFiles();
        },
    };
}

// Helper function to wrap markdown HTML with optional stylesheet
function wrapMarkdownHtml(html: string, stylesheetHref?: string): string {
    const stylesheetLink = stylesheetHref
        ? `<link rel='stylesheet' href='${stylesheetHref}' type='text/css'/>`
        : "";
    return `<html><head><meta charset='utf-8'>${stylesheetLink}</head><body>\n${html}\n</body></html>`;
}

// Helper function to compile and write a markdown file
function compileMarkdownFile(
    file: string,
    outputFile: string,
    md: MarkdownIt,
    stylesheetHref?: string,
    contentTransform?: (html: string) => string,
): void {
    const content = fs.readFileSync(file, "utf8");
    let html = md.render(content);

    // Apply content transformation if provided (e.g., strip "removethis")
    if (contentTransform) {
        html = contentTransform(html);
    }

    const fullHtml = wrapMarkdownHtml(html, stylesheetHref);

    const outputDir = path.dirname(outputFile);
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }

    fs.writeFileSync(outputFile, fullHtml);
}

// Custom plugin to compile Markdown files to HTML
// Handles 4 different types of markdown files with different styling/output
// Claude sonnet 4.5 came up with this, based on our previous gulpfile handling of markdown.
function compileMarkdownPlugin(outputBrowserDir: string): Plugin {
    return {
        name: "compile-markdown",
        apply: "build",
        async closeBundle() {
            // Set up markdown-it with extensions matching gulpfile.js
            const md = new MarkdownIt({
                html: true, // enable HTML tags in source
                linkify: true, // autoconvert URL-like text to links
            });
            md.use(markdownItContainer, "warning");
            md.use(markdownItContainer, "info");
            md.use(markdownItContainer, "note");
            md.use(markdownItAttrs);

            const outputBase = outputBrowserDir;

            // 1. Help files: ./help/**/*.md -> output/browser/help/*.htm (flattened)
            const helpFiles = glob.sync("./help/**/*.md");

            // 2. Template README files: ../content/templates/**/ReadMe*.md -> output/browser/templates/**/ReadMe*.htm
            const templateReadmeFiles = glob.sync(
                "../content/templates/**/ReadMe*.md",
            );

            // 3. Info pages: ./infoPages/*.md -> output/browser/infoPages/*.htm (flattened)
            const infoPageFiles = glob.sync("./infoPages/*.md");

            // 4. Dist info: ../../DistFiles/*.md -> output/browser/*.htm (flattened)
            const distInfoFiles = glob.sync("../../DistFiles/*.md");

            const totalFiles =
                helpFiles.length +
                templateReadmeFiles.length +
                infoPageFiles.length +
                distInfoFiles.length;

            console.log(`\nCompiling ${totalFiles} Markdown files...`);

            // Process help files
            for (const file of helpFiles) {
                const filename = path.basename(file).replace(".md", ".htm");
                const outputFile = path.join(outputBase, "help", filename);
                compileMarkdownFile(file, outputFile, md, "help.css");
                console.log(`  ✓ ${file} → help/${filename}`);
            }

            // Process template README files
            for (const file of templateReadmeFiles) {
                const normalizedFile = file.replace(/\\/g, "/");
                const relativePath = normalizedFile
                    .replace("../content/", "")
                    .replace(".md", ".htm");
                const outputFile = path.join(outputBase, relativePath);
                compileMarkdownFile(
                    file,
                    outputFile,
                    md,
                    "../../../bookPreview/BookReadme.css",
                    (html) => html.replace(/removethis/g, ""), // Strip email obfuscation
                );
                console.log(`  ✓ ${file} → ${relativePath}`);
            }

            // Process info pages
            for (const file of infoPageFiles) {
                const filename = path.basename(file).replace(".md", ".htm");
                const outputFile = path.join(outputBase, "infoPages", filename);
                compileMarkdownFile(file, outputFile, md);
                console.log(`  ✓ ${file} → infoPages/${filename}`);
            }

            // Process dist info files
            for (const file of distInfoFiles) {
                const filename = path.basename(file).replace(".md", ".htm");
                const outputFile = path.join(outputBase, filename);
                compileMarkdownFile(file, outputFile, md);
                console.log(`  ✓ ${file} → ${filename}`);
            }

            console.log(`Markdown compilation complete!\n`);
        },
    };
}

// Plugin to process the Vite manifest and create final bundle files
// The problem this solve is that Vite expects us to have a root HTML file for each entry point.
// Then, as it generates a bunch of optimized chunks of code and CSS to share between entry points,
// it modifies the HTML file for each entry point accordingly.
// But we are not giving vite that sort of control over the HTML files. In many cases, like the
// generated HTML page files that load the editablePageBundle, we can't do so.
// So instead, we tweak the ouput configuration to generate, for each bundle X, xBundle-main.js
// instead of the usual X-bundle.js. Then, in this post-build step, we create a new file X-bundle.js
// which imports all dependencies for XBundle, including the -main.js file. That's then what our
// HTML files load.
// Note: it seems like it should be possible to merge the manifest information into xBundle-main.js
// and make an xBundle.js that would REPLACE xBundle-main.js, reducing the number of files and
// the indirection,but somehow it works out that some of the bundles actually load the root
// -main.js files of OTHER bundles, so modifying or deleting them is not a good option.
function postBuildPlugin(outputBrowserDir: string): Plugin {
    interface ManifestEntry {
        file: string;
        isEntry?: boolean;
        css?: string[];
        dynamicImports?: string[];
        imports?: string[];
    }

    return {
        name: "post-build",
        apply: "build", // Only run during build, not dev
        async closeBundle() {
            const outputDir = outputBrowserDir;
            const manifestPath = path.join(outputDir, ".vite/manifest.json");

            try {
                if (!fs.existsSync(manifestPath)) {
                    console.warn(
                        `[post-build] Skipping manifest processing because ${manifestPath} does not exist. ` +
                            "An earlier build error likely prevented manifest generation.",
                    );
                    return;
                }

                // Read the manifest file
                const manifestContent = await fs.promises.readFile(
                    manifestPath,
                    "utf-8",
                );
                const manifest = JSON.parse(manifestContent);

                const collectTransitiveCss = (
                    manifestKey: string,
                    seenKeys: Set<string>,
                    cssFiles: Set<string>,
                ) => {
                    if (seenKeys.has(manifestKey)) {
                        return;
                    }
                    seenKeys.add(manifestKey);

                    const item = manifest[manifestKey] as
                        | ManifestEntry
                        | undefined;
                    if (!item) {
                        return;
                    }

                    if (item.css && item.css.length > 0) {
                        item.css.forEach((cssFile: string) => {
                            cssFiles.add(cssFile);
                        });
                    }

                    if (item.imports && item.imports.length > 0) {
                        item.imports.forEach((importKey: string) => {
                            collectTransitiveCss(importKey, seenKeys, cssFiles);
                        });
                    }

                    if (item.dynamicImports && item.dynamicImports.length > 0) {
                        item.dynamicImports.forEach((importKey: string) => {
                            collectTransitiveCss(importKey, seenKeys, cssFiles);
                        });
                    }
                };

                console.log("\nProcessing manifest for entry points...");

                // Process each entry point
                for (const [entryKey, entryData] of Object.entries(
                    manifest,
                ) as [string, ManifestEntry][]) {
                    // Skip non-entry files (chunks, assets, etc.)
                    if (!entryData.isEntry) {
                        continue;
                    }

                    const entryName = path.basename(
                        entryKey,
                        path.extname(entryKey),
                    );
                    const mainFileName = entryData.file; // This will be X-main.js
                    const finalFileName = mainFileName.replace(
                        "-main.js",
                        ".js",
                    );

                    console.log(
                        `Creating ${finalFileName} from ${mainFileName}...`,
                    );

                    // Collect all dependencies for this entry point
                    const dependencies = new Set<string>();

                    // Add the main file itself
                    dependencies.add("./" + entryData.file);

                    // Add CSS files if any
                    if (entryData.css && entryData.css.length > 0) {
                        entryData.css.forEach((cssFile: string) => {
                            dependencies.add("./" + cssFile);
                        });
                    }

                    // Add CSS from transitive imports/chunks as well. Without this,
                    // CSS imported in shared non-entry modules (for example BloomTabs)
                    // may be omitted for some generated entry wrappers.
                    const transitiveCssFiles = new Set<string>();
                    collectTransitiveCss(
                        entryKey,
                        new Set<string>(),
                        transitiveCssFiles,
                    );
                    transitiveCssFiles.forEach((cssFile: string) => {
                        dependencies.add("./" + cssFile);
                    });

                    // Add dynamic imports/chunks if any
                    if (
                        entryData.dynamicImports &&
                        entryData.dynamicImports.length > 0
                    ) {
                        entryData.dynamicImports.forEach(
                            (dynamicImport: string) => {
                                dependencies.add("./" + dynamicImport);
                            },
                        );
                    }

                    // Add imports if any
                    if (entryData.imports && entryData.imports.length > 0) {
                        entryData.imports.forEach((importFile: string) => {
                            // Check if this import is an entry point in the manifest
                            const importEntry = manifest[importFile];
                            if (importEntry && importEntry.isEntry) {
                                // This is an entry point - import the corresponding bundle file
                                // Convert the -main.js to .js (e.g., copyrightAndLicenseBundle-main.js -> copyrightAndLicenseBundle.js)
                                const importBundleFile =
                                    importEntry.file.replace("-main.js", ".js");
                                console.log(
                                    `  Resolving entry point dependency: ${importFile} -> ${importBundleFile}`,
                                );
                                dependencies.add("./" + importBundleFile);

                                // Also add the CSS from that entry point if it has any
                                if (
                                    importEntry.css &&
                                    importEntry.css.length > 0
                                ) {
                                    importEntry.css.forEach(
                                        (cssFile: string) => {
                                            dependencies.add("./" + cssFile);
                                        },
                                    );
                                }
                            } else {
                                // Not an entry point - use as-is
                                dependencies.add("./" + importFile);
                            }
                        });
                    }

                    // Create the final JS file content that imports all dependencies
                    let finalContent = "// Auto-generated entry point file\n";
                    finalContent += `// This file imports all dependencies for the ${entryName} bundle\n\n`;

                    // Separate CSS and JS dependencies
                    const cssDependencies: string[] = [];
                    const jsDependencies: string[] = [];

                    const sortedDependencies = Array.from(dependencies).sort();
                    sortedDependencies.forEach((dep) => {
                        if (dep.endsWith(".css")) {
                            cssDependencies.push(dep);
                        } else if (dep.endsWith(".js")) {
                            jsDependencies.push(dep);
                        }
                    });

                    // Add CSS loading function if there are CSS dependencies
                    if (cssDependencies.length > 0) {
                        finalContent += `// Function to load CSS files dynamically\n`;
                        finalContent += `function loadCSS(href) {\n`;
                        finalContent += `    const absoluteHref = new URL(href, import.meta.url).toString();\n`;
                        finalContent += `    if (document.querySelector(\`link[rel="stylesheet"][href="\${absoluteHref}"]\`)) {\n`;
                        finalContent += `        return;\n`;
                        finalContent += `    }\n`;
                        finalContent += `    const link = document.createElement('link');\n`;
                        finalContent += `    link.rel = 'stylesheet';\n`;
                        finalContent += `    link.href = absoluteHref;\n`;
                        finalContent += `    document.head.appendChild(link);\n`;
                        finalContent += `}\n\n`;

                        finalContent += `// Load CSS dependencies\n`;
                        cssDependencies.forEach((cssFile) => {
                            finalContent += `loadCSS('${cssFile}');\n`;
                        });
                        finalContent += `\n`;
                    }

                    // Import JS dependencies
                    if (jsDependencies.length > 0) {
                        finalContent += `// Import JS dependencies\n`;
                        jsDependencies.forEach((dep) => {
                            // Remove underscore prefix from dependency path if present
                            const cleanDep = dep.startsWith("./_")
                                ? "./" + dep.substring(3)
                                : dep;
                            finalContent += `import '${cleanDep}';\n`;
                        });
                    }

                    finalContent += "\n// Entry point loaded successfully\n";
                    finalContent += `console.log('${entryName} bundle loaded');\n`;

                    // Write the final JS file
                    const finalFilePath = path.join(outputDir, finalFileName);
                    await fs.promises.writeFile(
                        finalFilePath,
                        finalContent,
                        "utf-8",
                    );

                    console.log(`  ✓ Created ${finalFileName}`);
                }

                console.log("Post-build processing completed successfully!\n");
            } catch (error) {
                console.error("Error during post-build processing:", error);
                throw error;
            }
        },
    };
}

// Minimal build error reporter to surface early failures before manifest generation
function reportBuildErrorPlugin(): Plugin {
    return {
        name: "report-build-error",
        apply: "build",
        buildEnd(error) {
            if (error) {
                console.error(
                    "Vite build halted before manifest generation:",
                    error,
                );
            }
        },
    };
}

// Custom plugin to transform LESS imports to inline CSS injection (build only)
function transformLessImportsPlugin(): Plugin {
    return {
        name: "transform-less-imports",
        apply: "build", // Only apply during build, not dev
        transform(code, id) {
            // Only process TypeScript/JavaScript files
            if (!id.match(/\.(ts|tsx|js|jsx)$/)) {
                return null;
            }

            // Look for LESS import statements in relative paths
            const lessImportRegex = /import\s+['"](\.\/[^'"\n]*\.less)['"]/g;
            const matches = [...code.matchAll(lessImportRegex)];

            if (matches.length === 0) {
                return null;
            }

            let transformedCode = code;
            const injectedCss: string[] = [];

            matches.forEach((match, index) => {
                const lessPath = match[1];
                const variableName = `cssContent_${index}`;

                const originalImport = match[0];
                const newImport = `import ${variableName} from '${lessPath}?inline';`;
                transformedCode = transformedCode.replace(
                    originalImport,
                    newImport,
                );
                injectedCss.push(`injectCss(${variableName}, '${lessPath}');`);
            });

            const injectorFunction = createCssInjector();
            const immediateInjection = `
// Auto-inject CSS immediately when module loads
${injectedCss.map((call) => `(function() { ${call} })();`).join("\n")}
`;

            transformedCode = `${transformedCode}\n${injectorFunction}\n${immediateInjection}`;

            return { code: transformedCode, map: null };
        },
    };
}

// Files that neither vitest project (see `test.projects` below) should treat as tests.
const testExcludes = [
    "**/node_modules/**",
    "**/dist/**",
    "**/cypress/**",
    "**/.{idea,git,cache,output,temp}/**",
    "**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build}.config.*",
    "**/bookEdit/canvas-e2e-tests/**", // Exclude Playwright e2e suite (run via pnpm e2e canvas)
    "**/bookEdit/inline-images-e2e/**", // Exclude Playwright e2e suite (run via pnpm e2e inline-images)
    "**/react_components/component-tester/**", // Exclude playwright component tests
    "**/*.uitest.{ts,tsx}", // Exclude UI tests that use Playwright
];

// Resolve the game theme editor's bare dependency imports
// (@emotion/react, @emotion/cache, react, react-dom, react-rnd) from
// BloomBrowserUI's node_modules. The editor is a self-contained project
// whose source lives in a sibling directory (../gameThemeEditor/src; see
// its README.md), so Rollup/Vite can't find those deps by walking up out
// of that folder. Scoped to importers inside the editor directory, so
// resolution for the rest of the app is completely unchanged. Re-resolving
// through this.resolve (rather than aliasing to a path) keeps a single,
// deduped copy of react et al. and honors each package's exports map.
//
// Runs in every mode — production build, Vitest, AND the dev server —
// because the sibling-resolution problem is the same in all three (the dev
// server can't walk up out of ../gameThemeEditor to find react/react-dom/
// @emotion/react either). Applying it uniformly is the single mechanism for
// the editor's dep resolution; the optimizeDeps.include entries below are
// now belt-and-suspenders for dev pre-bundling.
const resolveGameThemeEditorDeps = {
    name: "resolve-game-theme-editor-deps",
    enforce: "pre",
    async resolveId(source, importer) {
        if (!importer || source.startsWith(".") || path.isAbsolute(source)) {
            return null;
        }
        const editorDir = path.resolve(__dirname, "../gameThemeEditor");
        if (!path.resolve(importer).startsWith(editorDir)) {
            return null;
        }
        // Resolve as if imported from BloomBrowserUI's own root.
        return this.resolve(
            source,
            path.resolve(__dirname, "vite.config.mts"),
            { skipSelf: true },
        );
    },
} as Plugin;

// The self-contained game theme editor project (sibling of BloomBrowserUI).
// Bloom consumes its TypeScript source directly; see src/gameThemeEditor/README.md.
const gameThemeEditorSource = path.resolve(__dirname, "../gameThemeEditor/src");

// Use dynamic imports so that if Vite/esbuild emits a CommonJS wrapper for this
// config, Node can still load ESM-only plugins (like @vitejs/plugin-react) via
// native dynamic import instead of require().
export default defineConfig(async ({ command }) => {
    const parsedPort = Number.parseInt(process.env.PORT ?? "", 10);
    const devServerPort =
        Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
            ? parsedPort
            : 5173;

    // LINKED LIBRARIES (set by `go.mjs --with`): alias each bare package import to its local
    // checkout so edits there flow into this dev server. Format: "name=absPath;name=absPath".
    // Empty/absent in a normal run, so the libraries resolve from node_modules as usual.
    const linkedLibs: Record<string, string> = {};
    for (const pair of (process.env.BLOOM_LINKED_LIBS ?? "")
        .split(";")
        .map((p) => p.trim())
        .filter(Boolean)) {
        const eq = pair.indexOf("=");
        if (eq > 0) {
            linkedLibs[pair.slice(0, eq)] = pair.slice(eq + 1);
        }
    }
    // A dev server reads go.user itself too. Vite restarts when this config changes, so a library can be
    // linked into a Bloom that is already running.
    if (command === "serve" && !process.env.VITEST) {
        const repoRoot = path.resolve(__dirname, "../..");
        for (const value of readWithValuesOfWorktree(repoRoot)) {
            const { name, checkoutPath } = parseWithValue(value);
            const library = getLibrary(name);
            if (library?.kind !== "bundled" || linkedLibs[name]) continue;
            const dir = resolveCheckoutDir(library, repoRoot, checkoutPath);
            if (!dir) throw new Error(`go.user: no checkout for "${value}".`);
            linkedLibs[name] = path.resolve(dir, library.aliasTo);
        }
    }

    // AGENT (ISOLATED) BUILD
    // When BLOOM_UI_OUTDIR is set (by build/agent-vite.sh|ps1), redirect the whole
    // build into a private per-terminal tree instead of the shared output/browser, so
    // an agent can verify the bundle compiles without clobbering a developer's running
    // Bloom, its Vite dev server, or a `vite build --watch`. This is the front-end twin
    // of the C# build/agent-dotnet.sh wrapper. In an agent build we also skip the
    // pug/LESS/markdown/static-copy side-effect plugins (see the plugins array below).
    const agentOutDir = process.env.BLOOM_UI_OUTDIR;
    const isAgentBuild = !!agentOutDir;
    const outputBrowserDir = agentOutDir
        ? path.resolve(agentOutDir)
        : path.resolve(__dirname, "../../output/browser");

    // ENTRY POINTS CONFIGURATION
    // Define all JavaScript/TypeScript entry points - these are the "root" files that
    // Vite will build into separate bundles. Each entry becomes a standalone .js file
    // that can be loaded independently by HTML pages.
    // This replaces webpack's entry configuration.
    const entryPoints: Record<string, string> = {
        // Special bundles that were previously built separately
        editablePageBundle: "./bookEdit/editablePage.ts",
        spreadsheetBundle: "./spreadsheet/spreadsheetBundleRoot.ts",
        toolboxBundle: "./bookEdit/toolbox/toolboxBootstrap.ts",

        // Regular bundles
        readerSetupBundle:
            "./bookEdit/toolbox/readers/readerSetup/readerSetup.ts",
        bookPreviewBundle:
            "./collectionsTab/collectionsTabBookPane/bookPreview.ts",
        pageThumbnailListBundle:
            "./bookEdit/pageThumbnailList/pageThumbnailList.tsx",
        pageControlsBundle:
            "./bookEdit/pageThumbnailList/pageControls/pageControls.tsx",
        accessibilityCheckBundle:
            "./publish/accessibilityCheck/accessibilityCheckScreen.entry.tsx",
        performanceLogBundle: "./performance/PerformanceLogPage.tsx",
        appBundle: "./app/App.tsx",
        problemReportBundle: "./problemDialog/ProblemDialog.tsx",
        messageBoxBundle: "./utils/BloomMessageBox.tsx",
        progressDialogBundle: "./react_components/Progress/ProgressDialog.tsx",
        requiresSubscriptionBundle:
            "./react_components/requiresSubscription.tsx",
        joinTeamCollectionDialogBundle:
            "./teamCollection/JoinTeamCollectionDialog.tsx",
        autoUpdateSoftwareDlgBundle:
            "./react_components/AutoUpdateSoftwareDialog.tsx",
        copyrightAndLicenseBundle:
            "./bookEdit/copyrightAndLicense/CopyrightAndLicenseDialog.tsx",
        newCollectionLanguageChooserBundle:
            "./collection/NewCollectionLanguageChooser.tsx",
        collectionChooserBundle:
            "./collection/CollectionChooserDialog.entry.tsx",
        registrationDialogBundle:
            "./react_components/registration/registrationDialog.tsx",
        printInstructionsBundle:
            "./publish/PDFPrintPublish/PrintInstructionsWindow.tsx",
    };

    // MAIN VITE CONFIGURATION
    // https://vitejs.dev/config/
    return {
        // PLUGINS: Extend Vite's functionality (runs during build and/or dev)
        plugins: [
            resolveGameThemeEditorDeps,
            // React plugin: Enables JSX, Fast Refresh, and React-specific optimizations
            react({
                reactRefreshHost: `http://localhost:${devServerPort}`,
                // jsxImportSource is also set in tsconfig.json; duplicating here ensures
                // it applies to bloom-image-gallery files (see exclude below).
                jsxImportSource: "@emotion/react",
                // Include bloom-image-gallery in the transform pipeline even though it's in
                // node_modules — its TSX source uses emotion's css prop and needs this plugin.
                exclude: /node_modules\/(?!bloom-image-gallery)/,
                babel: {
                    parserOpts: {
                        // This enables decorators like @mobxReact.observer.
                        plugins: ["decorators-legacy"],
                    },
                },
            }),
            transformLessImportsPlugin(), // Transform LESS imports to inline CSS injection (build only)
            // In an agent build (BLOOM_UI_OUTDIR set) skip these side-effect plugins:
            // they exist to populate the shared output/browser for a running Bloom, are
            // irrelevant to a bundle-compile check, and skipping them keeps the isolated
            // build fast and guarantees it writes ONLY under the private tree.
            ...(isAgentBuild
                ? []
                : [
                      compilePugPlugin(), // Compile Pug templates to HTML during build
                      compileLessPlugin(), // Compile standalone LESS files to CSS during build
                      compileMarkdownPlugin(outputBrowserDir), // Compile Markdown files to HTML during build
                  ]),
            reportBuildErrorPlugin(),
            postBuildPlugin(outputBrowserDir), // Process manifest and create final bundles (build only)

            // STATIC FILE COPYING (BUILD ONLY)
            // vite-plugin-static-copy copies files from source to output directory
            // CRITICAL: These plugins must only run during build, not dev mode
            // In dev mode, scanning 525+ files causes 30+ second delays
            // Conditionally include these plugins only when command === 'build'
            ...(command === "build" && !isAgentBuild
                ? [
                      // structured: false = flatten directory structure (all files go to dest root)
                      // Copy files that need flattening (structured: false)

                      viteStaticCopy({
                          structured: false,
                          targets: [
                              // Copy jQuery (equivalent to gulpfile's jquery.min.js copy with prefix: 3)
                              {
                                  src: "node_modules/jquery/dist/jquery.min.js",
                                  dest: ".",
                              },
                              // Copy bloom-player dist files (equivalent to gulpfile's nodeFilesNeededInOutput with prefix: 1)
                              {
                                  src: "node_modules/bloom-player/dist/*",
                                  dest: "./bloom-player/dist/",
                              },
                              // Copy the ePUB previewer (Bloom's fork of R2D2BC, see
                              // Readium/ReadMe.txt) so Bloom serves it at /bloom/Readium/.
                              // scripts/dev.mjs stages the same files in dev.
                              {
                                  src: "node_modules/@d-i-t-a/reader/dist/*",
                                  dest: "./Readium/",
                              },
                              // Copy the AI Image Editor's prebuilt app (dist-app/) so Bloom
                              // serves it at /bloom/aiImageEditor/. Mirrors the dev-time
                              // staging in go.mjs/aiImageEditorBuild.mjs.
                              {
                                  src: "node_modules/bloom-ai-image-tools/dist-app/*",
                                  dest: "./aiImageEditor/",
                              },
                          ],
                      }),
                      // structured: true = preserve directory structure when copying
                      // Copy files preserving directory structure (structured: true)
                      viteStaticCopy({
                          structured: true,
                          targets: [
                              // Copy all files except certain extensions (equivalent to gulpfile's filesThatMightBeNeededInOutput)
                              {
                                  src: [
                                      "**/*.*",
                                      "!**/*.ts",
                                      "!**/*.tsx",
                                      "!**/*.pug",
                                      "!**/*.md",
                                      "!**/*.less",
                                      "!**/*.bat",
                                      "!**/node_modules/**/*.*",
                                      "!**/tsconfig.json",
                                      "!**/test-results/**/*",
                                      "!**/playwright-report/**/*",
                                      "!**/.playwright-artifacts-*/**/*",
                                  ],
                                  dest: ".",
                              },
                          ],
                      }),
                  ]
                : []),
        ],

        // DEV SERVER CONFIGURATION
        // Controls the local development server behavior
        server: {
            port: devServerPort,
            strictPort: true, // Fail if port is already in use (don't try other ports)
            hmr: {
                protocol: "ws",
                host: "localhost", // The host where your Vite server is running
                port: devServerPort,
                clientPort: devServerPort,
                overlay: true,
            },
            watch: {
                // When bloom-image-gallery is yarn-linked for local development, its files
                // live in node_modules but resolve to a real path outside it. Allow HMR
                // to watch them by exempting that package from the node_modules exclusion.
                ignored: (watchPath: string) => {
                    if (watchPath.includes("bloom-image-gallery")) return false;
                    return /node_modules/.test(watchPath);
                },
            },
        },

        // CSS PREPROCESSING
        css: {
            // Compile LESS on the main thread instead of in Vite's worker pool.
            //
            // In the pool, the worker blocks on Atomics.wait() while the main thread
            // resolves each @import for it, and gives up after ~5s if the main thread
            // looks idle, on the theory that the two have deadlocked. A busy CI machine
            // makes that guess wrong: the build dies with "[vite:css] [less] timed-out"
            // naming whichever .less file was in flight, which reads like a fault in that
            // file and isn't one.
            //
            // 0 means "no worker" (Vite treats max <= 0 as disabling the real worker), so
            // the watchdog does not exist and the error cannot occur. We lose preprocessor
            // parallelism, which is nearly free here: most of our LESS is compiled by the
            // compile-less plugin in closeBundle, not through this path.
            preprocessorMaxWorkers: 0,
        },

        // BUILD CONFIGURATION
        // Controls how Vite creates production bundles
        build: {
            outDir: outputBrowserDir, // Where to output built files (redirected by BLOOM_UI_OUTDIR for agent builds)
            sourcemap: true, // Generate .map files for debugging production code
            minify: false, // Keep code readable (set to 'esbuild' or 'terser' to minify)
            cssCodeSplit: true, // Generate separate CSS files (loaded dynamically by postBuildPlugin)
            manifest: true, // Generate manifest.json listing all build outputs
            target: "esnext", // Use latest JavaScript features (decorators, etc.)
            // Tell Vite's CommonJS plugin which exports comicaljs provides
            commonjsOptions: {
                include: [/node_modules/],
                transformMixedEsModules: true,
                // Explicitly declare named exports from CommonJS modules
                namedExports: {
                    comicaljs: [
                        "Bubble",
                        "Comical",
                        "BubbleSpec",
                        "BubbleSpecPattern",
                        "TailSpec",
                    ],
                },
            },

            // ROLLUP OPTIONS
            // Vite uses Rollup for production builds - these options configure Rollup
            rollupOptions: {
                input: entryPoints, // Which files to build (our entry points defined above)
                output: {
                    // File naming patterns for build outputs:
                    // [name] = the entry point key name (e.g., "editablePageBundle")
                    entryFileNames: "[name]-main.js", // Main entry files become X-main.js
                    chunkFileNames: "[name].js", // Shared code chunks
                    assetFileNames: "[name].[ext]", // CSS, images, etc.

                    // MANUAL CHUNKS
                    // Force certain modules into separate files instead of bundling with entries
                    // This prevents jQuery from being duplicated across bundles
                    // Prevent jQuery from being incorrectly re-exported from other modules
                    manualChunks: {
                        jquery: ["jquery"],
                        localizationManager: [
                            "lib/localizationManager/localizationManager",
                        ],
                    },
                },
            },
        },

        // ESBUILD CONFIGURATION
        // Vite uses esbuild for fast TypeScript transpilation
        esbuild: {
            tsconfigRaw: {
                compilerOptions: {
                    experimentalDecorators: true, // Enable @decorator syntax for MobX
                },
            },
        },

        // MODULE RESOLUTION CONFIGURATION
        // Controls how Vite finds and loads modules
        resolve: {
            // When bloom-image-gallery is yarn-linked for local development, follow the
            // symlink to its real path so Vite treats it as a first-party source file
            // rather than a node_modules package. This lets the react plugin transform it
            // and lets tsconfig.json in that repo supply jsxImportSource for emotion.
            preserveSymlinks: false,

            // DEDUPE: Prevent duplicate copies of these packages in bundles
            // If multiple dependencies use React, only include one copy
            dedupe: [
                "react",
                "react-dom",
                "@emotion/react",
                "@emotion/styled",
                "@mui/base",
                "@mui/material",
                "@mui/system",
                "@mui/utils",
                "@mui/private-theming",
            ],

            // ALIAS: Path shortcuts for imports
            // Instead of: import x from "../../../lib/errorHandler"
            // You can use: import x from "errorHandler"
            // This matches our webpack configuration
            alias: {
                "@": path.resolve(__dirname, "."), // @ = project root
                gameThemeEditor: gameThemeEditorSource,
                // Browser shims for Node built-ins used by some dependencies
                os: path.resolve(__dirname, "shims/os.ts"),
                // Module resolution paths to match webpack configuration
                errorHandler: path.resolve(__dirname, "lib/errorHandler.ts"),
                "jquery.hasAttr.js": path.resolve(
                    __dirname,
                    "bookEdit/js/jquery.hasAttr.js",
                ),
                "jquery.i18n.custom.ts": path.resolve(
                    __dirname,
                    "lib/jquery.i18n.custom.ts",
                ),
                "long-press/jquery.mousewheel.js": path.resolve(
                    __dirname,
                    "lib/long-press/jquery.mousewheel.js",
                ),
                "long-press/jquery.longpress.js": path.resolve(
                    __dirname,
                    "lib/long-press/jquery.longpress.js",
                ),
                "App.less": path.resolve(__dirname, "app/App.less"),
                // Local checkouts of our libraries when launched via `go.sh --with <name>`.
                ...linkedLibs,
            },
        },

        // VITEST CONFIGURATION
        // Vitest is Vite's test runner (replaces Karma + Jasmine)
        // See vitest.dev for full documentation
        test: {
            reporters: globalThis.process?.env?.TEAMCITY_VERSION
                ? ["default", "junit"]
                : ["default"],
            outputFile: "./bloombrowserui-test-results.xml",
            includeConsoleOutput: false,
            // Two projects, both run by `pnpm test`.
            projects: [
                {
                    extends: true,
                    test: {
                        name: "unit",
                        setupFiles: ["./vitest.setup.ts"], // Run this file before each test file
                        include: ["./**/*{test,spec,Spec}.{js,ts,jsx,tsx}"], // Which files are tests
                        // Uncomment to run only specific test files during development:
                        // include: ["./bookEdit/toolbox/talkingBook/audioRecordingSpec.ts"],
                        exclude: [
                            ...testExcludes,
                            "**/*.browser.spec.ts", // Run by the browser project below
                        ],
                        environment: "jsdom", // Use jsdom to simulate browser DOM in Node
                        environmentOptions: {
                            jsdom: {},
                        },
                    },
                },
                {
                    // Tests that need a real layout engine (scrollHeight, offsetTop, canvas
                    // pixels, ...), which jsdom doesn't have. They run in headless Edge, which
                    // is the engine behind WebView2 and is already installed on Windows.
                    // This project deliberately does not extend the rest of this config.
                    // The app's optimizeDeps and plugins stop Vite from pre-bundling the
                    // CommonJS dependencies a browser needs, and the jsdom setup file (which
                    // mocks canvas, innerText and more) would break real layout measurement.
                    // It does need these two, to find the game theme editor: without them Vite's
                    // dependency scan fails, so it reloads the page in the middle of the tests.
                    plugins: [resolveGameThemeEditorDeps],
                    resolve: {
                        alias: { gameThemeEditor: gameThemeEditorSource },
                    },
                    test: {
                        name: "browser",
                        setupFiles: ["./vitest.browser.setup.ts"],
                        include: ["./**/*.browser.spec.ts"],
                        exclude: testExcludes,
                        browser: {
                            enabled: true,
                            headless: true,
                            // Vitest's default API port, 63315, is inside the TCP ranges that
                            // Windows reserves once Hyper-V, WSL or WinNAT starts (see
                            // `netsh int ipv4 show excludedportrange protocol=tcp`). There the
                            // listen fails with EACCES, no browser test runs, and the summary
                            // still counts the unit tests as passed. Windows takes those
                            // reservations from its dynamic range (49152-65535), so use a port
                            // below it. `--browser.api.port` on the command line does not reach
                            // this inline project, so the port has to be set here.
                            api: { port: 41315 },
                            provider: playwright({
                                launchOptions: { channel: "msedge" },
                            }),
                            instances: [
                                {
                                    browser: "chromium",
                                },
                            ],
                        },
                    },
                },
            ],
            globals: false, // Don't inject global test functions (use imports instead)
            testTimeout: 30000, // 30 second timeout for async operations
            teardownTimeout: 10000, // 10s max for after-test cleanup; prevents hung workers from blocking the pool
            // Run each test file in a child process, not in a worker thread. With the threads
            // pool, every test file's worker thread is torn down in the vitest process itself,
            // and in Node 24 that teardown now and then crashes the whole process with an
            // access violation inside V8 (Heap::StartTearDown -> PagedSpaceBase::RefillFreeList
            // in a worker's Isolate::Deinit; BL-17117 has the dump). In a fork, such a crash can
            // only end that one child. A fork costs more to start than a thread: if workers
            // miss vitest's startup timeout ("Timeout starting forks runner") on a slow
            // machine, lower maxWorkers rather than going back to threads.
            pool: "forks",
            // Limit concurrent workers. The heavy transform cost of some test files
            // (notably PrepareAppStepper.spec.tsx with its deep MUI import chain) saturates
            // the CPU while workers are starting, causing other workers to miss the
            // hardcoded 5-second vitest startup timeout.
            maxWorkers: 4,
            sourcemap: true, // Enable source maps for debugging test code
            server: {
                deps: {
                    // Process bloom-table with Vite's resolver rather than handing it to
                    // Node's ESM loader. Its ESM build imports MUI by subpath
                    // (@mui/material/Divider and friends), and MUI 5 ships no "exports"
                    // map, so Node rejects those as unsupported directory imports and the
                    // whole test file fails to load. Vite resolves them via "main".
                    inline: ["bloom-table"],
                },
            },
        },

        // DEPENDENCY OPTIMIZATION
        // Controls how Vite pre-bundles dependencies for faster dev server startup
        optimizeDeps: {
            include: [
                "jquery", // Always pre-bundle jQuery
                "comicaljs", // Pre-bundle comicaljs (webpack UMD bundle needs processing)
                // bloom-table is excluded below, so Vite never scans its imports. Any of
                // these it imports that is not pre-bundled would be served raw, and the page
                // then fails to load (react/jsx-runtime is CommonJS; MUI's ESM files import
                // the CommonJS prop-types).
                "bloom-table > @mui/material/Divider",
                "bloom-table > @mui/material/IconButton",
                "bloom-table > @mui/material/ListItemIcon",
                "bloom-table > @mui/material/ListItemText",
                "bloom-table > @mui/material/MenuItem",
                "bloom-table > @mui/material/ToggleButton",
                "bloom-table > react",
                "bloom-table > react/jsx-runtime",
                "bloom-table > react-dom",
                "bloom-table > react-dom/client",
                // The game theme editor project lives outside BloomBrowserUI (../gameThemeEditor),
                // so Vite can't auto-resolve its bare deps from BloomBrowserUI/node_modules by
                // walking up from those files. Pre-bundling react-rnd here makes the bare id
                // resolvable from the editor's source regardless of its location.
                "react-rnd",
                "@emotion/cache",
            ],
            exclude: [
                "lib/localizationManager/localizationManager", // Don't pre-bundle this
                "bloom-image-gallery", // TypeScript source entry point — must go through Vite's transform pipeline, not esbuild pre-bundling
                // bloom-table comes from a committed-dist tag on GitHub, but a developer
                // working on the library pnpm-links a local build instead (see the note in
                // package.json). A pre-bundled copy would outlive that swap, so it is served
                // as is. A running dev server still keeps the copy it first transformed:
                // restart the whole go.sh stack to pick up a new build.
                "bloom-table",
            ],
            // Force Vite to treat comicaljs as having named exports even though it's CommonJS/UMD
            esbuildOptions: {
                plugins: [],
            },
        },

        // GLOBAL DEFINITIONS
        // Define global constants that get replaced at build time
        define: {
            global: "globalThis", // Polyfill for Node's "global" variable in browser
        },
    };
    // For more Vite configuration options, see: https://vitejs.dev/config/
});
