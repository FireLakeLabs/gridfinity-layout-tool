import { book } from '../components/book';
import { bin } from '../components/bin';
import type { Bed, ComponentType } from './component';
import { readDesign } from './design';
import { userError } from './result';

const types: readonly ComponentType[] = [book, bin];

export function componentNamed(name: string): ComponentType {
  return (
    types.find((type) => type.name === name) ??
    userError(
      `Unknown design kind "${name}". Choose ${types.map((type) => type.name).join(', ')}.`,
      'kind'
    )
  );
}

export async function loadComponent(path: string, diagnosticBed?: Bed) {
  const raw = await readDesign(path);
  const marker = raw && typeof raw === 'object' && 'type' in raw ? raw.type : undefined;
  const type = types.find((entry) => typeof marker === 'string' && entry.markers.includes(marker));
  if (!type)
    userError(
      `Unsupported design type ${marker === undefined ? '(missing)' : JSON.stringify(marker)}. Use ${types.flatMap((entry) => entry.markers).join(', ')}.`,
      '/type'
    );
  return { type, design: await type.load(raw, diagnosticBed) };
}
