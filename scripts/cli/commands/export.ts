import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheOptions, parseBed } from '../core/args';
import type { Command, CommandOptions } from '../core/args';
import { cacheOptionsFromArgs } from '../core/cache';
import { DEFAULT_BED, designResult } from '../core/component';
import { outputDirectory } from '../core/output';
import { loadComponent } from '../core/registry';
import { UserError, userError } from '../core/result';

export async function exportDesign([path]: readonly string[], options: CommandOptions) {
  if (typeof options.output !== 'string' || !options.output)
    userError('Supply an output directory with -o', '--output');
  const format = options.format ?? '3mf';
  if (format !== '3mf' && format !== 'stl' && format !== 'step') {
    userError(`Format "${String(format)}" must be 3mf, stl or step`, '--format');
  }
  const bed = parseBed(options.bed, DEFAULT_BED);
  const { design } = await loadComponent(path);
  const out = await outputDirectory(options.output);
  const summaries = await Promise.all(design.parts.map((part) => part.inspect(bed)));
  for (const summary of summaries) {
    if (summary.bedIssue) throw new UserError([summary.bedIssue]);
    if (summary.meshIssues?.length) throw new UserError(summary.meshIssues);
  }
  const runDirectory = await mkdtemp(join(out, 'export-'));
  const items = [];
  for (const [index, part] of design.parts.entries()) {
    const summary = summaries[index];
    const { files, cacheHit, notices } = await summary.export(
      format,
      cacheOptionsFromArgs(options)
    );
    const dir = part.directory
      ? await outputDirectory(join(runDirectory, part.directory))
      : runDirectory;
    const written = [];
    for (const { fileName, data, triangleCount, sizeMm } of files) {
      const path = join(dir, fileName);
      await writeFile(path, data);
      written.push({ path, sizeMm, triangleCount });
    }
    items.push({ ...summary.facts, cacheHit, notices, files: written });
  }
  return Object.assign(designResult(design, items), { format, directory: runDirectory });
}

export const command: Command = {
  usage:
    'gridfinity export <design.json> -o <dir> [--format 3mf|stl|step] [--bed WxD] [--cache-dir DIR | --no-cache]',
  summary:
    'Write print files in a fresh output subdirectory. Defaults to 3MF and a 270x270 mm bed. STL and STEP carry no colour.',
  positionals: 1,
  options: {
    output: { type: 'string', short: 'o' },
    format: { type: 'string' },
    bed: { type: 'string' },
    ...cacheOptions,
  },
  run: exportDesign,
};
