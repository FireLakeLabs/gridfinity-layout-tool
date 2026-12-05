import { cacheOptions, parseBed } from '../core/args';
import type { Command, CommandOptions } from '../core/args';
import { cacheOptionsFromArgs } from '../core/cache';
import { DEFAULT_BED, designResult } from '../core/component';
import { loadComponent } from '../core/registry';
import { UserError, userError } from '../core/result';

export async function validate([path]: readonly string[], options: CommandOptions) {
  const bed = parseBed(options.bed, DEFAULT_BED);
  if (options.mesh && options.draft) userError('Choose one mesh quality', '--draft');
  const { design } = await loadComponent(path, bed);
  const items = [];
  const errors = [];
  for (const part of design.parts) {
    const summary = await part.inspect(bed);
    if (summary.designIssues?.length) errors.push(...summary.designIssues);
    if (summary.bedIssue) errors.push(summary.bedIssue);
    if (options.mesh && !summary.designIssues?.length && summary.meshIssues)
      errors.push(...summary.meshIssues);
    let mesh;
    if (options.mesh || options.draft) {
      const skipped = summary.designIssues?.length
        ? 'design validation'
        : summary.bedIssue
          ? 'bed fit'
          : options.mesh && summary.meshIssues?.length
            ? 'lettering'
            : undefined;
      if (skipped) {
        mesh = { skipped };
      } else {
        const { quality, cacheHit, triangleCount } = await summary.mesh({
          ...cacheOptionsFromArgs(options),
          draft: options.draft === true,
        });
        mesh = { quality, cacheHit, triangleCount };
      }
    }
    items.push({ ...summary.facts, mesh });
  }
  const result = designResult(design, items);
  if (errors.length) throw new UserError(errors, result);
  return result;
}

export const command: Command = {
  usage:
    'gridfinity validate <design.json> [--bed WxD] [--mesh | --draft] [--cache-dir DIR | --no-cache]',
  summary:
    'Resolve print dimensions and warnings. The bed defaults to 270x270 mm. --mesh builds exact geometry. --draft requests a proxy where supported.',
  positionals: 1,
  options: {
    bed: { type: 'string' },
    mesh: { type: 'boolean' },
    draft: { type: 'boolean' },
    ...cacheOptions,
  },
  run: validate,
};
