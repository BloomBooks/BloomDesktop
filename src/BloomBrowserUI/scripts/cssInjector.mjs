// The code that the build's transform-less-imports plugin (vite.config.mts) adds to each
// module that imports a .less file: it puts the compiled CSS into the page as a <style>.
// The functions below are not called here; createCssInjector ships their source.

/* global window, document */

/**
 * Removes source-map comments from CSS that is injected as a <style>, since the map they
 * name is not served next to the page. Only the comment goes: when Vite inlines a minified
 * stylesheet that a .less file @imports, the stylesheet's rules, its comment and the next
 * rule share one line.
 * @param {string} cssContent
 * @returns {string}
 */
function stripCssSourceMapComments(cssContent) {
    return cssContent.replace(/\/\*#\s*sourceMappingURL=[^*]*\*\//g, "");
}

/**
 * Adds cssContent to the page as a <style> whose data-source attribute names where it came
 * from.
 * @param {string} cssContent
 * @param {string} source
 */
function injectCss(cssContent, source) {
    if (typeof window !== "undefined" && window.document) {
        const style = document.createElement("style");
        style.setAttribute("data-source", source || "inline");
        style.textContent = stripCssSourceMapComments(cssContent);
        document.head.appendChild(style);
    }
}

/**
 * Returns the source of the functions that the injected code calls:
 * stripCssSourceMapComments and injectCss(cssContent, source).
 * @returns {string}
 */
export function createCssInjector() {
    return `
${stripCssSourceMapComments.toString()}

${injectCss.toString()}`;
}
