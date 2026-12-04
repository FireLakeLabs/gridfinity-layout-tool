import type { ImportedMeshStructure, ItemEnvelope } from '@/shared/types/item';

export function assemblyExportFileName(envelope: ItemEnvelope): string {
  return `workshop_${envelope.width}x${envelope.depth}`;
}

export function importedMeshExportFileName(
  envelope: ItemEnvelope,
  structure: ImportedMeshStructure
): string {
  const stem = structure.asset.name
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return stem || `imported_bin_${envelope.width}x${envelope.depth}`;
}
