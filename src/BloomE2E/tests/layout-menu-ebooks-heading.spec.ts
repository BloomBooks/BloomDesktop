// The Edit tab's page size and orientation menu (layoutChoicesDropdown.tsx) groups the sizes that a
// book's template offers. Its "Ebooks" group has a heading of its own. A template that offers no
// ebook size, such as Big Book, should show no "Ebooks" heading, since nothing would follow it
// (BL-17478). A template that offers ebook sizes, such as Basic Book, shows the heading.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { getPageSizeChoices } from "../helpers/pageSize";

test.use({
    collectionSpec: { name: "layout-menu-ebooks-heading", languages: ["en"] },
});

for (const { template, offersEbooks } of [
    { template: "Big Book", offersEbooks: false },
    { template: "Basic Book", offersEbooks: true },
]) {
    test(`the size menu of a ${template} shows the Ebooks heading only when it offers an ebook size`, async ({
        page,
    }) => {
        await makeBookFromTemplate(page, template);

        const choices = (await getPageSizeChoices(page)).choices.map(
            (c) => c.id,
        );
        expect(
            choices.some(
                (id) => id.startsWith("Ebook") || id.startsWith("Device"),
            ),
            `test setup: whether ${template} offers an ebook size (it offers ${choices.join(", ")})`,
        ).toBe(offersEbooks);

        await page.locator("#layoutChoicesDropdownButton").click();
        const menu = page.getByRole("menu");
        await expect(menu.getByText("Portrait").first()).toBeVisible();

        const heading = menu.getByText("Ebooks", { exact: true });
        if (offersEbooks) await expect(heading).toBeVisible();
        else
            await expect(
                heading,
                `${template} offers no ebook size, so its size menu should have no "Ebooks" heading`,
            ).toHaveCount(0);

        // The menu's backdrop would swallow the next test's clicks in this same Bloom.
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
    });
}
