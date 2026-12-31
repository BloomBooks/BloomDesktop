// Where the page last saw something dropped on a canvas. The toolbox, from which it was dragged, handles the end of the drag, and
// its event knows only the toolbox's own window. So the page keeps the point in the top window, which both can reach.

type Drop = { clientX: number; clientY: number; time: number };
const topWindow = (): { __bloomCanvasLastDrop?: Drop } =>
    (window.top ?? window) as never;

export function rememberCanvasDrop(event: DragEvent): void {
    topWindow().__bloomCanvasLastDrop = {
        clientX: event.clientX,
        clientY: event.clientY,
        time: Date.now(),
    };
}

// The point of the drop that is being handled now. Undefined when the page has seen none in the last second.
export function getCanvasDropPoint():
    | { clientX: number; clientY: number }
    | undefined {
    const drop = topWindow().__bloomCanvasLastDrop;
    return drop && Date.now() - drop.time < 1000 ? drop : undefined;
}
