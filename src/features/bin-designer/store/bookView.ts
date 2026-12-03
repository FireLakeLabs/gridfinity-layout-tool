/**
 * How the book box preview is posed. View state, not design state: it stays
 * out of undo history and out of the saved design.
 */

import { create } from 'zustand';
import { BOOK_LID_MAX_OPEN_DEG, DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import type { BookView, BookViewPose } from '@/shared/utils/bookMoves';

interface BookViewState {
  view: BookView;
  setPose: (pose: BookViewPose) => void;
  /** Also shows the book open, since the angle means nothing in any other pose. */
  setOpenDeg: (openDeg: number) => void;
}

export const useBookViewStore = create<BookViewState>((set) => ({
  view: DEFAULT_BOOK_VIEW,
  setPose: (pose) => set((state) => ({ view: { ...state.view, pose } })),
  setOpenDeg: (openDeg) =>
    set((state) => ({
      view: {
        pose: state.view.pose === 'exploded' ? 'exploded' : 'open',
        openDeg: Math.min(BOOK_LID_MAX_OPEN_DEG, Math.max(0, openDeg)),
      },
    })),
}));
