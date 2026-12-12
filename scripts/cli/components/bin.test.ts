import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
} from 'three';
import { parseSTL } from '@/shared/generation/stlParser';
import { loadBookFile } from './book';
import { buildBookDesignMesh } from './book/mesh';
import en from '@/i18n/locales/en';
import { exportBin } from '@/features/generation/worker/generators/binGenerator';
import { parseDesignJSON } from '@/features/bin-designer/utils/designJson';
import { buildSinglePiece3MF } from '@/features/bin-designer/utils/binDownloadHelpers';
import { currentThreeMFPrintSettings } from '@/features/bin-designer/utils/currentThreeMFPrintSettings';
import { expect, it } from 'vitest';
import { exportDesign } from '../commands/export';
import { renderDesign } from '../commands/render';
import { validate } from '../commands/validate';
import { componentNamed } from '../core/registry';

it('returns both schema and importer diagnostics for an invalid bin', async () => {
  const raw = JSON.parse(await readFile('docs/schemas/examples/bin-design-minimal.json', 'utf8'));
  raw.params.width = -1;
  raw.params.compartments.cols = 2;
  await expect(componentNamed('bin').load(raw)).rejects.toMatchObject({
    issues: expect.arrayContaining([
      expect.objectContaining({ path: '/params/width' }),
      expect.objectContaining({ path: '/params/compartments/cells' }),
    ]),
  });
});

