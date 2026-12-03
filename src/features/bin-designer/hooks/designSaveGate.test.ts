import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetDesignSaveGate,
  registerOpenDesignFlush,
  settleDesignSaves,
  trackDesignWrite,
} from './designSaveGate';

describe('designSaveGate', () => {
  beforeEach(() => {
    _resetDesignSaveGate();
  });

  it('settles at once when nothing autosaves', async () => {
    await expect(settleDesignSaves()).resolves.toBe(true);
  });

  it('asks every autosave to write, and waits for each', async () => {
    const landed: string[] = [];
    const write = (name: string, ms: number): Promise<boolean> =>
      new Promise((resolve) =>
        setTimeout(() => {
          landed.push(name);
          resolve(true);
        }, ms)
      );
    const bin = vi.fn().mockImplementationOnce(() => trackDesignWrite(write('bin', 5)));
    const book = vi.fn().mockImplementationOnce(() => trackDesignWrite(write('book', 15)));
    registerOpenDesignFlush(bin);
    registerOpenDesignFlush(book);

    await expect(settleDesignSaves()).resolves.toBe(true);
    expect(landed).toEqual(['bin', 'book']);
    // A second round found nothing left to write.
    expect(bin).toHaveBeenCalledTimes(2);
    expect(book).toHaveBeenCalledTimes(2);
  });

  it('holds the switch back when one autosave could not write', async () => {
    registerOpenDesignFlush(
      vi.fn().mockImplementationOnce(() => trackDesignWrite(Promise.resolve(true)))
    );
    registerOpenDesignFlush(
      vi.fn().mockImplementationOnce(() => trackDesignWrite(Promise.resolve(false)))
    );
    await expect(settleDesignSaves()).resolves.toBe(false);
  });

  it('stops asking an autosave that has gone, and keeps asking the other', async () => {
    const gone = vi.fn();
    const kept = vi.fn();
    const unregister = registerOpenDesignFlush(gone);
    registerOpenDesignFlush(kept);
    unregister();

    await settleDesignSaves();
    expect(gone).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });
});
