// A set of listeners: `listen` adds one and returns the function that removes it again, and
// `notify` calls each of them.
export function makeListeners(): {
    listen: (listener: () => void) => () => void;
    notify: () => void;
} {
    const listeners = new Set<() => void>();
    return {
        listen: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        notify: () => listeners.forEach((listener) => listener()),
    };
}
