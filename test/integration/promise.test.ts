// These tests reach the network: they install real packages from the npm registry.
import assert from 'assert';
import fs from 'fs';
import { safeRm } from 'fs-remove-compat';
import installModule from 'install-module-linked';
import path from 'path';
import Queue from 'queue-cb';
import url from 'url';
import cacheEntries from '../lib/cache-entries.ts';

const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '..', '..', '.tmp', 'promise');
const CACHE_DIR = path.join(TMP_DIR, 'cache');
const NODE_MODULES = path.join(TMP_DIR, 'node_modules');
const STRESS_COUNT = 10;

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
