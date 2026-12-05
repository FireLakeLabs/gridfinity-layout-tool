import type { BookArtworkJob, BookArtworkReply } from './bookArtworkJob';

export async function runBookArtwork(job: BookArtworkJob): Promise<BookArtworkReply> {
  if (import.meta.env.MODE === 'test' && typeof Worker === 'undefined') {
    const { bookArtworkJob } = await import('./bookArtworkJob');
    return bookArtworkJob(job);
  }
  const worker = new Worker(new URL('./bookArtwork.worker.ts', import.meta.url), {
    type: 'module',
  });
  try {
    return await new Promise<BookArtworkReply>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<BookArtworkReply>) => resolve(data);
      worker.onerror = () => reject(new Error('Artwork processing failed'));
      worker.postMessage(job);
    });
  } finally {
    worker.terminate();
  }
}
