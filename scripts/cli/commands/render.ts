import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheOptions, parseBed } from '../core/args';
import type { Command, CommandOptions } from '../core/args';
import { cacheOptionsFromArgs } from '../core/cache';
import { DEFAULT_BED, designResult } from '../core/component';
import type { ComponentType } from '../core/component';
import { outputDirectory } from '../core/output';
import { componentTypes, loadComponent } from '../core/registry';
import { UserError, userError } from '../core/result';
import { NAMED_VIEWS, renderContactSheet, renderPng } from '../render';
import type { NamedView } from '../render';

function parseViews(value: CommandOptions[string], type: ComponentType) {
  const names =
    typeof value === 'string' ? value.split(',').map((name) => name.trim()) : type.defaultViews;
  return [...new Set(names)].map((name) => {
    const fields = name.split(':');
    const first = fields[0];
    const camera = fields.at(1);
    const namedPose = Object.hasOwn(type.poses, first);
    const pose = namedPose ? first : type.defaultPose;
    const namedView = camera ?? (namedPose ? undefined : first);
    if (
      fields.length > 2 ||
      (camera !== undefined && !namedPose) ||
      (namedView !== undefined && !Object.hasOwn(NAMED_VIEWS, namedView))
    ) {
      userError(
        `Unknown render view "${name}". Choose a pose (${Object.keys(type.poses).join(', ')}), a camera (${Object.keys(NAMED_VIEWS).join(', ')}) or pose:camera.`,
        '--views'
      );
    }
    return {
      pose,
      view: namedView === undefined ? type.poses[pose] : NAMED_VIEWS[namedView as NamedView],
      name,
    };
  });
}

function parseSize(value: CommandOptions[string]) {
  const match = typeof value === 'string' ? /^(\d+)x(\d+)$/i.exec(value) : null;
  const width = match ? Number(match[1]) : 520;
  const height = match ? Number(match[2]) : 390;
  if ((value !== undefined && !match) || width < 1 || width > 1600 || height < 1 || height > 1600)
    userError(
      `Size "${String(value)}" must be WxH with dimensions from 1 to 1600 pixels`,
      '--size'
    );
  return { width, height };
}

export async function renderDesign([path]: readonly string[], options: CommandOptions) {
  if (options['contact-sheet'] && options['no-contact-sheet'])
    userError('Choose one contact sheet mode', '--contact-sheet');
  const bed = parseBed(options.bed, DEFAULT_BED);
  const size = parseSize(options.size);
  const draft = options.draft === true;
  const { design, type } = await loadComponent(path);
  const views = parseViews(options.views, type);
  const out = await outputDirectory(options.output);
  const items = [];
  for (const part of design.parts) {
    const inspected = await part.inspect(bed);
    if (inspected.bedIssue && views.some(({ pose }) => pose === type.platePose))
      throw new UserError([inspected.bedIssue]);
    if (!draft && inspected.meshIssues?.length) throw new UserError(inspected.meshIssues);
    const built = await inspected.mesh({ ...cacheOptionsFromArgs(options), draft });
    const tiles = views.flatMap(({ name, pose, view }) => {
      const posed = built.render(pose, view);
      return posed.map((tile, index) => ({
        ...tile,
        caption: [built.notice, posed.length > 1 || name === pose ? tile.caption : name]
          .filter(Boolean)
          .join(' / '),
        metadata: { view: name, pose, panel: posed.length > 1 ? index + 1 : undefined },
      }));
    });
    const dir = part.directory ? await outputDirectory(join(out, part.directory)) : out;
    const images = [];
    if (options['no-contact-sheet'] !== true) {
      const path = join(dir, 'contact-sheet.png');
      await writeFile(
        path,
        renderContactSheet(tiles, {
          ...size,
          edges: type.renderEdges,
          columns: tiles.length === 4 ? 2 : undefined,
        })
      );
      images.push({ path, views: tiles.map(({ metadata }) => metadata) });
    } else {
      for (const tile of tiles) {
        const { mesh, view, metadata } = tile;
        const suffix = metadata.panel === undefined ? '' : `-${metadata.panel}`;
        const path = join(dir, `${metadata.view.replace(':', '--')}${suffix}.png`);
        await writeFile(
          path,
          built.notice
            ? renderContactSheet([tile], size)
            : renderPng(mesh, { ...size, view, edges: type.renderEdges })
        );
        images.push({ path, views: [metadata] });
      }
    }
    items.push({
      ...inspected.facts,
      quality: built.quality,
      notice: built.notice,
      cacheHit: built.cacheHit,
      images,
    });
  }
  return designResult(design, items);
}

export const command: Command = {
  usage:
    'gridfinity render <design.json> -o <dir> [--views LIST] [--size WxH] [--contact-sheet | --no-contact-sheet] [--bed WxD] [--draft] [--cache-dir DIR | --no-cache]',
  summary:
    'Write a contact sheet by default, or individual PNGs with --no-contact-sheet. Each tile defaults to 520x390 pixels. Views accept a component pose, a named camera or pose:camera.',
  help: {
    views: Object.fromEntries(
      componentTypes.map((type) => [
        type.name,
        {
          poses: Object.keys(type.poses),
          cameras: Object.keys(NAMED_VIEWS),
          defaults: type.defaultViews,
        },
      ])
    ),
  },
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
