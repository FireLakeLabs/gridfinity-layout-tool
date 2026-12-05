import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

try {
  const { engines } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
  );
  if (process.versions.node.split('.')[0] !== engines.node.split('.')[0]) {
    process.stdout.write(
      `${JSON.stringify({ ok: false, errors: [{ message: `Gridfinity requires Node ${engines.node}. Found Node ${process.versions.node}. Select the repository version with mise or nvm use.` }] })}\n`
    );
    process.exitCode = 1;
  } else {
    // The CLI uses defaults and has no browser storage.
    delete globalThis.localStorage;
    process.env.TSX_DISABLE_CACHE = '1';
    const { register } = await import('tsx/esm/api');
    register({ tsconfig: fileURLToPath(new URL('../../tsconfig.app.json', import.meta.url)) });
    await import('./main.ts');
  }
} catch (error) {
  process.stdout.write(
    `${JSON.stringify({ ok: false, errors: [{ message: error instanceof Error ? error.message : String(error) }] })}\n`
  );
  process.exitCode = 2;
}
