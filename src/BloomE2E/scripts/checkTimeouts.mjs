// Finds deadlines written as a bare number, which BLOOM_E2E_SLOW cannot stretch, and with --fix
// routes each through slowed() (fixtures/slowMode.ts).
//
//   node scripts/checkTimeouts.mjs [--fix] [file or folder ...]
//
// With no file or folder it checks the folders in kCheckedFolders. It exits 1 when it finds a bare
// deadline and --fix was not given, listing each one.
//
// A deadline is a number, or arithmetic on numbers (6 * 60 * 1000), given as the value of:
//  - a property, parameter, destructured option or variable whose name contains "timeout",
//    "deadline" or "wait ms", as in `click({ timeout: 5000 })`, `{ timeoutMs: 30000 }`,
//    `timeoutMs = 30000`, `const LAUNCH_DEADLINE_MS = 300000` or `const kTableWaitMs = 5000`;
//  - a positional argument whose parameter has such a name, as the 30000 of
//    `confirmRecycleBox(bloomPid, 30000)`, where the function is one that the file declares or
//    imports from kHelperFolders;
//  - the argument of `test.setTimeout()`, `testInfo.setTimeout()` or `test.info().setTimeout()`;
//  - the delay of a `setTimeout()` anywhere inside the arguments of `Promise.race()`, as the 60000
//    of `Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 60000))])`. A timer
//    outside Promise.race() is taken as a delay, not a deadline.
// It is also the fallback in such a value (`options.timeout ?? 15000`), a number added to a name
// there (the 15000 of `const deadline = Date.now() + 15000`, or of
// `timeout: kBaseTimeout + 15000`), and a number multiplied by a count (the
// 90000 of `kLayouts.length * 90000`), though not one that multiplies a deadline
// (`2 * kShellTimeout`), which is already stretched.
// Code that runs in the page (a function given to page.evaluate() and the like, inline or by name)
// cannot call slowed(), so its numbers are not checked.
// A wait that should not stretch is rare, such as a short wait for something that should not
// happen. Name its number so that the name says what it is, not that it is a timeout, with a
// comment that says why it must not stretch.

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ts = createRequire(import.meta.url)("typescript");

/** The folders and files whose deadlines must all go through slowed(). */
const kCheckedFolders = [
    "fixtures",
    "helpers",
    "reporters",
    "tests",
    "playwright.config.ts",
];

/** The folders whose functions any file may call. */
const kHelperFolders = ["fixtures", "helpers"];

/** Words in a name that holds a deadline: kProbeTimeoutMs, LAUNCH_DEADLINE_MS, kTableWaitMs. */
const kDeadlinePattern = /timeout|deadline|wait_?ms/i;

/** True when `name` holds a deadline. */
function isDeadlineName(name) {
    return kDeadlinePattern.test(nameText(name) ?? "");
}

/** `test.setTimeout`, `testInfo.setTimeout` and `test.info().setTimeout` */
const kSetTimeoutCall = /^(test|testInfo|test\.info\(\))\.setTimeout$/;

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

/**
 * The bare numbers that `value` holds as a deadline: all of it when it is a number, the fallback
 * of `options.timeout ?? 15000`, each number added to a name, as the 15000 of
 * `kBaseTimeout + 15000`, and a number multiplied by a count, as the 90000 of
 * `kLayouts.length * 90000`. A number that multiplies a deadline (`2 * kShellTimeout`) scales
 * a time that is already stretched, so it is not one.
 */
function bareDeadlinesIn(value) {
    if (!value) return [];
    if (isConstantNumber(value)) return [value];
    if (ts.isParenthesizedExpression(value))
        return bareDeadlinesIn(value.expression);
    if (!ts.isBinaryExpression(value)) return [];
    switch (value.operatorToken.kind) {
        case ts.SyntaxKind.QuestionQuestionToken:
        case ts.SyntaxKind.BarBarToken:
            return bareDeadlinesIn(value.right);
        case ts.SyntaxKind.PlusToken:
            return [
                ...bareDeadlinesIn(value.left),
                ...bareDeadlinesIn(value.right),
            ];
        case ts.SyntaxKind.AsteriskToken: {
            const [number, other] = isConstantNumber(value.left)
                ? [value.left, value.right]
                : [value.right, value.left];
            return isConstantNumber(number) && !holdsDeadline(other)
                ? [number]
                : [];
        }
        default:
            return [];
    }
}

/** True when the text of `node` mentions a deadline's name or slowed(), so it holds a time. */
function holdsDeadline(node) {
    const text = node.getText();
    return kDeadlinePattern.test(text) || text.includes("slowed(");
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

/** The name of the function that `call` calls: `evaluate` for `page.evaluate(...)`. */
function calleeName(call) {
    return call.expression.getText().split(".").pop();
}

/** The names of the functions in `source` that are given by name to a call such as evaluate(). */
function pageCallbackNames(source) {
    const names = new Set();
    const visit = (node) => {
        if (ts.isCallExpression(node) && kPageSideCalls.has(calleeName(node)))
            for (const arg of node.arguments)
                if (ts.isIdentifier(arg)) names.add(arg.text);
        ts.forEachChild(node, visit);
    };
    visit(source);
    return names;
}

/**
 * True when `node` is code that a call such as page.evaluate() runs in the page: a function
 * written in the call, or a function declared under a name that `callbackNames` holds.
 */
function runsInPage(node, callbackNames) {
    if (callbackNames.has(declaredFunction(node)?.name)) return true;
    if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node))
        return false;
    const call = node.parent;
    return (
        ts.isCallExpression(call) &&
        call.arguments.includes(node) &&
        kPageSideCalls.has(calleeName(call))
    );
}

