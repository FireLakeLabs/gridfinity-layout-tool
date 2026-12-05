import { Console } from 'node:console';
import { dispatch } from './core/args';
import type { CommandRegistry } from './core/args';
import { runCli } from './core/result';

const commands = {
  describe: () => import('./commands/describe'),
  validate: () => import('./commands/validate'),
  preset: () => import('./commands/preset'),
  export: () => import('./commands/export'),
  render: () => import('./commands/render'),
  'slice-check': () => import('./commands/sliceCheck'),
} satisfies CommandRegistry;

// Some kernel operations log diagnostics through the JavaScript console.
globalThis.console = new Console(process.stderr, process.stderr);
const { output, exitCode } = await runCli(() => dispatch(process.argv.slice(2), commands));
process.stdout.write(`${JSON.stringify(output)}\n`);
process.exitCode = exitCode;