it('dispatches a standalone bin through the app validator, generator and exporters', async () => {
  const output = await mkdtemp(join(tmpdir(), 'gridfinity-bin-cli-'));
  try {
    const path = 'docs/schemas/examples/bin-design-minimal.json';
    expect(await componentNamed('bin').describe(true)).toMatchObject({
      kind: 'bin',
      schema: { properties: { params: expect.any(Object) } },
    });
    expect(await validate([path], { mesh: true })).toMatchObject({
      kind: 'bin',
      bins: [
        {
          sizeMm: { x: 83.5, y: 83.5, z: 25.4 },
          mesh: { quality: 'exact', triangleCount: expect.any(Number) },
        },
      ],
    });
    const rendered = await renderDesign([path], { output, size: '160x120' });
    expect((await readFile(rendered.bins[0].images[0].path)).subarray(1, 4).toString()).toBe('PNG');
    for (const format of ['3mf', 'stl', 'step']) {
      const result = await exportDesign([path], { output, format });
      const file = result.bins[0].files[0];
      expect(file.path).toMatch(new RegExp(`\\.${format}$`));
      const actual = await readFile(file.path);
      expect(actual.length).toBeGreaterThan(84);
      if (format === '3mf') {
        const { design } = parseDesignJSON(await readFile(path, 'utf8'), (key) => en[key] ?? key);
        if (!design) throw new Error('Invalid bin fixture');
        const piece = await exportBin(design.params, 'stl');
        const blob = buildSinglePiece3MF(
          piece.data,
          piece.faceGroups,
          design.params,
          design.name,
          currentThreeMFPrintSettings(design.params),
          true
        );
        expect(unzipSync(actual)).toEqual(unzipSync(new Uint8Array(await blob.arrayBuffer())));
      }
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}, 120_000);

it('reports dropped shelf captions and the real divided cavity in the guide design', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gridfinity-bin-labels-'));
  try {
    const path = join(dir, 'design.json');
    const guide = await readFile('scripts/cli/GUIDE.md', 'utf8');
    const example = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)]
      .map(
        ([, json]) =>
          JSON.parse(json) as {
            name: string;
            params: { label: { depth: number }; compartments: { floorRaises?: (number | null)[] } };
          }
      )
      .find(({ name }) => name === 'Fastener sorter');
    if (!example) throw new Error('Missing fastener sorter example');
    await writeFile(path, JSON.stringify(example));
    const [roomy] = (await validate([path], { mesh: true })).bins;
    expect(roomy).toMatchObject({ warnings: [{ message: expect.any(String) }] });
    const bay = getFit(roomy, 0);
    const stl = await exportedMesh(path, dir);
    const floorZ = firstHit(stl, [-20, 0, 100], [0, 0, -1]).z;
    const floorEdges = rayHits(stl, [-20, 0, floorZ + 0.05], [0, 1, 0], [0, -1, 0]);
    const throatEdges = rayHits(stl, [-20, 0, 34.4], [0, 1, 0], [0, -1, 0]);
    if (bay.belowLip === null) throw new Error('Missing lip support height');
    const supportStart = floorZ + bay.belowLip;
    const beforeLip = firstHit(stl, [-20, 0, supportStart - 0.05], [0, -1, 0]).y;
    const atLip = firstHit(stl, [-20, 0, supportStart + 0.1], [0, -1, 0]).y;
    expect(beforeLip).toBeCloseTo(floorEdges[1].y, 2);
    expect(atLip).toBeGreaterThan(beforeLip);
    const shelfEdge = firstHit(stl, [-20, 0, 33.4], [0, 1, 0]).y;
    expect(bay.floor?.depth).toBeCloseTo(floorEdges[0].y - floorEdges[1].y, 2);
    expect(bay.opening?.depth).toBeCloseTo(throatEdges[0].y - throatEdges[1].y, 2);
    expect(bay.shelf?.clearDepth).toBeCloseTo(shelfEdge - throatEdges[1].y, 1);
    const supportZ = firstHit(stl, [-20, 40.45, floorZ + 0.05], [0, 0, 1]).z;
    expect(bay.shelf?.heightUnder).toBeCloseTo(supportZ - floorZ, 0);
    expect(bay.obstructions).toEqual(
      expect.arrayContaining(['stacking lip', 'label shelf and supports'])
    );
    example.params.label.depth = 8;
    example.params.compartments.floorRaises = [null, 22];
    await writeFile(path, JSON.stringify(example));
    const [shallow] = (await validate([path], { mesh: true })).bins;
    expect(shallow).toMatchObject({
      mesh: { quality: 'exact' },
      warnings: expect.arrayContaining([
        {
          path: '/params/compartments/compartmentTexts/0',
          message: expect.stringMatching(/M3.*does not fit.*8 mm shelf/),
        },
        {
          path: '/params/compartments/compartmentTexts/1',
          message: expect.stringMatching(/M4.*does not fit.*8 mm shelf/),
        },
      ]),
    });
    const raisedMesh = await exportedMesh(path, dir);
    const raisedFloor = firstHit(raisedMesh, [20, 0, 100], [0, 0, -1]).z;
    const raised = getFit(shallow, 1);
    expect(getFit(roomy, 1).height - raised.height).toBeCloseTo(raisedFloor - floorZ, 2);
    expect(raised.shelf).toMatchObject({ heightUnder: 0, reachesFloor: true });
    const [raisedBack, raisedFront] = rayHits(
      raisedMesh,
      [20, 0, raisedFloor + 0.01],
      [0, 1, 0],
      [0, -1, 0]
    );
    expect(raised.floor?.depth).toBeCloseTo(raisedBack.y - raisedFront.y, 1);

    await writeFile(
      path,
      JSON.stringify({
        ...example,
        params: { ...example.params, interiorFilletMm: 2 },
      })
    );
    const [filleted] = (await validate([path], {})).bins;
    const filletedMesh = await exportedMesh(path, dir);
    const [filletedBack, filletedFront] = rayHits(
      filletedMesh,
      [20, 0, raisedFloor + 0.01],
      [0, 1, 0],
      [0, -1, 0]
    );
    const measuredDepth = filletedBack.y - filletedFront.y;
    expect(getFit(filleted, 1).floor?.depth).toBeLessThanOrEqual(measuredDepth);
    expect(getFit(filleted, 1).floor?.depth).toBeCloseTo(measuredDepth, 0);

    const compact = (await componentNamed('bin').describe()) as { examples: { labelled: unknown } };
    await expect(componentNamed('bin').load(compact.examples.labelled)).resolves.toHaveProperty(
      'kind',
      'bin'
    );

    await writeFile(
      path,
      JSON.stringify({
        ...example,
        params: {
          ...example.params,
          label: { ...example.params.label, enabled: false },
          compartments: { ...example.params.compartments, floorRaises: undefined },
          overhang: {
            left: 8,
            right: 0,
            front: 0,
            back: 0,
            taper: { profile: 'chamfer', bandHeight: 12, left: 8, right: 0, front: 0, back: 0 },
          },
        },
      })
    );
    const [tapered] = (await validate([path], { mesh: true })).bins;
    const taperMesh = await exportedMesh(path, dir);
    const taperFloor = firstHit(taperMesh, [-25, 0, 100], [0, 0, -1]).z;
    const floorSides = rayHits(taperMesh, [-25, 0, taperFloor + 0.01], [1, 0, 0], [-1, 0, 0]);
    const upperSides = rayHits(taperMesh, [-25, 0, 20], [1, 0, 0], [-1, 0, 0]);
    const taperFit = getFit(tapered, 0);
    expect(taperFit.floor?.width).toBeCloseTo(floorSides[0].x - floorSides[1].x, 1);
    expect(taperFit.floor?.width).toBeLessThan(upperSides[0].x - upperSides[1].x);
    expect(taperFit.obstructions).toContain('wall taper');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 120_000);

type Point = readonly [number, number, number];
type Fit = {
  opening: { width: number; depth: number } | null;
  floor: { width: number; depth: number } | null;
  shelf: { clearDepth: number; heightUnder: number } | null;
  height: number;
  belowLip: number | null;
  obstructions: string[];
};

function getFit(bin: unknown, id: number) {
  const compartment = (bin as { compartments: { id: number; insideMm: Fit }[] }).compartments.find(
    (item) => item.id === id
  );
  if (!compartment) throw new Error(`Missing compartment ${id}`);
  return compartment.insideMm;
}

function triangleMesh(vertices: Float32Array, indices?: Uint32Array) {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(vertices, 3));
  if (indices) geometry.setIndex(new BufferAttribute(indices, 1));
  return new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
}

