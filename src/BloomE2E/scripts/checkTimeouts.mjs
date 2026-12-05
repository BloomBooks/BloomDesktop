// Finds deadlines written as a bare number, which BLOOM_E2E_SLOW cannot stretch, and with --fix
// routes each through slowed() (fixtures/slowMode.ts).
//
//   node scripts/checkTimeouts.mjs [--fix] [file or folder ...]
//
// With no file or folder it checks the folders in kCheckedFolders. It exits 1 when it finds a bare
// deadline and --fix was not given, listing each one.
//
// A deadline is any of these whose value is a number, or arithmetic on numbers (6 * 60 * 1000):
//  - a `timeout:` property, as in `click({ timeout: 5000 })` or a subprocess's options;
//  - the fallback of a `timeout:` property, as in `timeout: options.timeout ?? 15000`;
//  - a parameter, destructured option or variable whose name contains "timeout", "deadline" or
//    "wait ms", given a number as its default or value, as in `timeoutMs = 30000`,
//    `const LAUNCH_DEADLINE_MS = 300000` or `const kTableWaitMs = 5000`;
//  - the argument of `test.setTimeout()`;
//  - the number added to the time now, as in `const deadline = Date.now() + 15000`.
// A wait that should not stretch is rare, such as a short wait for something that should not
// happen. Name its number so that the name says what it is, not that it is a timeout, with a
// comment that says why it must not stretch.

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ts = createRequire(import.meta.url)("typescript");

/**
 * The folders and files whose deadlines must all go through slowed(). tests/ is not among them
 * yet (AUTOMATION-DEBT.md, "Specs' own deadlines do not stretch under load").
 */
const kCheckedFolders = [
    "fixtures",
    "helpers",
    "reporters",
    "playwright.config.ts",
];

/** A name that holds a deadline: kProbeTimeoutMs, LAUNCH_DEADLINE_MS, kTableWaitMs, WAIT_MS. */
const kDeadlineName = /timeout|deadline|wait_?ms/i;

/** True when `node` is a number, or arithmetic on numbers, with no name in it. */
function isConstantNumber(node) {
    if (ts.isNumericLiteral(node)) return true;
    if (ts.isParenthesizedExpression(node))
        return isConstantNumber(node.expression);
    if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        return (
            [
                ts.SyntaxKind.PlusToken,
                ts.SyntaxKind.MinusToken,
                ts.SyntaxKind.AsteriskToken,
                ts.SyntaxKind.SlashToken,
            ].includes(op) &&
            isConstantNumber(node.left) &&
            isConstantNumber(node.right)
        );
    }
    return false;
}

/** The bare number that `value` holds as a deadline, or undefined when it holds none. */
function bareDeadlineIn(value) {
    if (!value) return undefined;
    if (isConstantNumber(value)) return value;
    // `options.timeout ?? 15000`, `timeoutMs || 30000`
    if (
        ts.isBinaryExpression(value) &&
        [
            ts.SyntaxKind.QuestionQuestionToken,
            ts.SyntaxKind.BarBarToken,
        ].includes(value.operatorToken.kind)
    )
        return bareDeadlineIn(value.right);
    return undefined;
}

function nameText(name) {
    if (!name) return undefined;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
    return undefined;
}

/** Calls whose function argument runs in the page, where slowed() does not exist. */
const kPageSideCalls = new Set([
    "evaluate",
    "evaluateAll",
    "evaluateHandle",
    "waitForFunction",
    "addInitScript",
    "$eval",
    "$$eval",
]);

/** True when `node` is a function that a call such as page.evaluate() runs in the page. */
function runsInPage(node) {
    if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node))
        return false;
    const call = node.parent;
    if (!call || !ts.isCallExpression(call) || !call.arguments.includes(node))
        return false;
    // `page.evaluate(...)` or a bare `evaluate(...)`
    const name = call.expression.getText().split(".").pop();
    return kPageSideCalls.has(name);
}

