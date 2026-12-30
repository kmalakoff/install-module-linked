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
const TMP_DIR = path.join(__dirname, '..', '..', '.tmp', 'callback');
const CACHE_DIR = path.join(TMP_DIR, 'cache');
const NODE_MODULES = path.join(TMP_DIR, 'node_modules');

describe('install-module-linked (callback)', () => {
  describe('setup tests', () => {
    beforeEach((cb) => {
      const queue = new Queue(1);
      queue.defer((cb) => safeRm(TMP_DIR, (err) => cb(err)));
      queue.defer((cb) => fs.mkdir(NODE_MODULES, { recursive: true }, (err) => cb(err)));
      queue.await(cb);
    });
    after((cb) => safeRm(TMP_DIR, cb));

    it('install range resolves the matching version', (done) => {
      installModule('resolve-once@0.6.x', NODE_MODULES, { cachePath: CACHE_DIR }, (err) => {
        if (err) return done(err);
        assert.equal(JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8')).version, '0.6.21');
        assert.deepEqual(cacheEntries(CACHE_DIR), ['resolve-once@0.6.21']);
        done();
      });
    });

    // A link to itself fails stat with ELOOP, an error that does not mean the entry is absent; Windows reports it as absent
    (process.platform === 'win32' ? it.skip : it)('a cache entry that cannot be read fails the install and is kept', (done) => {
      const entry = path.join(CACHE_DIR, 'v2', 'resolve-once@1.0.0');
      fs.mkdirSync(path.dirname(entry), { recursive: true });
      fs.symlinkSync(entry, entry, 'junction');

      installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR }, (err) => {
        assert.equal((err as NodeJS.ErrnoException | undefined)?.code, 'ELOOP');
        assert.ok(fs.lstatSync(entry).isSymbolicLink());
        done();
      });
    });

    it('exact replaces a link at another version', (done) => {
      installModule('resolve-once@0.6.21', NODE_MODULES, { cachePath: CACHE_DIR }, (err) => {
        if (err) return done(err);
        installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, exact: true }, (err) => {
          if (err) return done(err);
          assert.equal(JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8')).version, '1.0.0');
          done();
        });
      });
    });

    it('install with version', (done) => {
      installModule('resolve-once@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR }, (err) => {
        assert.ok(fs.existsSync(path.join(NODE_MODULES, 'resolve-once')));
        const packageJSON = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8'));
        assert.equal(packageJSON.name, 'resolve-once');
        assert.equal(packageJSON.version, '1.0.0');
        done(err);
      });
    });

    it('install no version', (done) => {
      installModule('resolve-once', NODE_MODULES, { cachePath: CACHE_DIR }, (err) => {
        assert.ok(fs.existsSync(path.join(NODE_MODULES, 'resolve-once')));
        const packageJSON = JSON.parse(fs.readFileSync(path.join(NODE_MODULES, 'resolve-once', 'package.json'), 'utf8'));
        assert.equal(packageJSON.name, 'resolve-once');
        assert.ok(packageJSON.version.length);
        done(err);
      });
    });
  });
});
