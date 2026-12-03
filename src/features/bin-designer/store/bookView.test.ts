import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BOOK_VIEW } from '@/shared/utils/bookMoves';
import { useBookViewStore } from './bookView';

describe('book view store', () => {
  beforeEach(() => {
    useBookViewStore.setState({ view: DEFAULT_BOOK_VIEW });
  });

  it('starts with the book open', () => {
    expect(useBookViewStore.getState().view).toEqual(DEFAULT_BOOK_VIEW);
  });

  it('keeps the lid angle across a change of pose', () => {
    useBookViewStore.getState().setOpenDeg(75);
    useBookViewStore.getState().setPose('plate');
    useBookViewStore.getState().setPose('open');
    expect(useBookViewStore.getState().view).toEqual({ pose: 'open', openDeg: 75 });
  });

  it('opens a closed or plated book when the angle is set', () => {
    useBookViewStore.getState().setPose('closed');
    useBookViewStore.getState().setOpenDeg(40);
    expect(useBookViewStore.getState().view).toEqual({ pose: 'open', openDeg: 40 });
  });

  it('leaves a lifted book lifted when the angle is set', () => {
    useBookViewStore.getState().setPose('exploded');
    useBookViewStore.getState().setOpenDeg(90);
    expect(useBookViewStore.getState().view).toEqual({ pose: 'exploded', openDeg: 90 });
  });

  it('holds the angle within the hinge travel', () => {
    useBookViewStore.getState().setOpenDeg(400);
    expect(useBookViewStore.getState().view.openDeg).toBe(180);
    useBookViewStore.getState().setOpenDeg(-5);
    expect(useBookViewStore.getState().view.openDeg).toBe(0);
  });
});
