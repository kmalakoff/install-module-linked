import assert from 'assert';
import { spawnSync } from 'child_process';
import fs from 'fs';
import { safeRm } from 'fs-remove-compat';
import installModule from 'install-module-linked';
import path from 'path';
import url from 'url';

const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '..', '..', '..', '.tmp', 'staged-cache');
const CACHE_DIR = path.join(TMP_DIR, 'cache');
const ENTRIES = path.join(CACHE_DIR, 'v2');
const NODE_MODULES = path.join(TMP_DIR, 'node_modules');

// Stands in for `npm install fake-pkg@1.0.0`: the package and one dependency in the cwd's node_modules.
// With `interrupt`, the package is written and the install then fails, as a killed npm would leave it.
function fakeSpawn(interrupt: boolean) {
  return (_command: string, _args: string[], options: { cwd: string }, callback: (err: Error | null) => void): void => {
    const modules = path.join(options.cwd, 'node_modules');
    fs.mkdirSync(path.join(modules, 'fake-pkg'), { recursive: true });
    fs.writeFileSync(path.join(modules, 'fake-pkg', 'package.json'), '{"name":"fake-pkg","version":"1.0.0"}');
    if (interrupt) return callback(new Error('npm interrupted'));
    fs.mkdirSync(path.join(modules, 'fake-dep'), { recursive: true });
    fs.writeFileSync(path.join(modules, 'fake-dep', 'package.json'), '{"name":"fake-dep","version":"1.0.0"}');
    callback(null);
  };
}

