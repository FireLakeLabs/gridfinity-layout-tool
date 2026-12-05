import type { MeshCacheOptions } from './cache';
import type { CliIssue } from './result';
import type { ContactSheetTile, RenderView } from '../render';

export interface Bed {
  readonly x: number;
  readonly y: number;
}
export type Format = '3mf' | 'stl' | 'step';

export interface ComponentMesh {
  readonly quality: 'exact' | 'draft';
  readonly cacheHit: boolean;
  readonly triangleCount: number;
  readonly notice?: string;
  render(pose: string, view: RenderView): readonly ContactSheetTile[];
}

export interface ComponentFile {
  readonly fileName: string;
  readonly data: Uint8Array;
  readonly triangleCount: number | null;
  readonly sizeMm: Bed;
}

export interface ComponentInspection {
  readonly facts: Readonly<Record<string, unknown>>;
  readonly designIssues?: readonly CliIssue[];
  readonly bedIssue?: CliIssue;
  readonly meshIssues?: readonly CliIssue[];
  mesh(options: MeshCacheOptions & { draft?: boolean }): Promise<ComponentMesh>;
  export(
    format: Format,
    options: MeshCacheOptions
  ): Promise<{
    readonly files: readonly ComponentFile[];
    readonly cacheHit: boolean | null;
    readonly notices?: readonly string[];
  }>;
}

export interface ComponentDesign {
  readonly kind: string;
  readonly resultKey: string;
  readonly parts: readonly {
    readonly directory?: string;
    inspect(bed: Bed): Promise<ComponentInspection>;
  }[];
}

export interface ComponentType {
  readonly name: string;
  readonly markers: readonly string[];
  readonly poses: Readonly<Record<string, RenderView>>;
  readonly defaultPose: string;
  readonly defaultViews: readonly string[];
  readonly platePose?: string;
  readonly renderEdges?: boolean;
  load(raw: unknown, diagnosticBed?: Bed): ComponentDesign | Promise<ComponentDesign>;
  describe(fullSchema?: boolean): Promise<unknown>;
}

export const DEFAULT_BED: Bed = { x: 270, y: 270 };

export function designResult<T>(design: ComponentDesign, items: readonly T[]) {
  return Object.assign(Object.fromEntries<readonly T[]>([[design.resultKey, items]]), {
    kind: design.kind,
  });
}
