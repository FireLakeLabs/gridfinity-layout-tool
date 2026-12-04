import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BOOK_U1_BED } from '@/shared/utils/bookBinParams';
import { joinBookParts } from '@/shared/utils/bookMesh';
import {
  BOOK_IDENTITY_MOVE,
  bookPlacementMove,
  bookPlateCentres,
  composeBookMoves,
} from '@/shared/utils/bookMoves';
import type { BookMove } from '@/shared/utils/bookMoves';
import { cacheOptions, parseBed } from '../core/args';
import type { Command, CommandOptions } from '../core/args';
import { cacheOptionsFromArgs } from '../core/cache';
import { loadDesign } from '../core/design';
import { inspectBook, requireBed } from '../core/inspect';
import { buildBookDesignMesh } from '../core/mesh';
import type { BookDesignMesh } from '../core/mesh';
import { UserError, userError } from '../core/result';
import {
  BOOK_RENDER_VIEWS,
  NAMED_VIEWS,
  poseBookMesh,
  renderContactSheet,
  renderPng,
} from '../render';
import type { NamedView, RenderMesh, RenderView } from '../render';

type Pose = keyof typeof BOOK_RENDER_VIEWS;
const DRAFT_CAPTION = 'Draft - no decoration or bins';

function parseViews(value: CommandOptions[string]) {
  const names =
    typeof value === 'string'
      ? value.split(',').map((name) => name.trim())
      : ['closed', 'open', 'plate'];
  return [...new Set(names)].map((name) => {
    const parts = name.split(':');
    const first = parts[0];
    const camera = parts.at(1);
    const pose = Object.hasOwn(BOOK_RENDER_VIEWS, first) ? (first as Pose) : 'closed';
    const namedView = camera ?? (first === pose ? undefined : first);
    if (
      parts.length > 2 ||
      (camera !== undefined && first !== pose) ||
      (namedView !== undefined && !Object.hasOwn(NAMED_VIEWS, namedView))
    ) {
      userError(
        `Unknown render view "${name}". Use a pose, named view or pose:named-view.`,
        '--views'
      );
    }
    const view: RenderView =
      namedView === undefined ? BOOK_RENDER_VIEWS[pose] : NAMED_VIEWS[namedView as NamedView];
    return { pose, view, name };
  });
}

function parseSize(value: CommandOptions[string]) {
  const match = typeof value === 'string' ? /^(\d+)x(\d+)$/i.exec(value) : null;
  const width = match ? Number(match[1]) : 520;
  const height = match ? Number(match[2]) : 390;
  if ((value !== undefined && !match) || width < 1 || width > 1600 || height < 1 || height > 1600) {
    userError('Use --size WxH with dimensions from 1 to 1600 pixels', '--size');
  }
  return { width, height };
}

function renderMesh(
  built: BookDesignMesh,
  inspected: Awaited<ReturnType<typeof inspectBook>>,
  pose: Pose
): RenderMesh {
  const {
    plan,
    layout,
    report: { bedMm: bed },
  } = inspected;
  const draft = built.quality === 'draft';
  const plateLayout = draft ? layout.shell : layout.view;
  const shell = poseBookMesh(built.mesh, plan, { pose, bed, layout: plateLayout, draft });
  if (pose === 'closed' || built.bins.length === 0) return shell;

  const moves = new Map<string, BookMove>();
  if (pose === 'plate') {
    const centres = bookPlateCentres(plateLayout, bed);
    for (const [index, plate] of layout.bins.entries()) {
      for (const placement of plate.placements) {
        moves.set(
          placement.bin.id,
          composeBookMoves(bookPlacementMove(placement), {
            ...BOOK_IDENTITY_MOVE,
            t: [centres[layout.shell.plates.length + index], 0, 0],
          })
        );
      }
    }
  }
  const joined = joinBookParts([shell, ...built.bins.map(({ mesh }) => mesh)]);
  const groups = built.bins.map(({ bin, color, position }, index) => {
    const move = pose === 'plate' ? moves.get(bin.id) : { ...BOOK_IDENTITY_MOVE, t: position };
    if (!move) throw new Error(`Missing plate placement for bin "${bin.id}"`);
    return { ...joined.faceGroups[index + 1], name: bin.label || bin.id, color, move };
  });
  return { ...joined, groups: [...shell.groups, ...groups] };
}

