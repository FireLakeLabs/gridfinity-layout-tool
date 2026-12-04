import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import type { Page } from '@playwright/test';
import { test, expect, clearAllStorage, openDesignList } from './fixtures';

/**
 * A book box from the saved designs list to a file on disk: the size fields
 * drive the worker, the view bar poses the result, the 3MF is written from the
 * mesh the preview shows, and the design comes back as a book after a reload.
 */
test.describe('Book box', () => {
  // The panel and the canvas sit side by side only on a desktop layout.
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 900, 'desktop layout only');

  test.beforeEach(async ({ page }) => {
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
    await page.goto('/designer');
    await openDesignList(page);
    await page.getByRole('button', { name: 'New book box' }).click();
    await expect(page.getByTestId('book-panel')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('book-canvas').locator('canvas')).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    if (page.url() !== 'about:blank') await clearAllStorage(page);
  });

  /** Whether the saved designs list holds a card with this size line. */
  async function listShows(page: Page, size: string): Promise<void> {
    await openDesignList(page);
    try {
      await expect(page.getByRole('dialog').getByText(size, { exact: true })).toBeVisible({
        timeout: 1000,
      });
    } finally {
      await page.keyboard.press('Escape');
    }
  }

  test('sizes, poses and exports a book box', async ({ page }) => {
    test.setTimeout(180_000);
    await expect(page.getByText('Holds a 2 × 3 grid of bins up to 4U tall.')).toBeVisible();

    await page.getByRole('button', { name: 'Increase Columns' }).click();
    await expect(page.getByText('Holds a 3 × 3 grid of bins up to 4U tall.')).toBeVisible();

    await page.getByRole('radio', { name: 'Closed' }).click();
    await expect(page.getByRole('slider', { name: 'Lid angle' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Show plates' }).click();
    await expect(page.getByRole('radio', { name: 'Plates' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await expect(page.getByRole('button', { name: 'Hide plates' })).toBeVisible();

    // Armed before the click. The export waits for the worker's exact mesh of
    // the new size, so this also proves that mesh lands and is accepted.
    const download = page.waitForEvent('download', { timeout: 180_000 });
    await page.getByRole('button', { name: '3MF', exact: true }).click();
    // One 3MF when the pieces share a plate, a zip of one a plate when they do not.
    expect((await download).suggestedFilename()).toMatch(/^book_box_3x3_4u(\.3mf|_plates\.zip)$/);
    await expect(
      page.getByRole('status').filter({ hasText: 'Building the exact shape' })
    ).toHaveCount(0);
  });

  test('exports a filled half-grid book on separate plates and saves its bin plan', async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    await page
      .locator('select')
      .filter({ has: page.locator('option[value="snapmaker-u1"]') })
      .selectOption('snapmaker-u1');
    await page.getByRole('checkbox', { name: '21 mm half-cell pockets' }).press('Space');
    await page.getByRole('checkbox', { name: '6 × 2 mm bin hold-down magnets' }).press('Space');
    await page.getByRole('button', { name: 'Add matching bin' }).press('Enter');
    await page.getByRole('combobox', { name: 'Bin toolhead' }).selectOption('4');
    await expect(page.getByText('Book and bins use 2 print plates.')).toBeVisible();

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '3MF', exact: true }).click();
    const modelPath = testInfo.outputPath('filled-book.zip');
    await (await download).saveAs(modelPath);
    const entries = unzipSync(await readFile(modelPath));
    const binPlate = unzipSync(entries['book_box_2x3_4u_bins_1.3mf']);
    expect(strFromU8(binPlate['Metadata/model_settings.config'])).toContain(
      'key="extruder" value="4"'
    );
    expect(entries['book_box_2x3_4u.3mf']).toBeDefined();

    await page.reload();
    await expect(page.getByRole('checkbox', { name: '21 mm half-cell pockets' })).toBeChecked();
    await page.getByRole('button', { name: '1×1×4U' }).first().press('Enter');
    await expect(page.getByRole('combobox', { name: 'Bin toolhead' })).toHaveValue('4');
  });

  test('exports a series from the Bookshelf with a printed latch', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.getByRole('button', { name: 'Decrease Columns' }).click();
    await page.getByRole('button', { name: 'Decrease Rows' }).click();
    await page.getByRole('button', { name: 'Decrease Rows' }).click();
    await page.getByRole('checkbox', { name: 'Printed snap latch' }).press('Space');
    await page.getByRole('checkbox', { name: 'Closure magnets' }).press('Space');
    await page.getByRole('tab', { name: 'Bookshelf' }).click();
    const first = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('checkbox') })
      .first();
    await first.getByRole('button').click();
    await page.getByRole('textbox', { name: 'Series name' }).fill('Field guides');
    await page.getByRole('button', { name: 'Create series' }).click();
    await expect(page.getByRole('heading', { name: 'Field guides' })).toBeVisible();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Add to series' })
      .selectOption({ label: 'Field guides' });
    const group = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Field guides' }) });
    await expect(group.getByRole('checkbox')).toHaveCount(2);
    const download = page.waitForEvent('download', { timeout: 150_000 });
    await group.getByRole('button', { name: 'Export series as 3MF' }).click();
    const path = testInfo.outputPath('latched-series.zip');
    await (await download).saveAs(path);
    const archive = unzipSync(await readFile(path));
    expect(Object.keys(archive)).toEqual(['books_plate_1.3mf']);
    const plate = unzipSync(archive['books_plate_1.3mf']);
    const settings = strFromU8(plate['Metadata/model_settings.config']);
    expect(settings.match(/value="[^"]*Book lid"/g)).toHaveLength(2);
  });

  test('exports assigned inlays and the calibration kit', async ({ page }) => {
    test.setTimeout(180_000);
    await page
      .locator('select')
      .filter({ has: page.locator('option[value="snapmaker-u1"]') })
      .selectOption('snapmaker-u1');
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Workshop');
    await page.getByRole('textbox', { name: 'Author', exact: true }).fill('Tools');
    await page.getByRole('textbox', { name: 'Spine text', exact: true }).fill('Workshop');
    await page.getByRole('combobox', { name: 'Toolhead for Author' }).selectOption('4');
    const cap = page.getByRole('spinbutton', { name: 'Capital height for Author' });
    await cap.fill('5');
    await cap.press('Tab');
    await expect(page.getByText('Increase the capital height to print this text.')).toBeVisible();
    const exportButton = page.getByRole('button', { name: '3MF', exact: true });
    await expect(exportButton).toBeDisabled();
    await cap.fill('6');
    await cap.press('Tab');

    const modelDownload = page.waitForEvent('download', { timeout: 180_000 });
    await exportButton.click();
    const modelPath = await (await modelDownload).path();
    expect(modelPath).toBeTruthy();
    if (!modelPath) throw new Error('Book download has no local file');
    const entries = unzipSync(await readFile(modelPath));
    const settings = strFromU8(entries['Metadata/model_settings.config']);
    expect(settings).toContain('key="name" value="Author"');
    expect(settings).toContain('key="first_layer_print_sequence" value="2 3 4 1"');

    const fitKitDownload = page.waitForEvent('download', { timeout: 180_000 });
    await page.getByRole('button', { name: 'Download Book Fit Kit' }).click();
    const kitPath = await (await fitKitDownload).path();
    if (!kitPath) throw new Error('Fit Kit download has no local file');
    expect(Object.keys(unzipSync(await readFile(kitPath))).sort()).toEqual([
      'book_fit_kit_color.3mf',
      'book_fit_kit_mechanical.3mf',
    ]);

    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Workshop');
    await expect(page.getByRole('combobox', { name: 'Toolhead for Author' })).toHaveValue('4');
  });

  test('edits the jacket and exports four toolheads with SVG art and lettering', async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    await page
      .locator('select')
      .filter({ has: page.locator('option[value="snapmaker-u1"]') })
      .selectOption('snapmaker-u1');
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Atlas');
    await page.getByRole('button', { name: 'Edit jacket' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit jacket' });
    await expect(editor.getByRole('img', { name: 'Unfolded book jacket' })).toBeVisible();
    await editor.getByRole('button', { name: 'Apply classic jacket' }).click();
    await editor.getByRole('combobox', { name: 'Select a layer' }).selectOption('title');
    await expect(editor.getByRole('combobox', { name: 'Typeface' })).toHaveValue('source-serif');
    await editor.getByRole('button', { name: 'Center', exact: true }).click();
    await editor.getByRole('button', { name: 'Back cover', exact: true }).click();
    const file = editor.locator('input[type=file]');
    const upload = (markup: string) =>
      file.setInputFiles({
        name: 'crest.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50">${markup}</svg>`
        ),
      });
    await upload('<path d="M0 0L30 0L30 30"/>');
    await expect(editor.getByRole('alert').filter({ hasText: 'Close every path' })).toBeVisible();
    await upload(
      '<g transform="translate(3 3)" fill-rule="evenodd"><path d="M0 20L20 0L40 20L20 40Z M12 20L20 12L28 20L20 28Z"/></g>'
    );
    await editor.getByRole('button', { name: 'Place SVG on Back cover' }).click();
    await expect(editor.getByRole('combobox', { name: 'Face' })).toHaveValue('backCover');
    const y = editor.getByRole('spinbutton', { name: 'Vertical position' });
    await y.fill('65');
    await y.press('Tab');
    await editor.getByRole('button', { name: 'Done' }).click();

    const download = page.waitForEvent('download', { timeout: 140_000 });
    await page.getByRole('button', { name: '3MF', exact: true }).click();
    const fileName = testInfo.outputPath('jacket-four-colour.3mf');
    await (await download).saveAs(fileName);
    const entries = unzipSync(await readFile(fileName));
    const settings = strFromU8(entries['Metadata/model_settings.config']);
    expect(settings).toContain('key="name" value="Artwork 3"');
    expect(settings).toContain('key="name" value="Raised bands"');
    expect(settings).toContain('key="first_layer_print_sequence" value="2 3 4 1"');

    await page.reload();
    await page.getByRole('button', { name: 'Edit jacket' }).click();
    await editor.getByRole('combobox', { name: 'Select a layer' }).selectOption('jacket:2');
    await expect(editor.getByRole('spinbutton', { name: 'Vertical position' })).toHaveValue('65');
  });

  test('saves a book box as a book and reopens it', async ({ page }) => {
    await page.getByRole('button', { name: 'Increase Rows' }).click();
    await expect(page.getByText('Holds a 2 × 4 grid of bins up to 4U tall.')).toBeVisible();

    // The edit is written after a pause, so the list is asked until it shows it.
    await expect(() => listShows(page, '2×4×4u')).toPass({ timeout: 20_000 });

    await page.reload();
    await expect(page.getByTestId('book-panel')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Holds a 2 × 4 grid of bins up to 4U tall.')).toBeVisible();

    await openDesignList(page);
    await expect(page.getByRole('dialog').getByText('Untitled Book Box')).toBeVisible();
  });
});
