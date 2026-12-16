import { describe, it, expect } from "vitest";
import { createCssInjector } from "../cssInjector.mjs";

// The injector is shipped as source text, so the tests run that text rather than the
// module's own function.
function getInjectedStripFunction(): (css: string) => string {
    return new Function(
        `${createCssInjector()}\nreturn stripCssSourceMapComments;`,
    )() as (css: string) => string;
}

describe("the injected stripCssSourceMapComments", () => {
    it("keeps the rules that share a line with a source-map comment", () => {
        // This is how Vite inlines a minified library stylesheet that a .less file
        // @imports (SubjectChooser.less and react-dropdown-tree-select's styles.css):
        // the library's rules, its source-map comment and the next rule on one line.
        const css =
            '.react-dropdown-tree-select .toggle.collapsed:after{content:"+"}/*# sourceMappingURL=styles.css.map*/.subjectChooser {\n  padding: 0 0 !important;\n}';
        expect(css).toContain("sourceMappingURL=");

        const result = getInjectedStripFunction()(css);

        expect(result).toBe(
            '.react-dropdown-tree-select .toggle.collapsed:after{content:"+"}.subjectChooser {\n  padding: 0 0 !important;\n}',
        );
    });

    it("removes a source-map comment on its own line", () => {
        const css = ".a { color: red; }\n/*# sourceMappingURL=a.css.map */\n";

        const result = getInjectedStripFunction()(css);

        expect(result).not.toContain("sourceMappingURL");
        expect(result).toContain(".a { color: red; }");
    });

    it("leaves CSS without a source-map comment unchanged", () => {
        const css =
            ".a { color: red; }\n/* an ordinary comment */\n.b { color: blue; }";

        expect(getInjectedStripFunction()(css)).toBe(css);
    });
});
