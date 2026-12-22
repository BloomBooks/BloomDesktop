// BL-17577: on master, a picture in a cell of a table's bottom row gets its toolbar (Choose image
// and the rest) just below the table, which is where the table puts its own "Table menu" and
// "Add row at the bottom edge" buttons. Those are drawn above everything on the page, so a picture
// near the middle of the bottom row has toolbar buttons that a press cannot reach. Every button of
// the toolbar has to take a press.
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame } from "../helpers/bookMaking";
import { waitForCanvasElementToolbar } from "../helpers/canvasElements";
import { canvasSelectors } from "../helpers/canvasSuite/canvasSelectors";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    clickAddButton,
    clickCell,
    clickCellPicture,
    makeBookWithTableOnCanvasPage,
    setCellContentType,
} from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-picture-toolbar",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test("a picture in the middle of a table's bottom row can use every button of its toolbar", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const row = 1;
    const column = 1;

    await step("Make a table of two rows and three columns", async () => {
        await makeBookWithTableOnCanvasPage(page, ["en"]);
        const shape = await clickAddButton(page, "column");
        expect(
            { rows: shape.rows, columns: shape.columns },
            "The table should have two rows and three columns, so that the middle cell of the " +
                "bottom row sits under the middle of the table.",
        ).toEqual({ rows: 2, columns: 3 });
    });

    await step(
        "Put a picture in the middle cell of the bottom row",
        async () => {
            await setCellContentType(page, row, column, "image");
            // Another cell first, so that the press on the picture is what selects it.
            await clickCell(page, 0, 0);
            await clickCellPicture(page, row, column);
        },
    );

    await step(
        "Check that nothing covers the picture's toolbar buttons",
        async () => {
            const frame = editablePageFrame(page);
            await waitForCanvasElementToolbar(page);
            // What lies on top at the middle of each button: the button itself when a press can
            // reach it, or whatever would take the press instead.
            const coveredButtons = () =>
                frame.evaluate(
                    (buttonSelector) =>
                        Array.from(
                            document.querySelectorAll<HTMLElement>(
                                buttonSelector,
                            ),
                        )
                            .map((button, index) => {
                                const r = button.getBoundingClientRect();
                                const hit = document.elementFromPoint(
                                    r.left + r.width / 2,
                                    r.top + r.height / 2,
                                );
                                // elementFromPoint finds nothing outside the window, where a
                                // press cannot reach the button either.
                                if (!hit)
                                    return `button ${index + 1} is outside the window`;
                                if (button.contains(hit)) return null;
                                const cover = hit.closest<HTMLElement>(
                                    "[aria-label], [title], [data-table-overlay]",
                                );
                                const name =
                                    cover?.getAttribute("aria-label") ??
                                    cover?.getAttribute("title") ??
                                    cover?.getAttribute("data-table-overlay") ??
                                    hit.tagName;
                                return `button ${index + 1} is under "${name}"`;
                            })
                            .filter((c): c is string => c !== null),
                    canvasSelectors.page.contextToolbarButtons,
                );
            await expect
                .poll(coveredButtons, {
                    message:
                        "Every button of the picture's toolbar should take a press, but the table's " +
                        "own controls lie on top of some of them.",
                    timeout: slowed(5000),
                })
                .toEqual([]);
        },
    );
});