async function exportedMesh(path: string, output: string) {
  const result = await exportDesign([path], { output, format: 'stl' });
  const stl = await readFile(result.bins[0].files[0].path);
  const parsed = parseSTL(Uint8Array.from(stl).buffer);
  if (!parsed.ok) throw new Error('Invalid exported STL');
  return triangleMesh(parsed.value.vertices);
}

function firstHit(mesh: Mesh, origin: Point, direction: Point) {
  const hit = new Raycaster(new Vector3(...origin), new Vector3(...direction)).intersectObject(
    mesh
  )[0];
  if (!hit) throw new Error(`Missing surface from ${origin} toward ${direction}`);
  return hit.point;
}

function rayHits(mesh: Mesh, origin: Point, ...directions: Point[]) {
  return directions.map((direction) => firstHit(mesh, origin, direction));
}

it('measures the rim and floor of a generated Book box bin', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gridfinity-book-bin-fit-'));
  try {
    const path = join(dir, 'book.json');
    const described = (await componentNamed('book').describe()) as { examples: { full: unknown } };
    await writeFile(path, JSON.stringify(described.examples.full));
    const report = await validate([path], { mesh: true, 'no-cache': true });
    const [printed] = (report.books[0] as unknown as { contents: { bins: { insideMm: Fit }[] } })
      .contents.bins;
    const [{ structure }] = (await loadBookFile(path)).books;
    const { bins } = await buildBookDesignMesh(structure, { noCache: true });
    const mesh = triangleMesh(bins[0].mesh.vertices, bins[0].mesh.indices);
    const floorZ = firstHit(mesh, [0, 0, 100], [0, 0, -1]).z;
    const [floorRight, floorLeft] = rayHits(mesh, [0, 0, floorZ + 0.05], [1, 0, 0], [-1, 0, 0]);
    const [rimRight, rimLeft] = rayHits(mesh, [0, 0, 27.4], [1, 0, 0], [-1, 0, 0]);
    expect(printed.insideMm.floor?.width).toBeCloseTo(floorRight.x - floorLeft.x, 2);
    expect(printed.insideMm.opening?.width).toBeCloseTo(rimRight.x - rimLeft.x, 2);
    expect(printed.insideMm.opening?.width).toBeLessThan(floorRight.x - floorLeft.x);
    const [floorBack, floorFront] = rayHits(mesh, [0, 0, floorZ + 0.05], [0, 1, 0], [0, -1, 0]);
    const [rimBack, rimFront] = rayHits(mesh, [0, 0, 27.4], [0, 1, 0], [0, -1, 0]);
    expect(printed.insideMm.floor?.depth).toBeCloseTo(floorBack.y - floorFront.y, 2);
    expect(printed.insideMm.opening?.depth).toBeCloseTo(rimBack.y - rimFront.y, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 120_000);
