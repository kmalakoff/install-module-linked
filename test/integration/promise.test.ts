// These tests reach the network: they install real packages from the npm registry.
import assert from 'assert';
import fs from 'fs';
import { safeRm } from 'fs-remove-compat';
import installModule, { resolveSpecifier } from 'install-module-linked';
import path from 'path';
import Queue from 'queue-cb';
import url from 'url';
import cacheEntries from '../lib/cache-entries.ts';

const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '..', '..', '.tmp', 'promise');
const CACHE_DIR = path.join(TMP_DIR, 'cache');
const NODE_MODULES = path.join(TMP_DIR, 'node_modules');
const STRESS_COUNT = 10;

const installedVersion = (name: string) => JSON.parse(fs.readFileSync(path.join(NODE_MODULES, name, 'package.json'), 'utf8')).version;
const noLookup = (_url: string, callback: (err: Error | null) => void) => callback(new Error('no registry lookup expected'));

describe('install-module-linked (promise)', () => {
  describe('setup tests', () => {
    beforeEach((cb) => {
      const queue = new Queue(1);
      queue.defer((cb) => safeRm(TMP_DIR, (err) => cb(err)));
      queue.defer((cb) => fs.mkdir(NODE_MODULES, { recursive: true }, (err) => cb(err)));
      queue.await(cb);
    });
    after((cb) => safeRm(TMP_DIR, cb));

    it('install exact version without a registry lookup', async () => {
      const fetchText = (_url: string, callback: (err: Error | null) => void) => callback(new Error('no registry lookup expected'));
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, fetchText });
      assert.equal(JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8')).version, '1.0.0');
    });

    it('install range resolves the matching version', async () => {
      await installModule('resolve-once@0.6.x', NODE_MODULES, { cachePath: CACHE_DIR });
      assert.equal(JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8')).version, '0.6.21');
      assert.deepEqual(cacheEntries(CACHE_DIR), ['resolve-once@0.6.21']);
    });

    it('install dist-tag resolves the tagged version', async () => {
      await installModule('resolve-once', NODE_MODULES, { cachePath: CACHE_DIR });
      await installModule('resolve-once@latest', path.join(TMP_DIR, 'tagged', 'node_modules'), { cachePath: CACHE_DIR });
      const latest = JSON.parse(fs.readFileSync(path.join(TMP_DIR, 'tagged', 'node_modules', 'resolve-once', 'package.json'), 'utf8')).version;
      assert.equal(latest, JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8')).version);
      assert.deepEqual(cacheEntries(CACHE_DIR), [`resolve-once@${latest}`]);
    });

    it('install prerelease range stays within its patch', async () => {
      await installModule('@sinonjs/commons@~4.0.0-alpha.0', NODE_MODULES, { cachePath: CACHE_DIR });
      const version = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, '@sinonjs', 'commons', 'package.json'), 'utf8')).version;
      assert.ok(/^4\.0\.0-alpha\.\d+$/.test(version));
      assert.deepEqual(cacheEntries(CACHE_DIR, '@sinonjs'), [`commons@${version}`]);
    });

    it('install unmatched range fails naming it', async () => {
      let error: Error | undefined;
      try {
        await installModule('resolve-once@99.x', NODE_MODULES, { cachePath: CACHE_DIR });
      } catch (err) {
        error = err as Error;
      }
      assert.ok(error && /No matching version found for resolve-once@99\.x/.test(error.message));
    });

    it('install with version', async () => {
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR });
      assert.ok(fs.existsSync(path.join(NODE_MODULES, 'resolve-once')));
      const packageJSON = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8'));
      assert.equal(packageJSON.name, 'resolve-once');
      assert.equal(packageJSON.version, '1.0.0');
    });

    it('install no version', async () => {
      await installModule('resolve-once', NODE_MODULES, { cachePath: CACHE_DIR });
      assert.ok(fs.existsSync(path.join(NODE_MODULES, 'resolve-once')));
      const packageJSON = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8'));
      assert.equal(packageJSON.name, 'resolve-once');
      assert.ok(packageJSON.version.length);
    });

    it('install scoped package', async () => {
      await installModule('@sinonjs/commons@1.8.0', NODE_MODULES, { cachePath: CACHE_DIR });
      assert.ok(fs.existsSync(path.join(NODE_MODULES, '@sinonjs', 'commons')));
      const packageJSON = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, '@sinonjs', 'commons', 'package.json'), 'utf8'));
      assert.equal(packageJSON.name, '@sinonjs/commons');
      assert.equal(packageJSON.version, '1.8.0');
    });

    it('exact replaces a link at another version', async () => {
      await installModule('resolve-once@0.6.21', NODE_MODULES, { cachePath: CACHE_DIR });
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, exact: true });
      assert.equal(installedVersion('resolve-once'), '1.0.0');
      assert.deepEqual(cacheEntries(CACHE_DIR).sort(), ['resolve-once@0.6.21', 'resolve-once@1.0.0']);
    });

    it('a link at another version is kept without exact', async () => {
      await installModule('resolve-once@0.6.21', NODE_MODULES, { cachePath: CACHE_DIR });
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR });
      assert.equal(installedVersion('resolve-once'), '0.6.21');
    });

    it('exact keeps a link at the same version without a registry lookup', async () => {
      const dest = path.join(NODE_MODULES, 'resolve-once');
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR });
      const before = fs.lstatSync(dest);
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, exact: true, fetchText: noLookup });
      const after = fs.lstatSync(dest);
      assert.deepEqual([after.ino, after.mtime.getTime()], [before.ino, before.mtime.getTime()]);
    });

    it('exact keeps a real folder', async () => {
      const dest = path.join(NODE_MODULES, 'resolve-once');
      fs.mkdirSync(dest);
      fs.writeFileSync(path.join(dest, 'package.json'), '{"version":"0.0.1"}');
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, exact: true });
      assert.ok(!fs.lstatSync(dest).isSymbolicLink());
      assert.equal(installedVersion('resolve-once'), '0.0.1');
    });

    it('exact keeps a link outside the cache', async () => {
      const own = path.join(TMP_DIR, 'own');
      fs.mkdirSync(own);
      fs.writeFileSync(path.join(own, 'package.json'), '{"version":"0.0.1"}');
      fs.symlinkSync(own, path.join(NODE_MODULES, 'resolve-once'), 'junction');
      await installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, exact: true });
      assert.equal(installedVersion('resolve-once'), '0.0.1');
    });

    it('exact fails for anything but an exact version', async () => {
      for (const installString of ['resolve-once@^1.0.0', 'resolve-once@latest', 'resolve-once']) {
        await assert.rejects(installModule(installString, NODE_MODULES, { cachePath: CACHE_DIR, exact: true }), { message: `exact requires an exact version: ${installString}` });
      }
      assert.deepEqual(fs.readdirSync(NODE_MODULES), []);
    });

    it('exact replaces a scoped link at another version', async () => {
      await installModule('@sinonjs/commons@1.8.0', NODE_MODULES, { cachePath: CACHE_DIR });
      await installModule('@sinonjs/commons@1.8.1', NODE_MODULES, { cachePath: CACHE_DIR, exact: true });
      assert.equal(installedVersion('@sinonjs/commons'), '1.8.1');
    });

    it('resolveSpecifier returns an exact version without a registry lookup', async () => {
      assert.equal(await resolveSpecifier('resolve-once@1.0.0', { fetchText: noLookup }), 'resolve-once@1.0.0');
    });

    it('resolveSpecifier resolves a range', async () => {
      assert.equal(await resolveSpecifier('resolve-once@0.6.x'), 'resolve-once@0.6.21');
    });

    it('resolveSpecifier calls a throwing callback once', async () => {
      const events = ['uncaughtException', 'unhandledRejection'] as const;
      for (const installString of ['resolve-once@0.6.x', 'resolve-once']) {
        // Mocha's own listeners would fail the test on the expected throw
        const saved = events.map((event) => process.listeners(event as 'uncaughtException'));
        let calls = 0;
        try {
          await new Promise<void>((resolve) => {
            for (const event of events) {
              process.removeAllListeners(event);
              process.once(event, () => setImmediate(resolve));
            }
            resolveSpecifier(installString, () => {
              calls++;
              throw new Error('thrown by the callback');
            });
          });
        } finally {
          events.forEach((event, index) => {
            process.removeAllListeners(event);
            for (const listener of saved[index]) process.on(event as 'uncaughtException', listener);
          });
        }
        assert.equal(calls, 1, installString);
      }
    });

    it('link multiple (serial)', async () => {
      for (let counter = 0; counter < STRESS_COUNT; counter++) {
        await installModule('resolve-once', NODE_MODULES, { cachePath: CACHE_DIR });
      }
      assert.ok(fs.existsSync(path.join(NODE_MODULES, 'resolve-once')));
      const packageJSON = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8'));
      assert.equal(packageJSON.name, 'resolve-once');
      assert.ok(packageJSON.version.length);
    });

    it('link multiple (parallel)', async () => {
      await Promise.all([...Array(STRESS_COUNT)].map((_) => installModule('resolve-once', NODE_MODULES, { cachePath: CACHE_DIR })));
      assert.ok(fs.existsSync(path.join(NODE_MODULES, 'resolve-once')));
      const packageJSON = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8'));
      assert.equal(packageJSON.name, 'resolve-once');
      assert.ok(packageJSON.version.length);
    });

    it('link multiple (parallel) - cleans up temp directories', async () => {
      await Promise.all([...Array(STRESS_COUNT)].map((_) => installModule('resolve-once', NODE_MODULES, { cachePath: CACHE_DIR })));

      // Check that no temp directories remain (they have a numeric suffix like module@version-123456)
      const cacheEntries = fs.readdirSync(path.join(CACHE_DIR, 'v2'));
      const tempDirs = cacheEntries.filter((entry) => /-\d+$/.test(entry));
      assert.deepEqual(tempDirs, [], `Temp directories should be cleaned up, but found: ${tempDirs.join(', ')}`);
    });
  });
});
