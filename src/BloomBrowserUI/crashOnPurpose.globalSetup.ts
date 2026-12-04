// TEMPORARY (BL-17117): crashes the vitest process with a native stack overflow part way
// through the run, to prove that the nightly keeps a dump of it. The nightly step starts node
// with --stack-size=65500 in the same temporary commit, so the recursion runs past the real
// stack instead of stopping at V8's RangeError.
export default function setup(): void {
    setTimeout(() => {
        const recurse = (depth: number): number => recurse(depth + 1) + 1;
        recurse(0);
    }, 60000);
}
