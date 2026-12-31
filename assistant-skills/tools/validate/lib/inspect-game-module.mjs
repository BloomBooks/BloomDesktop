// Invoked with --experimental-vm-modules. Parse the book's code without evaluating it.
import { readFileSync } from "node:fs";
import { SourceTextModule } from "node:vm";

try {
    const module = new SourceTextModule(readFileSync(process.argv[2], "utf8"));
    // An import or re-export can provide names from another module. Leave linking those to the player.
    if (!module.dependencySpecifiers.length) {
        await module.link(() => {
            throw new Error("Unexpected dependency");
        });
        const names = Object.getOwnPropertyNames(module.namespace);
        for (const name of ["declareWhatGameNeeds", "startGame"]) {
            if (!names.includes(name))
                console.log(`Missing named export ${name}.`);
        }
    }
} catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.log(`Invalid JavaScript module: ${error.message}`);
}
