import { useEffect, useState } from 'react';
import { dispatchSyntheticPopstate } from './useDesignerRouting';
import { useFeatureFlag } from './useFeatureFlag';

function isBookshelfPath(): boolean {
  return /^\/books\/?$/.test(window.location.pathname);
}

export function navigateToBookshelf(): void {
  window.history.pushState(null, '', '/books');
  dispatchSyntheticPopstate();
}

export function useBookshelfRouting(): { available: boolean; isBookshelfRoute: boolean } {
  const available = useFeatureFlag('book_box');
  const [onShelf, setOnShelf] = useState(isBookshelfPath);
  useEffect(() => {
    const read = () => setOnShelf(isBookshelfPath());
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  return { available, isBookshelfRoute: available && onShelf };
}
