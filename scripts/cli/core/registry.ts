import { book } from '../components/book';
import { bin } from '../components/bin';
import type { Bed, ComponentType } from './component';
import { readDesign } from './design';
import { userError } from './result';

export const componentTypes: readonly ComponentType[] = [book, bin];

export function componentNamed(name: string): ComponentType {
  return (
    componentTypes.find((type) => type.name === name) ??
    userError(
      `Unknown design kind "${name}". Choose ${componentTypes.map((type) => type.name).join(', ')}.`,
      'kind'
    )
  );
}

export async function loadComponent(path: string, diagnosticBed?: Bed) {
  const raw = await readDesign(path);
  const marker = raw && typeof raw === 'object' && 'type' in raw ? raw.type : undefined;
  const type = componentTypes.find(
    (entry) => typeof marker === 'string' && entry.markers.includes(marker)
  );
  if (!type)
    userError(
      `Unsupported design type ${marker === undefined ? '(missing)' : JSON.stringify(marker)}. Use ${componentTypes.flatMap((entry) => entry.markers).join(', ')}.`,
      '/type'
    );
  return { type, design: await type.load(raw, diagnosticBed) };
}