describe('install-module-linked (staged cache)', () => {
  beforeEach((cb) => {
    safeRm(TMP_DIR, (err) => {
      if (err) return cb(err);
      fs.mkdirSync(NODE_MODULES, { recursive: true });
      cb();
    });
  });
  after((cb) => safeRm(TMP_DIR, cb));

  it('an interrupted build leaves no usable entry and no link', (done) => {
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(true) }, (err) => {
      assert.ok(err, 'the install fails');
      assert.ok(!fs.existsSync(path.join(ENTRIES, 'fake-pkg@1.0.0')), 'no entry');
      assert.deepEqual(
        fs.readdirSync(ENTRIES).filter((name) => !/\.lock$/.test(name)),
        [],
        'no staging left behind'
      );
      assert.ok(!fs.existsSync(path.join(NODE_MODULES, 'fake-pkg')), 'no link');
      done();
    });
  });

  it('a build after an interrupted one completes the entry', (done) => {
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(true) }, () => {
      installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
        if (err) return done(err);
        assert.ok(fs.existsSync(path.join(NODE_MODULES, 'fake-pkg', 'node_modules', 'fake-dep')), 'dependencies resolve through the link');
        done();
      });
    });
  });

  it('an old-layout entry without node_modules is never read', (done) => {
    const old = path.join(CACHE_DIR, 'fake-pkg@1.0.0');
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(old, 'package.json'), '{"name":"fake-pkg","version":"1.0.0"}');
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
      if (err) return done(err);
      assert.ok(fs.existsSync(path.join(NODE_MODULES, 'fake-pkg', 'node_modules', 'fake-dep')));
      done();
    });
  });

  it('concurrent installs of one module all succeed', (done) => {
    let pending = 4;
    let failed = false;
    for (let i = 0; i < 4; i++) {
      installModule('fake-pkg@1.0.0', path.join(TMP_DIR, `nm${i}`), { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
        if (err && !failed) {
          failed = true;
          return done(err);
        }
        if (--pending > 0 || failed) return;
        for (let j = 0; j < 4; j++) assert.ok(fs.existsSync(path.join(TMP_DIR, `nm${j}`, 'fake-pkg', 'node_modules', 'fake-dep')));
        done();
      });
    }
  });

  it('leftovers of a killed build are removed by the next install', (done) => {
    const child = spawnSync(process.execPath, [path.join(__dirname, '..', '..', 'data', 'killedBuild.cjs'), CACHE_DIR, NODE_MODULES], { stdio: 'pipe' });
    // POSIX reports the signal; Windows has no signals and reports the terminated process's exit code instead
    assert.ok(child.signal === 'SIGKILL' || (child.status !== null && child.status !== 0), `the child was killed (signal ${child.signal}, status ${child.status})`);
    const hidden = () => fs.readdirSync(ENTRIES).filter((name) => name[0] === '.');
    assert.ok(hidden().length > 0, 'the killed build left its work folder');

    // the killed process still holds the entry's lock, which lockfile only treats as stale after 11 minutes (by ctime,
    // which cannot be backdated); remove it as that wait would
    fs.unlinkSync(path.join(ENTRIES, 'fake-pkg@1.0.0.lock'));

    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
      if (err) return done(err);
      assert.deepEqual(hidden(), [], 'leftovers removed');
      assert.ok(fs.existsSync(path.join(NODE_MODULES, 'fake-pkg', 'node_modules', 'fake-dep')));
      done();
    });
  });

  it('a link left by an older version is replaced and the module loads', (done) => {
    const old = path.join(CACHE_DIR, 'fake-pkg@1.0.0');
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(old, 'package.json'), '{"name":"fake-pkg","version":"1.0.0"}');
    fs.symlinkSync(old, path.join(NODE_MODULES, 'fake-pkg'), 'dir');
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
      if (err) return done(err);
      assert.equal(fs.realpathSync(path.join(NODE_MODULES, 'fake-pkg')), fs.realpathSync(path.join(ENTRIES, 'fake-pkg@1.0.0')));
      assert.ok(fs.existsSync(path.join(NODE_MODULES, 'fake-pkg', 'node_modules', 'fake-dep')));
      done();
    });
  });

  it('a folder the caller put at the destination is left alone', (done) => {
    const own = path.join(NODE_MODULES, 'fake-pkg');
    fs.mkdirSync(own, { recursive: true });
    fs.writeFileSync(path.join(own, 'mine.txt'), 'x');
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
      if (err) return done(err);
      assert.ok(fs.existsSync(path.join(own, 'mine.txt')));
      assert.ok(!fs.lstatSync(own).isSymbolicLink());
      done();
    });
  });

  it('a workspace-style link to a folder outside the cache is left untouched', (done) => {
    const pkg = path.join(TMP_DIR, 'packages', 'fake-pkg');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"fake-pkg"}');
    const link = path.join(NODE_MODULES, 'fake-pkg');
    fs.symlinkSync(path.join('..', 'packages', 'fake-pkg'), link, 'dir');
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
      if (err) return done(err);
      assert.equal(fs.readlinkSync(link), path.join('..', 'packages', 'fake-pkg'));
      assert.ok(fs.existsSync(path.join(pkg, 'package.json')));
      assert.ok(!fs.existsSync(ENTRIES), 'nothing was installed');
      done();
    });
  });

  it('a dangling link outside the cache is left alone', (done) => {
    const link = path.join(NODE_MODULES, 'fake-pkg');
    const target = path.join(TMP_DIR, 'missing');
    fs.symlinkSync(target, link, 'dir');
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
      if (err) return done(err);
      assert.equal(fs.readlinkSync(link), target);
      assert.ok(!fs.existsSync(ENTRIES), 'nothing was installed');
      done();
    });
  });

  // Only macOS has lchmod, the one way to make readlink fail on a real link; Linux and Windows links have no mode
  (process.platform === 'darwin' ? it : it.skip)('a link that cannot be read fails the install and is kept', (done) => {
    const link = path.join(NODE_MODULES, 'fake-pkg');
    fs.symlinkSync(path.join(TMP_DIR, 'missing'), link, 'dir');
    fs.lchmodSync(link, 0);
    installModule('fake-pkg@1.0.0', NODE_MODULES, { cachePath: CACHE_DIR, spawn: fakeSpawn(false) }, (err) => {
      assert.equal((err as NodeJS.ErrnoException | undefined)?.code, 'EACCES');
      assert.ok(fs.lstatSync(link).isSymbolicLink());
      done();
    });
  });
});
