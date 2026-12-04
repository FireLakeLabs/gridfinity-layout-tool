import { componentNamed } from '../core/registry';
import type { Command } from '../core/args';

export const command: Command = {
  usage: 'gridfinity describe <kind>',
  summary: 'Describe a component schema, defaults and examples.',
  positionals: 1,
  run: ([kind]) => componentNamed(kind).describe(),
};
