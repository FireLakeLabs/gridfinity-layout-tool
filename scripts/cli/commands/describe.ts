import { componentNamed } from '../core/registry';
import type { Command } from '../core/args';

export const command: Command = {
  usage: 'gridfinity describe <kind> [--schema]',
  summary: 'Describe a component and its examples. Add --schema for the full bin schema.',
  options: { schema: { type: 'boolean' } },
  positionals: 1,
  run: ([kind], options) => componentNamed(kind).describe(options.schema === true),
};
