import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getBloomLocalFileUrl } from "../../utils/bloomApi";
import { describeAnswer, describeProblem } from "./AiChatMessage";
import {
    IAiChatCheckBox,
    IAiChatChoice,
    IAiChatConversation,
    IAiChatMessage,
    readChecked,
    readChoosing,
    splitIntoParts,
} from "./aiChatConversation";
import { renderMarkdown } from "./aiChatMarkdown";

// Writes a chat down as one web page that needs no other file, for the person to keep or send. It shows what the panel does,
// but on white and without the buttons.
//
// The AI can have words from anywhere in the chat, so nothing in the file may run, and opening it may not get anything from the
// internet. React escapes what we write here. The two things that are HTML already, Markdown and the AI's own web pages, go
// through makeHarmless. And this policy has the browser refuse whatever gets past that, in the web pages too.
const kPolicy =
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// The AI makes its web pages for the panel, so they get about its width here.
const kWebPageWidth = 360;

const kStyle = `
body { max-width: 46rem; margin: 2rem auto; padding: 0 1rem; color: #222; background: white; font: 15px/1.5 "Segoe UI", sans-serif; }
h1 { margin: 0; font-size: 1.5rem; }
header { margin-bottom: 1.5rem; border-bottom: 1px solid #ccc; padding-bottom: .75rem; }
header p, .note, .answer { color: #666; font-size: .85rem; }
.message { margin: 1rem 0; overflow-wrap: anywhere; }
.person { display: flex; flex-direction: column; align-items: flex-end; gap: .5rem; }
.person .words { max-width: 85%; box-sizing: border-box; padding: .5rem .9rem; border-radius: 1rem; background: #dff1f4; white-space: pre-wrap; }
.permission, .problem { border: 1px solid #1d94a4; border-radius: .75rem; padding: .6rem .9rem; }
.problem { border-color: #c0392b; white-space: pre-wrap; }
.words > :first-child { margin-top: 0; }
.words h1, .words h2, .words h3, .words h4 { font-size: 1.05rem; }
img { box-sizing: border-box; max-width: 100%; max-height: 40rem; border: 1px solid #999; }
pre { white-space: pre-wrap; }
table { border-collapse: collapse; }
td, th { border: 1px solid #ccc; padding: .2rem .5rem; text-align: left; }
.choices { display: flex; flex-wrap: wrap; gap: .5rem; margin: .5rem 0; }
.choice { border: 2px solid #ccc; border-radius: .5rem; padding: .2rem .5rem; }
.choice img { display: block; width: 7rem; }
.answered .choice:not(.chosen) { opacity: .4; }
.chosen { border-color: #1d94a4; }
.checks { padding: 0; list-style: none; }
.checks li { display: flex; gap: .5rem; margin: .5rem 0; }
iframe { max-width: 100%; border: 1px solid #ccc; }
@media print {
    body { margin: 0; max-width: none; }
    * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    img, iframe, .permission { break-inside: avoid; }
}`;

export async function makeTranscript(
    conversation: IAiChatConversation,
): Promise<string> {
    const { chosen, repliesToCheckBoxes } = readChoosing(conversation.messages);
    const messages = await Promise.all(
        conversation.messages.map(async (message, index) => (
            <div key={message.id} className={`message ${message.kind}`}>
                {await describe(
                    message,
                    chosen[index],
                    repliesToCheckBoxes[index],
                )}
                {message.pagePicture &&
                    (await showPicture(message.pagePicture, 0))}
            </div>
        )),
    );
    const { assistantName, models, model } = conversation.models;
    const ai = [assistantName, models.find((m) => m.id === model)?.name]
        .filter((name) => name)
        .join(", ");
    const date = new Date().toLocaleDateString(undefined, {
        dateStyle: "long",
    });
    return (
        "<!DOCTYPE html>\n" +
        renderToStaticMarkup(
            <html>
                <head>
                    <meta charSet="utf-8" />
                    <meta
                        httpEquiv="Content-Security-Policy"
                        content={kPolicy}
                    />
                    <title>{conversation.name}</title>
                    <style dangerouslySetInnerHTML={{ __html: kStyle }} />
                </head>
                <body>
                    <header>
                        <h1>{conversation.name}</h1>
                        <p>
                            A chat with Bloom’s Assistant{ai && ` (${ai})`},
                            saved on {date}
                        </p>
                    </header>
                    {messages}
                </body>
            </html>,
        )
    );
}

async function describe(
    message: IAiChatMessage,
    chosen?: IAiChatChoice,
    replyToCheckBoxes?: string,
): Promise<React.ReactNode> {
    switch (message.kind) {
        case "person":
            return (
                <>
                    {await Promise.all(message.images.map(showPicture))}
                    {message.text && (
                        <div className={chosen ? "choice chosen" : "words"}>
                            {chosen ? await showChoice(chosen) : message.text}
                        </div>
                    )}
                </>
            );
        case "assistant":
            return (
                <>
                    {await Promise.all(
                        splitIntoParts(message.text).map((part, index) => {
                            if (part.kind === "words")
                                return showWords(part.text, index);
                            if (part.kind === "picture")
                                return showPicture(part.path, index);
                            if (part.kind === "choices")
                                return showChoices(part.choices, chosen, index);
                            if (part.kind === "checkBoxes")
                                return showCheckBoxes(
                                    part.items,
                                    replyToCheckBoxes,
                                    index,
                                );
                            if (part.kind === "connect")
                                return (
                                    <div key={index} className="note">
                                        (a button to connect {part.service})
                                    </div>
                                );
                            if (part.kind === "correct")
                                return (
                                    <div key={index} className="note">
                                        (buttons to get {part.address}, or to
                                        cancel)
                                    </div>
                                );
                            if (part.kind === "upload")
                                return (
                                    <div key={index} className="note">
                                        (buttons to upload {part.folder}, or to
                                        cancel)
                                    </div>
                                );
                            if (part.kind === "return")
                                return (
                                    <div key={index} className="note">
                                        (a button to return to the earlier
                                        collection)
                                    </div>
                                );
                            return showWebPage(part.path, index);
                        }),
                    )}
                    {message.undo === "undone" && (
                        <div className="note">Undone</div>
                    )}
                </>
            );
        case "permission":
            return (
                <>
                    <strong>May I do this?</strong>
                    <div>{message.text}</div>
                    {message.details && <pre>{message.details}</pre>}
                    {message.answer !== "asking" && (
                        <div className="answer">
                            {describeAnswer(message.answer)}
                        </div>
                    )}
                </>
            );
        case "problem":
            return describeProblem(message);
        case "note":
            return message.text;
    }
}

