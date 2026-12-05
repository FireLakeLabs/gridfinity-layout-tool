import { afterEach, expect, it, vi } from 'vitest';
import { BookArtworkTimeout, runBookArtwork } from './runBookArtwork';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(['superseded', 'timed out'] as const)('terminates a worker when %s', async (outcome) => {
  const terminate = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      postMessage() {}
      terminate = terminate;
    }
  );
  vi.useFakeTimers();
  const controller = new AbortController();
  const task = runBookArtwork({ kind: 'svg', bytes: new Uint8Array() }, controller.signal);
  const rejection =
    outcome === 'timed out'
      ? expect(task).rejects.toBeInstanceOf(BookArtworkTimeout)
      : expect(task).rejects.toMatchObject({ name: 'AbortError' });
  if (outcome === 'timed out') await vi.advanceTimersByTimeAsync(45_000);
  else controller.abort();
  await rejection;
  expect(terminate).toHaveBeenCalledExactlyOnceWith();
});
