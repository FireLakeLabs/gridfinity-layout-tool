/**
 * Tests for the GENERATE_ITEM handler's async prepare pre-pass: prepare must
 * complete before the synchronous generation starts, and a prepare failure
 * must respond ERROR (nothing downstream would — the bridge would hang until
 * its generation timeout hard-resets the worker).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridfinityItem } from '@/shared/types/item';
import type { GenerateItemMessage } from '../../bridge/types';

const runGeneration = vi.fn();
const respond = vi.fn();
const loadItemGenerator = vi.fn();
const runExport = vi.fn();

vi.mock('./workerContext', () => ({
  runGeneration: (...args: unknown[]) => runGeneration(...args),
  respond: (...args: unknown[]) => respond(...args),
  formatError: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  reportProgress: vi.fn(),
  getActiveRequestId: () => 'req-1',
  runExport: (...args: unknown[]) => runExport(...args),
  classifyExportError: vi.fn(),
}));

vi.mock('../items/generatorRegistry', () => ({
  loadItemGenerator: (...args: unknown[]) => loadItemGenerator(...args),
}));

import {
  cancelPendingBookGeneration,
  handleGenerateItem,
  handleExportItem,
} from './generateItemHandler';

function message(): GenerateItemMessage {
  return {
    type: 'GENERATE_ITEM',
    payload: {
      requestId: 'req-1',
      item: { structure: { kind: 'importedMesh' } } as GridfinityItem,
    },
  };
}

describe('handleGenerateItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('awaits prepare() before starting the synchronous generation', async () => {
    const order: string[] = [];
    loadItemGenerator.mockReturnValue({
      prepare: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 10));
        order.push('prepare');
      }),
      generate: vi.fn(),
    });
    runGeneration.mockImplementation(() => order.push('generate'));

    await handleGenerateItem(message());

    expect(order).toEqual(['prepare', 'generate']);
    expect(respond).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'ERROR' }));
  });

  it('does not build cancelled book requests waiting behind a running boolean', async () => {
    loadItemGenerator.mockReturnValue({ generate: vi.fn() });
    const old = message();
    const item = { structure: { kind: 'book' } } as GridfinityItem;
    const first = handleGenerateItem({ ...old, payload: { item, requestId: 'old' } });
    const second = handleGenerateItem({ ...old, payload: { item, requestId: 'second' } });
    cancelPendingBookGeneration('second');

    await Promise.all([first, second]);
    expect(runGeneration).not.toHaveBeenCalled();
    expect(respond.mock.calls.map(([reply]) => reply)).toEqual(
      ['old', 'second'].map((requestId) => ({
        type: 'ERROR',
        requestId,
        error: 'Generation cancelled',
      }))
    );

    await handleGenerateItem({ ...old, payload: { item, requestId: 'latest' } });
    expect(runGeneration.mock.calls.map((call) => call[1])).toEqual(['latest']);
  });

  it('works for modules without a prepare hook', async () => {
    loadItemGenerator.mockReturnValue({ generate: vi.fn() });

    await handleGenerateItem(message());

    expect(runGeneration).toHaveBeenCalledTimes(1);
  });

  it('responds ERROR (keyed to the request) when prepare throws, without generating', async () => {
    loadItemGenerator.mockReturnValue({
      prepare: vi.fn(async () => {
        throw new Error('asset failed to decode');
      }),
      generate: vi.fn(),
    });

    await handleGenerateItem(message());

    expect(respond).toHaveBeenCalledWith({
      type: 'ERROR',
      requestId: 'req-1',
      error: 'asset failed to decode',
    });
    expect(runGeneration).not.toHaveBeenCalled();
  });
});

describe('handleExportItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs prepare() before exporting, like generation does', async () => {
    const order: string[] = [];
    loadItemGenerator.mockReturnValue({
      prepare: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 10));
        order.push('prepare');
      }),
      export: vi.fn(async () => {
        order.push('export');
        return { data: new ArrayBuffer(0), fileName: 'x.stl' };
      }),
    });
    runExport.mockImplementation(async (_id: string, _type: string, fn: () => Promise<unknown>) => {
      await fn();
    });

    await handleExportItem({
      type: 'EXPORT_ITEM',
      payload: { requestId: 'req-1', item: message().payload.item, format: 'stl' },
    });

    expect(order).toEqual(['prepare', 'export']);
  });
});