async function showWords(text: string, key: number) {
    const page = parse(renderMarkdown(text));
    // The only pictures that Markdown can have here are from the internet.
    await makeHarmless(page, async () => undefined);
    return (
        <div
            key={key}
            className="words"
            dangerouslySetInnerHTML={{ __html: page.body.innerHTML }}
        />
    );
}

async function showPicture(path: string, key: number) {
    const url = await getDataUrl(getBloomLocalFileUrl(path));
    return (
        <div key={key}>
            {url ? <img src={url} alt="" /> : <Missing path={path} />}
        </div>
    );
}

async function showChoices(
    choices: IAiChatChoice[],
    chosen: IAiChatChoice | undefined,
    key: number,
) {
    return (
        <div key={key} className={chosen ? "choices answered" : "choices"}>
            {await Promise.all(
                choices.map(async (choice) => (
                    <div
                        key={choice.name}
                        className={
                            choice.name === chosen?.name
                                ? "choice chosen"
                                : "choice"
                        }
                    >
                        {await showChoice(choice)}
                    </div>
                )),
            )}
        </div>
    );
}

async function showCheckBoxes(
    items: IAiChatCheckBox[],
    reply: string | undefined,
    key: number,
) {
    const checked = readChecked(items, reply);
    return (
        <ul key={key} className="checks">
            {await Promise.all(
                items.map(async (item, index) => (
                    <li key={item.name}>
                        {checked.includes(item.name) ? "☑" : "☐"}
                        {await showWords(item.text, index)}
                    </li>
                )),
            )}
        </ul>
    );
}

async function showChoice(choice: IAiChatChoice): Promise<React.ReactNode> {
    const url =
        choice.path && (await getDataUrl(getBloomLocalFileUrl(choice.path)));
    return url ? <img src={url} alt={choice.name} /> : choice.name;
}

async function showWebPage(path: string, key: number) {
    const url = getBloomLocalFileUrl(path);
    const response = await fetch(url);
    if (!response.ok) return <Missing key={key} path={path} />;
    const page = parse(await response.text());
    await makeHarmless(page, async (src) => {
        const file = /^file:\/\/\/(.*)/i.exec(src);
        const address = file
            ? getBloomLocalFileUrl(decodeURIComponent(file[1]))
            : new URL(src, new URL(url, window.location.href)).href;
        const isOfBloom =
            new URL(address, window.location.href).host ===
            new URL(url, window.location.href).host;
        return isOfBloom ? getDataUrl(address) : undefined;
    });
    // The file's own policy counts for this page too, but not yet when we measure it.
    const policy = page.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = kPolicy;
    page.head.prepend(policy);
    const html = "<!DOCTYPE html>\n" + page.documentElement.outerHTML;
    return (
        <iframe
            key={key}
            title="Something that the AI made"
            sandbox=""
            srcDoc={html}
            width={kWebPageWidth}
            height={await measureHeight(html)}
        />
    );
}

// The file has no script that could fit the frame to the page later.
function measureHeight(html: string): Promise<number> {
    return new Promise((resolve) => {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-same-origin");
        frame.style.cssText = `position: absolute; visibility: hidden; width: ${kWebPageWidth}px; height: 0;`;
        frame.onload = () => {
            // Room for the border.
            resolve(frame.contentDocument!.documentElement.scrollHeight + 2);
            frame.remove();
        };
        frame.srcdoc = html;
        document.body.append(frame);
    });
}

const Missing: React.FunctionComponent<{ path: string }> = (props) => (
    <div className="note">({props.path} is not there anymore)</div>
);

// Nothing in a document that is made in this way runs or loads.
function parse(html: string): Document {
    return new DOMParser().parseFromString(html, "text/html");
}

// Takes out whatever could run or get something from elsewhere. getPicture gives the data URL for the address of a picture, or
// undefined for one that the transcript does without.
async function makeHarmless(
    page: Document,
    getPicture: (src: string) => Promise<string | undefined>,
): Promise<void> {
    page.querySelectorAll(
        "script, iframe, frame, object, embed, link, meta, base",
    ).forEach((element) => element.remove());
    page.querySelectorAll("*").forEach((element) => {
        for (const { name, value } of Array.from(element.attributes))
            if (
                /^on/i.test(name) ||
                name === "srcset" ||
                // Browsers skip these characters.
                /^(javascript|vbscript):/i.test(value.replace(/[\0- ]/g, ""))
            )
                element.removeAttribute(name);
    });
    for (const picture of Array.from(page.querySelectorAll("img"))) {
        const src = picture.getAttribute("src") ?? "";
        if (src.startsWith("data:")) continue;
        const data = await getPicture(src);
        if (data) picture.setAttribute("src", data);
        else picture.replaceWith(picture.alt);
    }
}

async function getDataUrl(url: string): Promise<string | undefined> {
    const response = await fetch(url);
    if (!response.ok) return undefined;
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}
