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
    await clearAllStorage(page);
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
