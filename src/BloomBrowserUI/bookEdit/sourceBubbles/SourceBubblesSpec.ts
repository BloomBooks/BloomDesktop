/// <reference path="./BloomSourceBubbles.tsx" />
///<reference path="../../typings/bundledFromTSC.d.ts"/>
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import $ from "jquery";
import BloomSourceBubbles from "./BloomSourceBubbles";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";
import bloomQtipUtils from "../js/bloomQtipUtils";

describe("SourceBubbles", () => {
    // reset fixture
    beforeEach(() => {
        $("body").html("");
        // Clear the in-session most-recently-viewed source languages so tests don't leak
        // state into each other (see recordSourceLangViewed / BL-14330).
        (BloomSourceBubbles as any).recentlyViewedSourceLangs = [];
    });
    afterEach(() => {
        vi.restoreAllMocks();
        $("body").html("");
    });
    it("Run MakeSourceTextDivForGroup with pre-defined settings", () => {
        // TODO: Testing is a bit hampered by not being able (currently) to put test values
        // into the cSharpDependencyInjector version of GetSettings(). Someday it might
        // be worth modifying that file so that tests can setup their own values for:

        // defaultSourceLanguage ('en' in tests; also marked vernacular)
        // currentCollectionLanguage2 ('tpi' in tests)
        // currentCollectionLanguage3 ('fr' in tests)

        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                "   <div class='bloom-editable' lang='es'>  Spanish   text  </div>",
                "   <div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en'>English text</div>",
                "   <div class='bloom-editable' lang='fr'>French&nbsp;&nbsp; &nbsp; text</div>",
                "   <div class='bloom-editable' lang='tpi'><p>Tok Pisin text</p></div>",
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);
        const result = BloomSourceBubbles.MakeSourceTextDivForGroup(
            $("body").find("#testTarget")[0],
        );

        // English in test is vernacular, so no tab for it
        // Tok Pisin tab gets moved to first place, since it is currentCollectionLanguage2
        // French is second, since it is currentCollectionLanguage3
        // So result should contain:
        // <nav>
        //   <ul>
        //     <li id='tpi'><a class="sourceTextTab" href="#tpi">Tok Pisin</a></li>
        //     <li id='fr'><a class="sourceTextTab" href="#fr">français</a></li>
        //     <li id='es'><a class=\"sourceTextTab\" href=\"#es\">español</a></li>
        //   </ul>
        // </nav>
        // <div class='bloom-editable' lang='es'>Spanish text</div> (order not important here)
        // <div class='bloom-editable' lang='fr'>French text</div>
        // <div class='bloom-editable' lang='tpi'>Tok Pisin text</div>
        const listItems = result.find("nav ul li");
        expect(listItems.length).toBe(3);
        expect(listItems.first().html()).toBe(
            '<a class="sourceTextTab" href="#tpi">Tok Pisin</a>',
        );
        expect(result.find("li#fr").html()).toBe(
            '<a class="sourceTextTab" href="#fr">français</a>',
        );
        expect(listItems.last().html()).toBe(
            '<a class="sourceTextTab" href="#es">español</a>',
        );
        expect(result.find("div.source-text").length).toBe(3);
        expect(
            result.find("div.source-text[lang=es]")[0].childNodes[0]
                .textContent,
        ).toBe(" Spanish text ");
        expect(
            result.find("div.source-text[lang=fr]")[0].childNodes[0]
                .textContent,
        ).toBe("French text");
        expect(
            result.find("div.source-text[lang=tpi]")[0].childNodes[0]
                .textContent,
        ).toBe("Tok Pisin text");
    });

    it("Run MakeSourceTextDivForGroup with pre-defined settings including defaultSourceLanguage2", () => {
        // Test tab ordering with both defaultSourceLanguage and defaultSourceLanguage2
        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                "   <div class='bloom-editable' lang='es'>Spanish text</div>",
                "   <div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en'>English text</div>",
                "   <div class='bloom-editable' lang='fr'>French text</div>",
                "   <div class='bloom-editable' lang='tpi'>Tok Pisin text</div>",
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);

        // Mock GetSettings() to return both source languages
        // Original test already assumes defaultSourceLanguage = 'en'
        // Here we'll pretend 'fr' was the second most recently used source language
        const oldGetSettings = (window as any).GetSettings;
        (window as any).GetSettings = () => ({
            defaultSourceLanguage: "en",
            defaultSourceLanguage2: "fr",
            currentCollectionLanguage2: "tpi",
            currentCollectionLanguage3: null,
        });

        const result = BloomSourceBubbles.MakeSourceTextDivForGroup(
            $("body").find("#testTarget")[0],
        );

        // Restore original GetSettings
        (window as any).GetSettings = oldGetSettings;

        // English is vernacular so no tab, French should be first since it's defaultSourceLanguage2,
        // Tok Pisin second since it's currentCollectionLanguage2, Spanish last alphabetically
        const listItems = result.find("nav ul li");
        expect(listItems.length).toBe(3);
        expect(listItems[0].getAttribute("id")).toBe("fr");
        expect(listItems[1].getAttribute("id")).toBe("tpi");
        expect(listItems[2].getAttribute("id")).toBe("es");
    });

    it("in-session recordSourceLangViewed takes precedence over injected settings (BL-14330)", () => {
        // Reproduces the BL-14330 regression: choosing tabs during an editing session must reorder
        // the tabs even though GetSettings() still returns the languages injected at page load.
        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                "   <div class='bloom-editable' lang='es'>Spanish text</div>",
                "   <div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en'>English text</div>",
                "   <div class='bloom-editable' lang='fr'>French text</div>",
                "   <div class='bloom-editable' lang='tpi'>Tok Pisin text</div>",
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);

        // Injected (page-load) settings: without any in-session selection this would order fr, tpi, es
        // (exactly the "including defaultSourceLanguage2" test above).
        const oldGetSettings = (window as any).GetSettings;
        (window as any).GetSettings = () => ({
            defaultSourceLanguage: "en",
            defaultSourceLanguage2: "fr",
            currentCollectionLanguage2: "tpi",
            currentCollectionLanguage3: null,
        });

        // Sanity check: nothing recorded yet, so the injected-settings order applies.
        const before = BloomSourceBubbles.MakeSourceTextDivForGroup(
            $("body").find("#testTarget")[0],
        );
        const beforeItems = before.find("nav ul li");
        expect(beforeItems[0].getAttribute("id")).toBe("fr");
        expect(beforeItems[1].getAttribute("id")).toBe("tpi");

        // Now simulate the user viewing 'es' then 'tpi' during the session.
        BloomSourceBubbles.recordSourceLangViewed("es");
        BloomSourceBubbles.recordSourceLangViewed("tpi");

        const result = BloomSourceBubbles.MakeSourceTextDivForGroup(
            $("body").find("#testTarget")[0],
        );

        // Restore original GetSettings
        (window as any).GetSettings = oldGetSettings;

        // The most-recently-viewed languages (tpi, then es) now come first, ahead of the
        // injected defaultSourceLanguage2 ('fr'), which drops to last.
        const listItems = result.find("nav ul li");
        expect(listItems.length).toBe(3);
        expect(listItems[0].getAttribute("id")).toBe("tpi");
        expect(listItems[1].getAttribute("id")).toBe("es");
        expect(listItems[2].getAttribute("id")).toBe("fr");
    });

    it("recordSourceLangViewed keeps only the two most-recent, mirroring the server (BL-14330)", () => {
        // The server persists exactly two slots (LastSourceLanguageViewed/Viewed2); the in-session
        // list must match, so it never grows past two and the oldest is evicted.
        BloomSourceBubbles.recordSourceLangViewed("es");
        BloomSourceBubbles.recordSourceLangViewed("fr");
        expect((BloomSourceBubbles as any).recentlyViewedSourceLangs).toEqual([
            "fr",
            "es",
        ]);
        // A third distinct selection drops the oldest ('es'), leaving the two most recent.
        BloomSourceBubbles.recordSourceLangViewed("tpi");
        expect((BloomSourceBubbles as any).recentlyViewedSourceLangs).toEqual([
            "tpi",
            "fr",
        ]);
        // Re-viewing the current front is a no-op (no duplicate, no reorder).
        BloomSourceBubbles.recordSourceLangViewed("tpi");
        expect((BloomSourceBubbles as any).recentlyViewedSourceLangs).toEqual([
            "tpi",
            "fr",
        ]);
    });

    // Inline (Word-style) images live inside each bloom-editable, so they are also inside the
    // copy that becomes the source bubble. They must not show up in the bubble, which is for
    // reading another language's text, and the picture is the same in every language anyway.
    // No code removes them on purpose. MakeSourceTextDivForGroup removes every div for which
    // hasNoText is true, and the wrapper div has no text, so it goes and takes the img with it.
    // This test makes sure that keeps happening.
    it("MakeSourceTextDivForGroup drops inline images from the bubble", () => {
        const inlineImage =
            "<div class='bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval' contenteditable='false'><img src='flower.jpg'/></div>";
        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                `   <div class='bloom-editable' lang='es'>${inlineImage}<p>Spanish text</p></div>`,
                `   <div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en'>${inlineImage}<p>English text</p></div>`,
                `   <div class='bloom-editable' lang='tpi'>${inlineImage}<p>Tok Pisin text</p></div>`,
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);
        // Sanity check: the images are in the group we are about to copy.
        expect($("#testTarget img").length).toBe(3);

        const result = BloomSourceBubbles.MakeSourceTextDivForGroup(
            $("body").find("#testTarget")[0],
        );

        // The bubble still has the source languages...
        expect(result.find("div.source-text").length).toBe(2);
        expect(result.find("div.source-text[lang=es]").text().trim()).toBe(
            "Spanish text",
        );
        // ...but no trace of the image.
        expect(result.find("img").length).toBe(0);
        expect(result.find(".bloom-inlineImage").length).toBe(0);
    });

    // BL-17156: see languageName.ts.
    describe("the tab of an AI translation", () => {
        const aiTag = "tum-x-senga-x-ai-alpha2";

        // The tab that MakeSourceTextDivForGroup makes for an AI translation stored as
        // `storedName`, in a group that also holds `otherBoxes`.
        function aiTabFor(storedName: string, otherBoxes = ""): JQuery {
            $("body").append(
                "<div id='testTarget' class='bloom-translationGroup'>" +
                    "<div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en'>English text</div>" +
                    `<div class='bloom-editable' lang='${aiTag}' data-languagetipcontent='${storedName}'>AI text</div>` +
                    otherBoxes +
                    "</div>",
            );
            const result = BloomSourceBubbles.MakeSourceTextDivForGroup(
                $("body").find("#testTarget")[0],
            );
            const tab = result.find(`li[id='${aiTag}'] a`);
            // Sanity check: the tab is there.
            expect(tab.length).toBe(1);
            return tab;
        }

        it("is named by its stored name", () => {
            vi.spyOn(
                theOneLocalizationManager,
                "getLanguageName",
            ).mockImplementation((langTag: string) =>
                langTag === aiTag ? "Tumbuka" : "français",
            );

            const tab = aiTabFor(
                "✨ Senga",
                "<div class='bloom-editable' lang='fr' data-languagetipcontent='Tumbuka'>French text</div>",
            );

            expect(tab.text()).toBe("✨ Senga");
            // An ordinary language is still named by the lookup, whatever its box has stored.
            expect($("li#fr a", tab.closest("nav")).text()).toBe("français");
        });

        // The stored name comes from the book, so markup in it must show as text.
        it("shows markup in its stored name as text", () => {
            const tab = aiTabFor("<b>Senga</b>");

            expect(tab.find("b").length).toBe(0);
            expect(tab.text()).toBe("<b>Senga</b>");
        });
    });

    it("Run CreateDropdownIfNecessary with pre-defined settings", () => {
        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                "   <nav>",
                "     <ul>",
                "       <li id='tpi'><a class='sourceTextTab' href='#tpi'>Tok Pisin</a></li>",
                "       <li id='fr'><a class='sourceTextTab' href='#fr'>français</a></li>",
                "       <li id='es'><a class='sourceTextTab' href='#es'>español</a></li>",
                "    </ul>",
                "   </nav>",
                "   <div class='source-text' lang='es'>Spanish text</div>",
                "   <div class='source-text' lang='fr'>French text</div>",
                "   <div class='source-text' lang='tpi'>Tok Pisin text</div>",
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);
        const result = BloomSourceBubbles.CreateDropdownIfNecessary(
            $("body").find("#testTarget"),
        );
        // result should contain:
        // <nav>
        //   <ul>
        //     <li id='tpi'><a class="sourceTextTab" href="#tpi">Tok Pisin</a></li>
        //     <li id='fr'><a class="sourceTextTab" href="#fr">français</a></li>
        //     <li class='dropdown-menu'>
        //       <div>1</div>
        //       <ul class='dropdown-list'>
        //         <li lang='es'><a class="sourceTextTab" href="#es">español</a></li>
        //       </ul>
        //     </li>
        //   </ul>
        // </nav>
        // <div class='bloom-editable' lang='es'>Spanish text</div> (order not important here)
        // <div class='bloom-editable' lang='fr'>French text</div>
        // <div class='bloom-editable' lang='tpi'>Tok Pisin text</div>
        const listItems = result.find("nav > ul > li");
        expect(listItems.length).toBe(3);
        expect(listItems.first().html()).toBe(
            '<a class="sourceTextTab" href="#tpi">Tok Pisin</a>',
        );
        const frenchTab = result.find("li#fr");
        expect(frenchTab.html()).toBe(
            '<a class="sourceTextTab" href="#fr">français</a>',
        );
        const dropdown = listItems.last();
        expect(dropdown.hasClass("dropdown-menu")).toBe(true);
        const dropItems = dropdown.find("ul li");
        expect(dropItems.length).toBe(1);
        expect(dropItems.first().html()).toBe(
            '<a class="sourceTextTab" href="#es">español</a>',
        );
        const dropChildren = dropdown.children();
        expect(dropChildren.length).toBe(2); // including div holding number and ul holding dropdown items
        const topLevelDivs = $("#testTarget > div");
        expect(topLevelDivs.length).toBe(3);
    });

    it("CreateDropdownIfNecessary doesn't if doesn't need to", () => {
        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                "   <nav>",
                "     <ul>",
                "       <li id='tpi'><a class='sourceTextTab' href='#tpi'>Tok Pisin</a></li>",
                "       <li id='fr'><a class='sourceTextTab' href='#fr'>français</a></li>",
                "    </ul>",
                "   </nav>",
                "   <div class='source-text' lang='fr'>French text</div>",
                "   <div class='source-text' lang='tpi'>Tok Pisin text</div>",
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);
        const result = BloomSourceBubbles.CreateDropdownIfNecessary(
            $("body").find("#testTarget"),
        );
        const listItems = result.find("nav > ul > li");
        expect(listItems.length).toBe(2); // this is why we don't need a dropdown
        expect(listItems.first().html()).toBe(
            '<a class="sourceTextTab" href="#tpi">Tok Pisin</a>',
        );
        const frenchTab = listItems.last();
        expect(frenchTab.html()).toBe(
            '<a class="sourceTextTab" href="#fr">français</a>',
        );
        const srcTexts = result.find(".source-text");
        expect(srcTexts.length).toBe(2);
    });

    it("MakeSourceTextDivForGroup handles missing defaultSourceLanguage2 content", () => {
        // Test when defaultSourceLanguage2 refers to a language not in the group
        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                "   <div class='bloom-editable' lang='es'>Spanish text</div>",
                "   <div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en'>English text</div>",
                "   <div class='bloom-editable' lang='tpi'>Tok Pisin text</div>",
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);

        const oldGetSettings = (window as any).GetSettings;
        (window as any).GetSettings = () => ({
            defaultSourceLanguage: "en",
            defaultSourceLanguage2: "fr", // fr content doesn't exist in the group
            currentCollectionLanguage2: "tpi",
            currentCollectionLanguage3: null,
        });

        const result = BloomSourceBubbles.MakeSourceTextDivForGroup(
            $("body").find("#testTarget")[0],
        );

        // Restore original GetSettings
        (window as any).GetSettings = oldGetSettings;

        // Should just ignore the missing fr and continue with normal ordering
        const listItems = result.find("nav ul li");
        expect(listItems.length).toBe(2);
        expect(listItems[0].getAttribute("id")).toBe("tpi"); // collection lang 2
        expect(listItems[1].getAttribute("id")).toBe("es"); // alphabetical
    });

    it("MakeSourceTextDivForGroup handles when defaultSourceLanguage2 equals defaultSourceLanguage", () => {
        const testHtml = $(
            [
                "<div id='testTarget' class='bloom-translationGroup'>",
                "   <div class='bloom-editable' lang='es'>Spanish text</div>",
                "   <div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en'>English text</div>",
                "   <div class='bloom-editable' lang='fr'>French text</div>",
                "   <div class='bloom-editable' lang='tpi'>Tok Pisin text</div>",
                "</div>",
            ].join("\n"),
        );
        $("body").append(testHtml);

        const oldGetSettings = (window as any).GetSettings;
        (window as any).GetSettings = () => ({
            defaultSourceLanguage: "fr",
            defaultSourceLanguage2: "fr", // Same as defaultSourceLanguage
            currentCollectionLanguage2: "tpi",
            currentCollectionLanguage3: null,
        });

        const result = BloomSourceBubbles.MakeSourceTextDivForGroup(
            $("body").find("#testTarget")[0],
        );

        // Restore original GetSettings
        (window as any).GetSettings = oldGetSettings;

        // fr should only appear once
        const listItems = result.find("nav ul li");
        expect(listItems.length).toBe(3);
        expect(listItems[0].getAttribute("id")).toBe("fr"); // first source lang
        expect(listItems[1].getAttribute("id")).toBe("tpi"); // collection lang 2
        expect(listItems[2].getAttribute("id")).toBe("es"); // alphabetical
    });

    describe("a bubble that might overlap its neighbours", () => {
        const jqueryPlugins = $.fn as unknown as Record<string, unknown>;
        let qtipWas: unknown;
        let qtip: ReturnType<typeof vi.fn>;

        beforeEach(() => {
            qtipWas = jqueryPlugins.qtip;
            qtip = vi.fn();
            jqueryPlugins.qtip = qtip;
            vi.spyOn(
                bloomQtipUtils,
                "mightCauseHorizontallyOverlappingBubbles",
            ).mockReturnValue(true);
            $("body").append(
                [
                    "<div id='testTarget' class='bloom-translationGroup'>",
                    "   <div class='bloom-editable' lang='es'>Spanish text</div>",
                    "   <div class='bloom-editable bloom-content1 bloom-visibility-code-on' lang='en' tabindex='0'>English text</div>",
                    "</div>",
                    "<div id='elsewhere' tabindex='0'></div>",
                ].join("\n"),
            );
        });
        afterEach(() => {
            jqueryPlugins.qtip = qtipWas;
        });

        // Makes the group's source bubble, and returns what Bloom told qtip about showing it.
        function makeBubbleAndGetShowOptions(): {
            event: string;
            ready: boolean;
        } {
            const group = document.getElementById("testTarget")!;
            BloomSourceBubbles.MakeSourceBubblesIntoQtips(
                group,
                BloomSourceBubbles.MakeSourceTextDivForGroup(group),
            );
            expect(qtip).toHaveBeenCalledTimes(1);
            return qtip.mock.calls[0][0].show;
        }

        it("waits for the focus to arrive in its group", () => {
            document.getElementById("elsewhere")!.focus();

            const show = makeBubbleAndGetShowOptions();

            expect(show.event).toBe("focusin");
            expect(show.ready).toBe(false);
        });

        it("shows as it is made when its group already has the focus", () => {
            const box = document.querySelector<HTMLElement>(
                "#testTarget .bloom-content1",
            )!;
            box.focus();
            // sanity check: the focus is in the group
            expect(document.activeElement).toBe(box);

            const show = makeBubbleAndGetShowOptions();

            expect(show.event).toBe("focusin");
            expect(show.ready).toBe(true);
        });
    });
});
