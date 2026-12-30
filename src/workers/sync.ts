import path from 'path';
import url from 'url';
import type { ResolvedOptions } from '../lib/resolve-options.ts';

// `node -e`, `node -p` and stdin scripts define require and __filename as globals, so a typeof check alone
// sends the ESM build down the CJS branch there; only the CJS build has module-scoped bindings that differ from the globals.
const __dirname = path.dirname(typeof __filename !== 'undefined' && __filename !== global.__filename ? __filename : url.fileURLToPath(import.meta.url));

// Worker MUST always load from dist/cjs/ for old Node compatibility (works from both cjs and esm)
const workerPath = path.join(__dirname, '..', '..', 'cjs', 'workers', 'async.js');

export default function installModuleSync(installString: string, nodeModulesPath: string, options: ResolvedOptions): string | undefined {
  const data = JSON.stringify({
    installString,
    nodeModulesPath,
    cachePath: options.cachePath,
    workerModule: options.workerModule,
    exact: options.exact,
  });
  return options.syncExec(workerPath, data);
}