/** The function that `node` declares, by name, when it is a function declaration or `const f = () => ...`. */
function declaredFunction(node) {
    if (ts.isFunctionDeclaration(node) && node.name)
        return { name: node.name.text, fn: node };
    if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) ||
            ts.isFunctionExpression(node.initializer))
    )
        return { name: node.name.text, fn: node.initializer };
    return undefined;
}

/**
 * The functions in `sources` that take a deadline as a positional parameter, keyed by
 * functionKey(), each with the positions of those parameters: `confirmRecycleBox(bloomPid,
 * timeoutMs)` in helpers/winformsConfirmRecycle.ts gives
 * `…/helpers/winformsconfirmrecycle#confirmRecycleBox` → [1]. A number passed there is a deadline.
 */
export function deadlineParameters(sources) {
    const result = new Map();
    for (const source of sources) {
        const visit = (node) => {
            const declared = declaredFunction(node);
            if (declared) {
                const positions = declared.fn.parameters.flatMap((p, i) =>
                    isDeadlineName(p.name) ? [i] : [],
                );
                if (positions.length)
                    result.set(
                        functionKey(source.fileName, declared.name),
                        positions,
                    );
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return result;
}

/**
 * The key of the function `name` declared in the module at `file`. Two helpers may share a name
 * (both messageBox.ts and nativeDialogs.ts have a readAndCloseMessageBox) with the deadline in
 * different positions, so the key names the module too.
 */
function functionKey(file, name) {
    const module = path
        .resolve(file)
        .replace(/\.m?ts$/, "")
        .replaceAll("\\", "/")
        .toLowerCase();
    return `${module}#${name}`;
}

/** Each named import in `source` (`import { a, b as c } from "x"`), with the module it is from. */
function namedImports(source) {
    return source.statements.flatMap((statement) => {
        const bindings = ts.isImportDeclaration(statement)
            ? statement.importClause?.namedBindings
            : undefined;
        if (!bindings || !ts.isNamedImports(bindings)) return [];
        const from = statement.moduleSpecifier.text;
        return bindings.elements.map((element) => ({ element, from }));
    });
}

/**
 * A function that gives, for a function name that `source` calls, the key (functionKey()) of the
 * function it means: the one that it imports from a relative module under that name, or else its
 * own.
 */
function calledFunctionKeyOf(source) {
    const keys = new Map(
        namedImports(source)
            .filter(({ from }) => from.startsWith("."))
            .map(({ element, from }) => [
                element.name.text,
                functionKey(
                    path.resolve(path.dirname(source.fileName), from),
                    (element.propertyName ?? element.name).text,
                ),
            ]),
    );
    return (name) => keys.get(name) ?? functionKey(source.fileName, name);
}

/** True when `node` is a `setTimeout(fn, ms)` call inside the arguments of `Promise.race()`. */
function isRacingTimer(node) {
    if (
        !ts.isCallExpression(node) ||
        node.expression.getText() !== "setTimeout" ||
        node.arguments.length < 2
    )
        return false;
    for (let p = node.parent; p; p = p.parent)
        if (ts.isCallExpression(p) && p.expression.getText() === "Promise.race")
            return true;
    return false;
}

/** Every bare deadline in `source`, as the nodes that hold the number. */
function findBareDeadlines(source, deadlineParams) {
    const found = [];
    const callbackNames = pageCallbackNames(source);
    const calledKeyOf = calledFunctionKeyOf(source);
    const visit = (node) => {
        if (runsInPage(node, callbackNames)) return;
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression))
            for (const i of deadlineParams.get(
                calledKeyOf(node.expression.text),
            ) ?? [])
                found.push(...bareDeadlinesIn(node.arguments[i]));
        if (
            (ts.isPropertyAssignment(node) ||
                ts.isParameter(node) ||
                ts.isBindingElement(node) ||
                ts.isVariableDeclaration(node)) &&
            isDeadlineName(node.name)
        ) {
            found.push(...bareDeadlinesIn(node.initializer));
        } else if (
            ts.isCallExpression(node) &&
            kSetTimeoutCall.test(node.expression.getText()) &&
            node.arguments.length === 1
        ) {
            found.push(...bareDeadlinesIn(node.arguments[0]));
        } else if (isRacingTimer(node)) {
            found.push(...bareDeadlinesIn(node.arguments[1]));
        }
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
    return namedImports(source).some(
        ({ element }) => element.name.text === "slowed",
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

/** `text`, the source of the file at `file`, parsed. */
export function parse(file, text) {
    return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/**
 * The bare deadlines in `text`, the source of the file at `file`, given the functions elsewhere
 * that take a deadline by position (deadlineParameters()): each as its line (1-based) and
 * the number as written, and `fixed`, the text with each wrapped in slowed() and slowed imported.
 */
export function checkText(file, text, deadlineParams = new Map()) {
    const source = parse(file, text);
    const params = new Map([
        ...deadlineParams,
        ...deadlineParameters([source]),
    ]);
    const nodes = findBareDeadlines(source, params);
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
    // The helpers that every file may call, and so may pass a deadline to by position.
    const deadlineParams = deadlineParameters(
        kHelperFolders
            .flatMap((f) => listFiles(path.join(e2eFolder, f)))
            .map((f) => parse(f, fs.readFileSync(f, "utf8"))),
    );

    let total = 0;
    for (const file of files) {
        const text = fs.readFileSync(file, "utf8");
        const { deadlines, fixed } = checkText(file, text, deadlineParams);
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