/** Every bare deadline in `source`, as the nodes that hold the number. */
function findBareDeadlines(source) {
    const found = [];
    const visit = (node) => {
        // Code that runs in the page cannot call slowed(), so its numbers are not checked.
        if (runsInPage(node)) return;
        let value;
        if (
            ts.isPropertyAssignment(node) &&
            nameText(node.name) === "timeout"
        ) {
            value = bareDeadlineIn(node.initializer);
        } else if (
            (ts.isParameter(node) ||
                ts.isBindingElement(node) ||
                ts.isVariableDeclaration(node)) &&
            kDeadlineName.test(nameText(node.name) ?? "")
        ) {
            value = bareDeadlineIn(node.initializer);
        } else if (
            ts.isCallExpression(node) &&
            node.expression.getText() === "test.setTimeout" &&
            node.arguments.length === 1
        ) {
            value = bareDeadlineIn(node.arguments[0]);
        } else if (
            ts.isBinaryExpression(node) &&
            node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
            node.left.getText() === "Date.now()" &&
            isConstantNumber(node.right)
        ) {
            value = node.right;
        }
        if (value) found.push(value);
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** The import line that brings slowed() into the file at `file`. */
function slowedImport(file) {
    let relative = path
        .relative(
            path.dirname(file),
            path.join(e2eFolder, "fixtures", "slowMode"),
        )
        .replaceAll("\\", "/");
    if (!relative.startsWith(".")) relative = `./${relative}`;
    return `import { slowed } from "${relative}";`;
}

/** True when the file already imports slowed. */
function importsSlowed(source) {
    return source.statements.some(
        (s) =>
            ts.isImportDeclaration(s) &&
            s.importClause?.namedBindings &&
            ts.isNamedImports(s.importClause.namedBindings) &&
            s.importClause.namedBindings.elements.some(
                (e) => e.name.text === "slowed",
            ),
    );
}

/** `text` with every bare deadline wrapped in slowed(), and slowed imported. */
function fix(file, text, source, deadlines) {
    let result = text;
    for (const node of [...deadlines].sort(
        (a, b) => b.getStart(source) - a.getStart(source),
    )) {
        const start = node.getStart(source);
        const end = node.getEnd();
        result = `${result.slice(0, start)}slowed(${result.slice(start, end)})${result.slice(end)}`;
    }
    if (!importsSlowed(source)) {
        const eol = text.includes("\r\n") ? "\r\n" : "\n";
        const imports = source.statements.filter((s) =>
            ts.isImportDeclaration(s),
        );
        const at = imports.length ? imports[imports.length - 1].getEnd() : 0;
        const line = slowedImport(file);
        result = at
            ? `${result.slice(0, at)}${eol}${line}${result.slice(at)}`
            : `${line}${eol}${result}`;
    }
    return result;
}

/** `target` itself when it is a file, or the TypeScript files under it when it is a folder. */
function listFiles(target) {
    if (fs.statSync(target).isFile()) return [target];
    return fs
        .readdirSync(target, { recursive: true })
        .filter((f) => /\.m?ts$/.test(f) && !f.endsWith(".d.ts"))
        .filter((f) => !f.split(path.sep).includes("node_modules"))
        .map((f) => path.join(target, f));
}

/**
 * The bare deadlines in `text`, the source of the file at `file`: each as its line (1-based) and
 * the number as written, and `fixed`, the text with each wrapped in slowed() and slowed imported.
 */
export function checkText(file, text) {
    const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
    );
    const nodes = findBareDeadlines(source);
    return {
        deadlines: nodes.map((node) => ({
            line:
                source.getLineAndCharacterOfPosition(node.getStart(source))
                    .line + 1,
            text: node.getText(source),
        })),
        fixed: nodes.length ? fix(file, text, source, nodes) : text,
    };
}

/** Checks, or with --fix wraps, the deadlines in the files that the command line names. */
function main(args) {
    const fixing = args.includes("--fix");
    const targets = args.filter((a) => a !== "--fix");
    const files = (
        targets.length
            ? targets
            : kCheckedFolders.map((f) => path.join(e2eFolder, f))
    ).flatMap((t) => listFiles(path.resolve(t)));

    let total = 0;
    for (const file of files) {
        const text = fs.readFileSync(file, "utf8");
        const { deadlines, fixed } = checkText(file, text);
        total += deadlines.length;
        if (!deadlines.length) continue;
        if (fixing) {
            fs.writeFileSync(file, fixed);
            continue;
        }
        for (const deadline of deadlines) {
            console.log(
                `${path.relative(e2eFolder, file)}:${deadline.line}: a deadline of ${deadline.text} ` +
                    "does not stretch under BLOOM_E2E_SLOW; write it as slowed(...)",
            );
        }
    }
    if (fixing) console.log(`Wrapped ${total} deadlines in slowed().`);
    else if (total) {
        console.log(
            `${total} deadlines are bare numbers. \`node scripts/checkTimeouts.mjs --fix\` wraps them ` +
                "in slowed() (fixtures/slowMode.ts).",
        );
        process.exitCode = 1;
    }
}

// Node resolves links in the main module's path, so compare real paths: through a junction or a
// subst drive, argv[1] and import.meta.url name the same file differently.
if (
    process.argv[1] &&
    fs.realpathSync(process.argv[1]) ===
        fs.realpathSync(fileURLToPath(import.meta.url))
)
    main(process.argv.slice(2));
