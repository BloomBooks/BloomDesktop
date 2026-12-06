/**
 * split_sentences.test.js
 *
 * Trying out the unit tests for javascript
 *
 * Created Apr 22, 2014 by Phil Hopper
 *
 */

//dump it in (how else to activate the jquery extensions it adds?)
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import "./synphony_lib";
import "./bloomSynphonyExtensions";
import _ from "underscore";
import { theOneLibSynphony, LanguageData } from "./synphony_lib";

describe("Splitting text into sentences", function () {
    beforeEach(function () {
        //
    });

    afterEach(function () {
        //
    });

    it("Split into sentences, get word count", function () {
        var inputText = "This is not sentence 2. \"This is 'sentence 2.'\"";
        var fragments = theOneLibSynphony.stringToSentences(inputText);
        var sentences = _.filter(fragments, function (frag) {
            return frag.isSentence;
        });
        expect(sentences[0].wordCount()).toBe(5);
        expect(sentences[1].wordCount()).toBe(4);
    });

    it("Split into sentences, get word count (space is sentence-separating)", function () {
        var extraPunctuationToTest = ["\\u0020", "\\U0020"];
        var inputText = "One Two Three";

        for (var i = 0; i < extraPunctuationToTest.length; i++) {
            theOneLibSynphony.setExtraSentencePunctuation(
                extraPunctuationToTest[i],
            );
            var fragments = theOneLibSynphony.stringToSentences(inputText);
            var sentences = _.filter(fragments, function (frag) {
                return frag.isSentence;
            });
            expect(sentences.length).toBe(3);
            expect(sentences[0].wordCount()).toBe(1);
            expect(sentences[1].wordCount()).toBe(1);
            expect(sentences[2].wordCount()).toBe(1);
        }

        // Reset it for the next test
        theOneLibSynphony.setExtraSentencePunctuation("");
    });

    it("Split into sentences, get word count, multiple unicode characters in extra sentence punctuation", function () {
        var extraPunctuationToTest = [
            "\\u2013\\u2014",
            "\\u2014\\u2013", // reversed order
            "\\u2013 \\u2014", // space-delimited
            "\\u2013\n\\u2014", // new line-delimited
            "\\U2013 \\u2014", // first upper "u"
            "\\u2013 \\U2014", // second upper "u"
            "\\U2013 \\U2014", // both upper "u"
            " \\U2013 \\U2014", // leading whitespace
            "\\U2013 \\U2014 ", // trailing whitespace
            "\\U2013  \\U2014", // extra whitespace
        ];
        var inputText =
            "This is a sentence— This is a second– This is a third.";

        for (var i = 0; i < extraPunctuationToTest.length; i++) {
            theOneLibSynphony.setExtraSentencePunctuation(
                extraPunctuationToTest[i],
            );
            var fragments = theOneLibSynphony.stringToSentences(inputText);
            var sentences = _.filter(fragments, function (frag) {
                return frag.isSentence;
            });
            expect(sentences.length).toBe(3);
            expect(sentences[0].wordCount()).toBe(4);
            expect(sentences[1].wordCount()).toBe(4);
            expect(sentences[2].wordCount()).toBe(4);
        }

        // Reset it for the next test
        theOneLibSynphony.setExtraSentencePunctuation("");
    });

    it("Split into sentences, get word count (space is sentence-separating) - Thai", function () {
        var extraPunctuationToTest = ["\\u0020", "\\U0020"];
        var inputText = "ฉัน​มี​ยุง​ใน​บ้าน ฉัน​มี​ยุง​ใน​บ้าน";

        for (var i = 0; i < extraPunctuationToTest.length; i++) {
            theOneLibSynphony.setExtraSentencePunctuation(
                extraPunctuationToTest[i],
            );
            var fragments = theOneLibSynphony.stringToSentences(inputText);
            var sentences = _.filter(fragments, function (frag) {
                return frag.isSentence;
            });
            expect(sentences.length).toBe(2);
            expect(sentences[0].wordCount()).toBe(5);
            expect(sentences[1].wordCount()).toBe(5);
        }

        // Reset it for the next test
        theOneLibSynphony.setExtraSentencePunctuation("");
    });

    it("Get total word count", function () {
        var inputText =
            'This is sentence 1. "This is \'sentence 2.\'" this is sentence.3. This is the 4th sentence! Is this the 5th sentence? Is "this" "sentence 6?"';
        var words = theOneLibSynphony.getWordsFromHtmlString(inputText);

        expect(words.length).toBe(25);
    });

    it("Get total word count of whitespace", function () {
        var inputText = " ";
        var words = theOneLibSynphony.getWordsFromHtmlString(inputText);

        expect(words.length).toBe(0);
    });

    it("Get unique word count", function () {
        var inputText =
            'This is sentence 1. "This is \'sentence 2.\'" this is sentence.3. This is the 4th sentence! Is this the 5th sentence? Is "this" "sentence 6?"';
        var words = theOneLibSynphony.getUniqueWordsFromHtmlString(inputText);

        expect(words.length).toBe(10);
    });

    it("Tag around sentence", function () {
        var inputText =
            'This is sentence 1. <span class="test">This is sentence 2.</span> This is sentence 3.';
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(5);
        expect(fragments[0].text).toBe("This is sentence 1.");
        expect(fragments[1].text).toBe(" ");
        expect(fragments[2].text).toBe(
            '<span class="test">This is sentence 2.</span>',
        );
        expect(fragments[3].text).toBe(" ");
        expect(fragments[4].text).toBe("This is sentence 3.");
    });

    it("multi-sentence tags", function () {
        const inputText =
            'This is <span class="test">sentence <em>1. This is sentence 2. This is</em> sentence</span> 3.';
        const fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(5);
        expect(fragments[0].text).toBe(
            'This is <span class="test">sentence <em>1.</em></span>',
        );
        expect(fragments[1].text).toBe('<span class="test"><em> </em></span>');
        expect(fragments[2].text).toBe(
            '<span class="test"><em>This is sentence 2.</em></span>',
        );
        expect(fragments[3].text).toBe('<span class="test"><em> </em></span>');
        expect(fragments[4].text).toBe(
            '<span class="test"><em>This is</em> sentence</span> 3.',
        );
    });

    it(" Tags close in empty segment", function () {
        const inputText =
            'This is <span class="test">sentence <em>1. This is sentence 2|</em></span>';
        const fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(3);
        expect(fragments[0].text).toBe(
            'This is <span class="test">sentence <em>1.</em></span>',
        );
        expect(fragments[1].text).toBe('<span class="test"><em> </em></span>');
        expect(fragments[2].text).toBe(
            '<span class="test"><em>This is sentence 2|</em></span>',
        );
    });

    it("Tag between sentences", function () {
        var inputText =
            'This is sentence 1.<span class="test"> </span>This is sentence 2. This is sentence 3.';
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(5);
        expect(fragments[0].text).toBe("This is sentence 1.");
        expect(fragments[1].text).toBe('<span class="test"> </span>');
        expect(fragments[2].text).toBe("This is sentence 2.");
        expect(fragments[3].text).toBe(" ");
        expect(fragments[4].text).toBe("This is sentence 3.");
    });

    it("Tag between sentences extra space", function () {
        var inputText =
            'This is sentence 1. <span class="test"> </span> This is sentence 2. This is sentence 3.';
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(5);
        expect(fragments[0].text).toBe("This is sentence 1.");
        expect(fragments[1].text).toBe(" ");
        expect(fragments[2].text).toBe(
            '<span class="test"> </span> This is sentence 2.',
        );
        expect(fragments[3].text).toBe(" ");
        expect(fragments[4].text).toBe("This is sentence 3.");
    });

    it("Nbsp between sentences extra space", function () {
        var inputText = "This is sentence 1.&nbsp; This is sentence 2.";
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(3);
        expect(fragments[0].text).toBe("This is sentence 1.");
        expect(fragments[1].text).toBe("&nbsp; ");
        expect(fragments[2].text).toBe("This is sentence 2.");
    });
    it("Zwsp between sentences extra space", function () {
        var inputText = "This is sentence 1.\u200B \u200B This is sentence 2.";
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(3);
        expect(fragments[0].text).toBe("This is sentence 1.");
        expect(fragments[1].text).toBe("\u200B \u200B ");
        expect(fragments[2].text).toBe("This is sentence 2.");
    });
    it("Zwsp only between sentence punc and capital does not break", function () {
        var inputText = "This is sentence 1.\u200BThis is sentence 1 part 2.";
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(1);
        expect(fragments[0].text).toBe(
            "This is sentence 1.\u200BThis is sentence 1 part 2.",
        );
    });

    it("Empty tag between sentences", function () {
        var inputText =
            'This is sentence 1.<span class="test"></span>This is sentence 2. This is sentence 3.';
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(5);
        expect(fragments[0].text).toBe("This is sentence 1.");
        expect(fragments[1].text).toBe('<span class="test"></span>');
        expect(fragments[2].text).toBe("This is sentence 2.");
        expect(fragments[3].text).toBe(" ");
        expect(fragments[4].text).toBe("This is sentence 3.");
    });

    it("Self-closing tag between sentences", function () {
        var inputText =
            'This is sentence 1.<img src="" title="test" />This is sentence 2. This is sentence 3.';
        var fragments = theOneLibSynphony.stringToSentences(inputText);

        expect(fragments.length).toBe(5);
        expect(fragments[0].text).toBe("This is sentence 1.");
        expect(fragments[1].text).toBe('<img src="" title="test" />');
        expect(fragments[2].text).toBe("This is sentence 2.");
        expect(fragments[3].text).toBe(" ");
        expect(fragments[4].text).toBe("This is sentence 3.");
    });

    it("Break tag between sentences", function () {
        var input =
            "This is sentence 1.<br>This is sentence 2.<br />\r\nThis is sentence 3.<br/>This is sentence 4.<br></br>This is sentence 5.";
        var expected =
            "This is sentence 1.<br />This is sentence 2.<br />\r\nThis is sentence 3.<br />This is sentence 4.<br />This is sentence 5.";
        var fragments = theOneLibSynphony.stringToSentences(input);

        var output = "";

        for (var i = 0; i < fragments.length; i++) {
            var fragment = fragments[i];
            output += fragment.text;
        }

        expect(output).toBe(expected);
    });

    it("Split word arrays into graphemes", function () {
        var cumulativeWords = ["one", "two", "three"];
        var focusWords = ["four", "five", "six"];

        var graphemes = _.uniq(
            _.union(cumulativeWords, focusWords).join("").split(""),
        );
        console.log(graphemes);
        expect(graphemes.length).toBe(13);
    });

    it("Two consecutive sentences wrapped", function () {
        //
    });

    it("Two sentences wrapped with one tag", function () {
        //
    });

    it("Recognize sentence ending quotation marks", function () {
        var input =
            "\"This is a test.\" 'This is a test.' «This is a test.» “This is a test.” „This is a test.‟ ‘This is a test.’ ’This is a test.‘ (So is this.)";
        var fragments = theOneLibSynphony.stringToSentences(input);
        expect(fragments.length).toBe(15);
        expect(fragments[0].text).toBe('"This is a test."');
        expect(fragments[1].text).toBe(" ");
        expect(fragments[2].text).toBe("'This is a test.'");
        expect(fragments[3].text).toBe(" ");
        expect(fragments[4].text).toBe("«This is a test.»");
        expect(fragments[5].text).toBe(" ");
        expect(fragments[6].text).toBe("“This is a test.”");
        expect(fragments[7].text).toBe(" ");
        // The Unicode standard explicitly says that both Pi (opening quote characters) and
        // Pf (closing quote characters) can serve as Pe (sentence closing characters).
        expect(fragments[8].text).toBe("„This is a test.‟"); // https://issues.bloomlibrary.org/youtrack/issue/BL-5063
        expect(fragments[9].text).toBe(" ");
        expect(fragments[10].text).toBe("‘This is a test.’"); // Pi to open, Pf to close.
        expect(fragments[11].text).toBe(" ");
        expect(fragments[12].text).toBe("’This is a test.‘"); // Pf to open, Pi to close.
        expect(fragments[13].text).toBe(" ");
        expect(fragments[14].text).toBe("(So is this.)"); // okay, parentheses aren't usually quotation marks...
    });

    it("Split into sentences, nbsp between sentence-ending punct and other punct puts other punct in previous", function () {
        var inputText = "« Et toi&nbsp;?&nbsp;»&nbsp;' What next?";
        var fragments = theOneLibSynphony.stringToSentences(inputText);
        var sentences = _.filter(fragments, function (frag) {
            return frag.isSentence;
        });
        expect(sentences[0].text).toBe("« Et toi&nbsp;?&nbsp;»&nbsp;'");
        expect(sentences[1].text).toBe("What next?");
    });
    // The two tests around this one use the "&nbsp;" entity and the narrow NBSP. A caller that
    // passes plain text rather than HTML - the reader tools' visible-text snapshot, or anything
    // that went through visibleTextOfHtmlString, which decodes entities - has the real
    // NO-BREAK SPACE character instead, and it has to behave the same way. It used not to, so
    // the closing guillemet ended up starting the next sentence.
    it("Split into sentences, real NO-BREAK SPACE between sentence-ending punct and other punct puts other punct in previous", function () {
        var inputText = "« Et toi\u00A0?\u00A0»\u00A0' What next?";
        var fragments = theOneLibSynphony.stringToSentences(inputText);
        var sentences = _.filter(fragments, function (frag) {
            return frag.isSentence;
        });
        expect(sentences[0].text).toBe("« Et toi\u00A0?\u00A0»\u00A0'");
        expect(sentences[1].text).toBe("What next?");
    });
    it("Split into sentences, narrow NBSP between sentence-ending punct and other punct puts other punct in previous", function () {
        var inputText = "« Et toi\u202F?\u202F»\u202F'\u202F What next?";
        var fragments = theOneLibSynphony.stringToSentences(inputText);
        var sentences = _.filter(fragments, function (frag) {
            return frag.isSentence;
        });
        expect(sentences[0].text).toBe("« Et toi\u202F?\u202F»\u202F'");
        expect(sentences[1].text).toBe("What next?");
    });

    it('Split into "sentences" with phrase markers interspersed', function () {
        var inputText =
            "This is a test| of splitting with phrase markers.  Another sentence, |another test!";
        var fragments = theOneLibSynphony.stringToSentences(inputText);
        expect(fragments.length).toBe(6);
        expect(fragments[0].text).toBe("This is a test|");
        expect(fragments[1].text).toBe(" ");
        expect(fragments[2].text).toBe("of splitting with phrase markers.");
        expect(fragments[3].text).toBe("  ");
        expect(fragments[4].text).toBe("Another sentence, |");
        expect(fragments[5].text).toBe("another test!");
    });

    // BL-17348: when formatting runs across a "|", the space after it must still
    // become the interphrase fragment, as it does for unformatted text (BL-10569).
    it.each([
        [
            "a span that covers the phrase marker",
            '<span class="test">This is a test| of splitting.</span>',
        ],
        [
            "the card's example of formatting that continues across the marker",
            'Two <strong>swam <span style="color:#ff1616;">far</span></strong><span style="color:#ff1616;"> | away.</span> Three.',
        ],
    ])(
        "keeps the space after a phrase marker out of the next phrase with %s",
        (_description, inputText) => {
            const fragments = theOneLibSynphony.stringToSentences(inputText);
            const withoutMarkup = (html) => html.replace(/<[^>]*>/g, "");
            const markerIndex = fragments.findIndex((f) =>
                withoutMarkup(f.text).endsWith("|"),
            );
            expect(markerIndex).toBeGreaterThanOrEqual(0);
            const afterMarker = fragments
                .slice(markerIndex + 1)
                .filter((f) => withoutMarkup(f.text) !== "");
            expect(afterMarker[0].isSpace).toBe(true);
            expect(withoutMarkup(afterMarker[0].text)).toBe(" ");
            expect(afterMarker[1].isSentence).toBe(true);
            expect(withoutMarkup(afterMarker[1].text)).toMatch(/^\S/);
        },
    );
});