async function renderDesign([path]: readonly string[], options: CommandOptions) {
  if (typeof options.output !== 'string' || !options.output)
    userError('Supply an output directory with -o', '--output');
  if (options['contact-sheet'] && options['no-contact-sheet'])
    userError('Choose one contact sheet mode', '--contact-sheet');
  const bed = parseBed(options.bed, BOOK_U1_BED);
  const size = parseSize(options.size);
  const views = parseViews(options.views);
  const draft = options.draft === true;
  const design = await loadDesign(path);
  const books = [];
  for (const [index, book] of design.books.entries()) {
    const inspected = await inspectBook(book, bed);
    if (views.some(({ pose }) => pose === 'plate')) requireBed(inspected);
    if (!draft && inspected.lettering.length) throw new UserError(inspected.lettering);
    const built = await buildBookDesignMesh(book.structure, {
      ...cacheOptionsFromArgs(options),
      draft,
    });
    const meshes = new Map<Pose, RenderMesh>();
    const tiles = views.map(({ name, pose, view }) => {
      const mesh = meshes.get(pose) ?? renderMesh(built, inspected, pose);
      meshes.set(pose, mesh);
      return {
        mesh,
        view,
        caption: draft
          ? DRAFT_CAPTION
          : name === pose
            ? pose
            : `${pose} / ${name.split(':').at(-1)}`,
        metadata: { view: name, pose },
      };
    });
    const dir = resolve(
      options.output,
      ...(design.kind === 'book-series' ? [`book-${index + 1}`] : [])
    );
    await mkdir(dir, { recursive: true });
    const images = [];
    if (options['no-contact-sheet'] !== true) {
      const path = join(dir, 'contact-sheet.png');
      await writeFile(
        path,
        renderContactSheet(tiles, { ...size, columns: tiles.length === 4 ? 2 : undefined })
      );
      images.push({ path, views: tiles.map(({ metadata }) => metadata) });
    } else {
      for (const { mesh, view, caption, metadata } of tiles) {
        const path = join(dir, `${metadata.view.replace(':', '--')}.png`);
        const data = draft
          ? renderContactSheet([{ mesh, view, caption }], size)
          : renderPng(mesh, { ...size, view });
        await writeFile(path, data);
        images.push({ path, views: [metadata] });
      }
    }
    books.push({
      name: book.name,
      closedSizeMm: inspected.report.closedSizeMm,
      warnings: inspected.report.warnings,
      quality: built.quality,
      notice: draft ? DRAFT_CAPTION : undefined,
      cacheHit: built.cacheHit,
      images,
    });
  }
  return { kind: design.kind, books };
}

export const command: Command = {
  usage:
    'gridfinity render <design.json> -o <dir> [--views LIST] [--size WxH] [--contact-sheet | --no-contact-sheet] [--bed WxD] [--draft] [--cache-dir DIR | --no-cache]',
  summary:
    'Render closed, open and plate views in one sheet by default. Use comma-separated poses (closed, open, plate), cameras (three-quarter-front, three-quarter-back, top, bottom, front), or pose:camera. --draft uses a proxy without decoration or bins.',
  positionals: 1,
  options: {
    output: { type: 'string', short: 'o' },
    views: { type: 'string' },
    size: { type: 'string' },
    bed: { type: 'string' },
    draft: { type: 'boolean' },
    'contact-sheet': { type: 'boolean' },
    'no-contact-sheet': { type: 'boolean' },
    ...cacheOptions,
  },
  run: renderDesign,
};
