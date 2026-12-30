import fs from 'fs';
import path from 'path';
import Queue from 'queue-cb';
import semver from 'semver';
import tempSuffix from 'temp-suffix';
import cache, { ENTRIES_DIR } from '../lib/cache.ts';
import parseInstallString from '../lib/parse-install-string.ts';
import resolveOptions from '../lib/resolve-options.ts';
import type { InstallCallback, InstallOptions } from '../types.ts';

const isWindows = process.platform === 'win32' || /^(msys|cygwin)$/.test(process.env.OSTYPE ?? '');
const symlinkType = isWindows ? 'junction' : 'dir';

// Installed: the caller's own folder or link outside the cache, or a working link into this version's cache entries
// (with `exact`, into this install string's entry). Other links into the cache are replaced: stale or half-built.
function isInstalled(dest: string, cachePath: string, exactInstallString: string | undefined, callback: (err: Error | null, installed?: boolean) => void): void {
  fs.lstat(dest, (lstatErr, lstats) => {
    if (lstatErr) return callback(null, false);
    if (!lstats.isSymbolicLink()) return callback(null, true);
    fs.readlink(dest, (linkErr, target) => {
      if (linkErr) return linkErr.code === 'ENOENT' ? callback(null, false) : callback(linkErr);
      const fold = (p: string) => (isWindows ? p.toLowerCase() : p);
      const resolvedTarget = fold(path.resolve(path.dirname(dest), target));
      const inside = (dir: string) => resolvedTarget.indexOf(fold(path.join(path.resolve(dir), path.sep))) === 0;
      if (!inside(cachePath)) return callback(null, true);
      if (!inside(path.join(cachePath, ENTRIES_DIR))) return callback(null, false);
      if (exactInstallString && resolvedTarget !== fold(path.resolve(cachePath, ENTRIES_DIR, exactInstallString))) return callback(null, false);
      fs.stat(dest, (statErr) => callback(null, !statErr));
    });
  });
}

export default function installModule(installString: string, nodeModulesPath: string, options: InstallOptions, callback: InstallCallback): void {
  const resolved = resolveOptions(options);
  const { name, version } = parseInstallString(installString);
  if (resolved.exact && !(version && semver.valid(version))) return callback(new Error(`exact requires an exact version: ${installString}`));
  const dest = path.join(nodeModulesPath, ...name.split('/'));

  isInstalled(dest, resolved.cachePath, resolved.exact ? installString : undefined, (installedErr, installed) => {
    if (installedErr) return callback(installedErr);
    if (installed) return callback(undefined, dest);

    cache(installString, resolved.cachePath, resolved, (err, cachedAt) => {
      if (err) {
        console.log(`Could not install: ${installString}. Message: ${err.message}`);
        return callback(err);
      }

      // Use temp symlink + atomic rename to avoid cross-process race conditions
      const tempDest = tempSuffix(dest);
      const queue = new Queue(1);
      queue.defer((cb) => resolved.mkdir(path.dirname(dest), (err) => cb(err)));
      // Only a link left by an older version (or a dangling one) can be at dest here; a caller's own folder returned above
      queue.defer((cb) => fs.lstat(dest, (err) => (err ? cb() : resolved.rm(dest, (rmErr) => cb(rmErr)))));
      queue.defer((cb) => fs.symlink(cachedAt as string, tempDest, symlinkType, (err) => cb(err)));
      queue.defer((cb) => {
        fs.rename(tempDest, dest, (err) => {
          // If rename fails because dest exists, another process won - that's ok
          if (err && ['EEXIST', 'ENOTEMPTY', 'EPERM'].indexOf(err.code ?? '') >= 0) {
            resolved.rm(tempDest, () => cb());
            return;
          }
          cb(err);
        });
      });
      queue.await((err) => {
        err ? resolved.rm(tempDest, () => callback(err)) : callback(undefined, dest);
      });
    });
  });
}

// Sync worker child entry: workers/sync.ts spawns this file directly with a
// JSON payload as argv[2]; the installed path is written to stdout.
if (typeof require !== 'undefined' && require.main === module) {
  const data = JSON.parse(process.argv[2] ?? '{}') as { installString: string; nodeModulesPath: string; cachePath?: string; workerModule?: string; exact?: boolean };
  installModule(data.installString, data.nodeModulesPath, { cachePath: data.cachePath, workerModule: data.workerModule, exact: data.exact }, (err, dest) => {
    if (err) {
      console.error(err.message);
      process.exit(1);
    }
    process.stdout.write(`${dest}\n`);
  });
}
