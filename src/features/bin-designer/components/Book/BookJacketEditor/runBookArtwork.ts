import { bookArtworkWorkerUrl } from './bookArtworkWorkerUrl';
import type { BookArtworkJob, BookArtworkReply } from './bookArtworkJob';

export class BookArtworkTimeout extends Error {}

export async function runBookArtwork(
  job: BookArtworkJob,
  signal: AbortSignal
): Promise<BookArtworkReply> {
  signal.throwIfAborted();
  if (import.meta.env.MODE === 'test' && typeof Worker === 'undefined') {
    const { bookArtworkJob } = await import('./bookArtworkJob');
    return bookArtworkJob(job);
  }
  const worker = new Worker(bookArtworkWorkerUrl, {
    type: 'module',
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<BookArtworkReply>((resolve, reject) => {
      abort = () => reject(new DOMException('Artwork processing cancelled', 'AbortError'));
      signal.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => reject(new BookArtworkTimeout()), 45_000);
      worker.onmessage = ({ data }: MessageEvent<BookArtworkReply>) => resolve(data);
      worker.onerror = worker.onmessageerror = () => reject(new Error('Artwork processing failed'));
      worker.postMessage(job);
    });
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}
