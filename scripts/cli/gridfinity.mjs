import { fileURLToPath } from 'node:url';

process.env.TSX_DISABLE_CACHE = '1';
const { register } = await import('tsx/esm/api');
register({ tsconfig: fileURLToPath(new URL('../../tsconfig.app.json', import.meta.url)) });
await import('./main.ts');
