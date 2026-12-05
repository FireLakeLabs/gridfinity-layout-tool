import { bookArtworkJob } from './bookArtworkJob';
import type { BookArtworkJob } from './bookArtworkJob';

self.onmessage = ({ data }: MessageEvent<BookArtworkJob>) => {
  self.postMessage(bookArtworkJob(data));
};
