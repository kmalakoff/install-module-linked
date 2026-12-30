import fs from 'fs';
import lockfile from 'lockfile';
import path from 'path';
import Queue from 'queue-cb';
import { stagedCache, staleStaging } from 'staged-cache';
import type { EnsureCachedCallback } from '../types.ts';
import getSpecifier from './get-specifier.ts';
import { default as install } from './install.ts';
import parse from './parse-install-string.ts';
import renameWithFallback from './rename-with-fallback.ts';
import type { ResolvedOptions } from './resolve-options.ts';

const LOCK_OPTIONS = {
  wait: 600000, // Wait up to 10 minutes for lock (npm installs can be slow)
  pollPeriod: 100, // Check every 100ms
  stale: 660000, // Consider locks stale after 11 minutes (must be > wait)
  retries: 3, // Retry 3 times on transient errors
};

// Entries live under this folder so an entry written by an older version (a package directory without its
// node_modules) is never read.
export const ENTRIES_DIR = 'v2';

// An entry is complete when its package.json exists: entries are moved into place whole.
function verifyEntry(entry: string, callback: (err: Error | null, valid?: boolean) => void): void {
  fs.stat(path.join(entry, 'package.json'), (err) => {
    if (err && err.code !== 'ENOENT' && err.code !== 'ENOTDIR') return callback(err);
    callback(null, !err);
  });
}

function removeLeftovers(dir: string, rm: ResolvedOptions['rm'], callback: () => void): void {
  staleStaging(dir, (err, leftovers) => {
    if (err || !leftovers || leftovers.length === 0) return callback();
    const queue = new Queue(1);
    for (const leftover of leftovers) queue.defer((cb) => rm(leftover, () => cb()));
    queue.await(() => callback());
  });
}

export default function ensureCached(installString: string, cachePath: string, options: ResolvedOptions, callback: EnsureCachedCallback) {
  getSpecifier(installString, options.fetchText, (err, specifier) => {
    if (err) return callback(err);
    const cachedAt = path.join(cachePath, ENTRIES_DIR, specifier as string);
    const lockPath = `${cachedAt}.lock`;
    const { name } = parse(installString);

    // Check if already cached AND complete (fast path, no lock needed)
    verifyEntry(cachedAt, (verifyErr, valid) => {
      if (verifyErr) return callback(verifyErr);
      if (valid) return callback(undefined, cachedAt);

      // Not cached or incomplete - acquire lock and install
      doLockedInstall();
    });

    function doLockedInstall() {
      // Ensure lock file's parent directory exists (handles scoped packages like @scope/pkg)
      options.mkdir(path.dirname(lockPath), (mkdirErr: Error | null) => {
        if (mkdirErr) return callback(mkdirErr);

        const startTime = Date.now();

        // Retry loop for Windows EPERM - treat it like EEXIST (lock held by another process)
        function tryLock(cb: (err?: Error | null) => void) {
          lockfile.lock(lockPath, { ...LOCK_OPTIONS }, (lockErr: Error | null) => {
            if (lockErr && (lockErr as NodeJS.ErrnoException).code === 'EPERM' && Date.now() - startTime < LOCK_OPTIONS.wait) {
              setTimeout(() => tryLock(cb), LOCK_OPTIONS.pollPeriod);
              return;
            }
            cb(lockErr);
          });
        }

        tryLock((lockErr) => {
          if (lockErr) return callback(lockErr);

          // Single exit point - always unlock before calling back
          function done(err?: Error | null) {
            lockfile.unlock(lockPath, () => callback(err, err ? undefined : cachedAt));
          }

          // Remove what killed builds left in this folder (holding the lock, so no live build of this entry is touched);
          // stagedCache then re-checks the entry, so one that appeared while we waited for the lock is kept
          removeLeftovers(path.dirname(cachedAt), options.rm, () => stagedCache(cachedAt, { verify: verifyEntry, build }, (stageErr) => done(stageErr)));
        });
      });
    }

    // Assembles the finished entry at `staging`: the package, with its dependencies in node_modules.
    function build(staging: string, cb: (err?: Error | null) => void) {
      // A name in staging's own form, so staleStaging lists it if this process is killed mid-build
      const work = path.join(path.dirname(staging), `.work-${path.basename(staging).slice(1)}`);
      const workModulePath = path.join(work, 'node_modules', ...name.split('/'));

      const queue = new Queue(1);
      queue.defer((cb) => options.mkdir(work, (err) => cb(err)));
      queue.defer((cb) => fs.writeFile(path.join(work, 'package.json'), '{}', 'utf8', (err) => cb(err)));
      queue.defer((cb) => install(specifier as string, work, options, cb));
      queue.defer((qcb) => {
        // Verify npm actually created the package directory - npm may silently skip
        // installation (exit 0) when platform doesn't match (os/cpu/libc fields)
        fs.stat(workModulePath, (statErr) => {
          if (statErr) return qcb(new Error(`Package directory not created by npm. This may happen when the package has platform restrictions (os/cpu/libc) that don't match the current system: ${workModulePath}`));
          qcb();
        });
      });
      queue.defer(renameWithFallback.bind(null, workModulePath, staging));
      queue.defer(renameWithFallback.bind(null, path.join(work, 'node_modules'), path.join(staging, 'node_modules')));
      queue.await((queueErr) => options.rm(work, () => cb(queueErr)));
    }
  });
}
