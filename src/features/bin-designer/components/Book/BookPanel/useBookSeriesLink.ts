import { useEffect, useState } from 'react';
import { isOk } from '@/core/result';
import { designId } from '@/core/types';
import { loadDesign } from '../../../storage/DesignerStorage';
import { subscribe } from '../../../sync/designerEvents';
import type { SavedDesign } from '../../../types';

export function useBookSeriesLink(id: string | null) {
  const [link, setLink] = useState<{ row: SavedDesign; parent?: SavedDesign }>();

  useEffect(() => {
    if (!id) return;
    let revision = 0;
    const refresh = async () => {
      const request = ++revision;
      const read = await loadDesign(designId(id));
      if (!isOk(read) || request !== revision) return;
      const row = read.value;
      const parent = row.variantOf ? await loadDesign(row.variantOf) : undefined;
      if (request === revision)
        setLink({ row, parent: parent && isOk(parent) ? parent.value : undefined });
    };
    void refresh();
    const unsubscribe = subscribe((event) => {
      if (event.id === id) void refresh();
    });
    return () => {
      revision += 1;
      unsubscribe();
    };
  }, [id]);

  return link?.row.id === id ? link : undefined;
}
