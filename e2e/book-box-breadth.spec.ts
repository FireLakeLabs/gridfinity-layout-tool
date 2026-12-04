import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { expect, openDesignList, test } from './fixtures';

async function enableBooks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'gridfinity-labs-v1',
      JSON.stringify({
        enabledFeatures: { book_box: true },
        lastModified: new Date().toISOString(),
        version: 1,
      })
    );
  });
}

async function expectTouchSize(control: Locator): Promise<void> {
  await expect(control).toBeVisible();
  await expect
    .poll(async () => {
      const size = await control.boundingBox();
      return size ? Math.min(size.width, size.height) : 0;
    })
    .toBeGreaterThanOrEqual(44);
}

async function expectPageFits(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
      )
    )
    .toBe(true);
}

test('edits the book panel, bin plan, jacket and Bookshelf on touch screens', async ({
  page,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) >= 900, 'touch shells');
  test.setTimeout(90_000);
  await enableBooks(page);
  await page.goto('/designer');
  await openDesignList(page);
  await page.getByRole('button', { name: 'New book box' }).tap();

  const panel = page.getByTestId('book-panel');
  const add = panel.getByRole('button', { name: 'Add matching bin' });
  await expect(add).toBeVisible({ timeout: 30_000 });
  await expectTouchSize(add);
  await panel.getByText('21 mm half-cell pockets', { exact: true }).tap();
  await add.tap();
  const bin = panel.getByRole('button', { name: '1×1×4U' }).first();
  await expectTouchSize(bin);
  await panel.getByRole('button', { name: 'Cell 2, 2', exact: true }).tap();
  await expect(panel.getByRole('combobox', { name: 'Bin toolhead' })).toBeVisible();
  await expectPageFits(page);

  const jacketButton = panel.getByRole('button', { name: 'Edit jacket' });
  await expectTouchSize(jacketButton);
  await jacketButton.tap();
  const editor = page.getByRole('dialog', { name: 'Edit jacket' });
  await expect(editor.getByRole('img', { name: 'Unfolded book jacket' })).toBeVisible();
  const front = editor.getByRole('button', { name: 'Front cover', exact: true }).first();
  await expectTouchSize(front);
  await front.tap();
  await expectPageFits(page);
  const noEditorOverflow = await editor.evaluate((dialog) =>
    [...dialog.querySelectorAll('div')].every(
      (element) => element.clientWidth === 0 || element.scrollWidth <= element.clientWidth + 1
    )
  );
  expect(noEditorOverflow).toBe(true);
  const done = editor.getByRole('button', { name: 'Done', exact: true });
  await expectTouchSize(done);
  await done.tap();
  await expect(editor).toBeHidden();

  // Touch can leave the creation toast hovered over the toolbar.
  const dismiss = page.getByRole('button', { name: 'Dismiss notification' });
  await expect(async () => {
    if (await dismiss.isVisible()) await dismiss.press('Enter', { timeout: 1000 });
  }).toPass({ timeout: 5000 });
  await page.getByRole('tab', { name: 'Bookshelf' }).tap();
  await expect(page.getByRole('heading', { name: 'Bookshelf', level: 2 })).toBeVisible();
  const book = page.getByRole('button', { name: 'Untitled Book Box', exact: true });
  await book.tap();
  const open = page.getByRole('button', { name: 'Open book' });
  await expectTouchSize(open);
  await expectPageFits(page);
  await open.tap();
  await expect(page.getByTestId('book-panel')).toBeVisible();
});

test('leaves room for a long design name at 1024 px with Bookshelf enabled', async ({
  page,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) < 900, 'desktop header');
  await page.setViewportSize({ width: 1024, height: 768 });
  await enableBooks(page);
  await page.goto('/designer');
  const rename = page.getByTitle('Click to rename design');
  await rename.click();
  const input = page.getByRole('textbox', { name: 'Design name' });
  const name = 'Field guides for all the workshop hardware';
  await input.fill(name);
  await input.press('Enter');
  await expect(rename).toContainText(name);
  const shelf = page.getByRole('tab', { name: 'Bookshelf' });
  await expect(shelf).toBeVisible();
  await expect(shelf).toHaveText('Bookshelf');
  await expect(shelf.getByText('Bookshelf')).toBeHidden();
  const [nameBox, shelfBox] = await Promise.all([rename.boundingBox(), shelf.boundingBox()]);
  if (!nameBox || !shelfBox) throw new Error('Missing header controls');
  expect(nameBox.width).toBeGreaterThan(160);
  expect(shelfBox.x + shelfBox.width).toBeLessThanOrEqual(nameBox.x);
  await expectPageFits(page);
});

test('validates a hand-written book series, then exports and imports it again', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await enableBooks(page);
  await page.goto('/designer');
  await openDesignList(page);
  const dialog = page.getByRole('dialog');
  const openJsonFile = async (name: string, contents: string) => {
    const chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: 'Browse files' }).click();
    await (
      await chooser
    ).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(contents) });
  };
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  const fixture = await readFile('docs/schemas/examples/book-series-minimal.json', 'utf8');
  await openJsonFile('invalid.json', fixture.replace('"rootIndex": 0', '"rootIndex": 7'));
  await expect(dialog.getByText(/\/rootIndex/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Import & load' })).toBeDisabled();
  await openJsonFile('workshop.json', fixture);
  await dialog.getByRole('button', { name: 'Import & load' }).click();
  await expect(page.getByTestId('book-panel')).toBeVisible();

  await page.getByRole('tab', { name: 'Bookshelf' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Series JSON' }).click();
  const path = await (await download).path();
  if (!path) throw new Error('Series JSON was not downloaded');
  const exported = await readFile(path, 'utf8');
  expect(JSON.parse(exported)).toMatchObject({
    type: 'gridfinity-book-series',
    name: 'Workshop',
    rootIndex: 0,
    books: [{ name: 'Fasteners' }, { name: 'Hardware', overrides: { 'color.1': '#53793a' } }],
  });

  await page.getByRole('tab', { name: 'Bins' }).click();
  await openDesignList(page);
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await openJsonFile('exported-workshop.json', exported);
  await dialog.getByRole('button', { name: 'Import & load' }).click();
  await expect(page.getByTestId('book-panel')).toBeVisible();
  await page.getByRole('tab', { name: 'Bookshelf' }).click();
  await expect(page.getByRole('heading', { name: 'Workshop', exact: true })).toHaveCount(2);
});
